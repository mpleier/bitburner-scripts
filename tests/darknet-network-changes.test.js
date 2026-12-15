import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const source = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');

test('instability backoff is monotonic and bounded', async () => {
  const policy = await import('../darknet-crack-policy.js');
  assert.equal(typeof policy.timeoutBackoffMs, 'function');
  assert.equal(policy.timeoutBackoffMs(null, 0), 0);
  const calm = policy.timeoutBackoffMs({authenticationTimeoutChance: 0, authenticationDurationMultiplier: 1}, 0);
  const unstable = policy.timeoutBackoffMs({authenticationTimeoutChance: 0.5, authenticationDurationMultiplier: 1}, 0);
  const later = policy.timeoutBackoffMs({authenticationTimeoutChance: 0.5, authenticationDurationMultiplier: 1}, 2);
  const slowed = policy.timeoutBackoffMs({authenticationTimeoutChance: 0.5, authenticationDurationMultiplier: 2}, 0);
  assert.ok(calm > 0 && unstable > calm && later > unstable && slowed > unstable);
  assert.ok(policy.timeoutBackoffMs({authenticationTimeoutChance: 1, authenticationDurationMultiplier: 10}, 20) <= 30_000);
});

test('timeout responses remain retryable without resetting candidate progress', async () => {
  const {candidatePasswordTurn} = await import('../darknet-solvers.js');
  const details = {hostname: 'target', modelId: 'unknown', passwordLength: 3, passwordFormat: 'alphabetic'};
  const state = {};
  const first = await candidatePasswordTurn(details, undefined, ['cat', 'dog'], state,
    async () => ({success: false, code: 408}), async () => ({success: false, code: 408}), 1000, 8, 600000);
  assert.equal(first.reason, 'interrupted');
  assert.equal(first.code, 408);
  assert.equal(state.cursor, 0);
  const second = await candidatePasswordTurn(details, undefined, ['cat', 'dog'], state,
    async password => password === 'cat' ? {success: true, code: 200} : {success: false, code: 401},
    async () => ({success: true, code: 200}), 2000, 8, 600000);
  assert.equal(second.success, true);
  assert.equal(second.password, 'cat');
});

test('both scout and manager wait on next mutation and read instability, with fixed sleeps as fallback', async () => {
  const node = source('darknet-node.js'), manager = source('darknet-manager.js');
  for (const [file, timeout] of [[node, '15_000'], [manager, '30_000']]) {
    assert.match(file, /ns\.dnet\.nextMutation\(\)/);
    assert.match(file, /Promise\.race\(\[next, ns\.sleep\(ms\)\]\)/);
    assert.match(file, /waitForNetworkChange\(15_000\)|waitForNetworkChange\(30_000\)/);
    assert.match(file, new RegExp('waitForNetworkChange\\(' + timeout + '\\)'));
    assert.match(file, /ns\.dnet\.getDarknetInstability\(\)/);
    assert.match(file, /timeoutBackoffMs\(darknetInstability\(\), tries\)/);
    assert.match(file, /if \(delay > 0\) await ns\.sleep\(delay\)/);
  }
});

test('scout and manager keep the legacy sleep path when nextMutation is unavailable', async () => {
  const {main: scout} = await import('../darknet-node.js');
  const sleeps = [], messages = [], stop = Error('stop');
  const ns = {
    pid: 7, getHostname: () => 'origin', disableLog() {},
    read: () => '', write: async () => {}, rm: async () => {}, ls: () => [], fileExists: () => false,
    scp: async () => true, isRunning: () => true, ps: () => [], hasRootAccess: () => true,
    getServerMaxRam: () => 16, getServerUsedRam: () => 16, getScriptRam: () => 0,
    getPlayer: () => ({skills: {charisma: 10000}}), print: s => messages.push(String(s)),
    sleep: async ms => { sleeps.push(ms); throw stop; },
    dnet: {probe: () => [], getServerDetails: () => ({depth: 0, difficulty: 0}), getStasisLinkedServers: () => [], getStasisLinkLimit: () => 0},
  };
  await assert.rejects(scout(ns), error => error === stop);
  assert.ok(sleeps.length >= 1 && sleeps.every(ms => ms === 15_000), JSON.stringify(sleeps));
  assert.equal(messages.some(line => /TypeError|ReferenceError/.test(line)), false, messages.join('\n'));
});
