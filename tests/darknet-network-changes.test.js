import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import {createNsConcurrencyMock} from './fixtures/bitburner-ns-mock.js';
import {main as managerMain} from '../darknet-manager.js';
import {main as scoutMain} from '../darknet-node.js';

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
  const helperUrl = new URL('../darknet-network-wait.js', import.meta.url);
  assert.ok(existsSync(helperUrl), 'shared wait helper darknet-network-wait.js must exist');
  const helper = readFileSync(helperUrl, 'utf8');
  assert.match(helper, /ns\.dnet\.nextMutation\(\)/);
  assert.match(helper, /setTimeout\(\(\) => resolve\(true\), ms\)/);
  assert.match(helper, /clearTimeout\(timer\)/);
  assert.doesNotMatch(helper, /Promise\.race\(\[next, ns\.sleep/);
  for (const [file, timeout] of [[node, '15_000'], [manager, '30_000']]) {
    assert.match(file, /waitForNetworkChange/);
    assert.match(file, new RegExp('waitForNetworkChange\\(' + timeout + '\\)'));
    assert.match(file, /ns\.dnet\.getDarknetInstability\(\)/);
    assert.match(file, /timeoutBackoffMs\(darknetInstability\(\), tries\)/);
    assert.match(file, /if \(delay > 0\) await ns\.sleep\(delay\)/);
  }
});

test('shared wait helper never leaves an ns async call pending when the race resolves', async () => {
  const helperUrl = new URL('../darknet-network-wait.js', import.meta.url);
  assert.ok(existsSync(helperUrl), 'shared wait helper darknet-network-wait.js must exist');
  const {waitForNetworkChange} = await import('../darknet-network-wait.js');

  let resolveMutation;
  const mutation = new Promise(resolve => { resolveMutation = resolve; });
  const mutationSleeps = [];
  const mutationFixture = createNsConcurrencyMock({
    getHostname: () => 'origin',
    sleep: ms => { mutationSleeps.push(ms); return new Promise(() => {}); },
    dnet: {nextMutation: () => mutation},
  });
  const waitingForMutation = waitForNetworkChange(mutationFixture.ns, 10_000);
  resolveMutation();
  await waitingForMutation;
  mutationFixture.ns.getHostname();
  assert.deepEqual(mutationFixture.violations, []);
  assert.deepEqual(mutationSleeps, []);

  const timeoutSleeps = [];
  const timeoutFixture = createNsConcurrencyMock({
    getHostname: () => 'origin',
    sleep: ms => { timeoutSleeps.push(ms); return new Promise(() => {}); },
    dnet: {nextMutation: () => new Promise(() => {})},
  });
  await waitForNetworkChange(timeoutFixture.ns, 10);
  timeoutFixture.ns.getHostname();
  assert.deepEqual(timeoutFixture.violations, []);
  assert.deepEqual(timeoutSleeps, []);
});

async function runNetworkChangeLoopIteration(kind) {
  const script = kind === 'manager' ? 'darknet-manager.js' : 'darknet-node.js';
  const files = new Map(), messages = [], sleeps = [];
  const stop = Error('fixture done');
  let armed = false, nextMutationCalls = 0;
  const fixture = {sleeps};
  const {ns, violations} = createNsConcurrencyMock({
    pid: 991,
    getScriptName: () => script,
    getHostname: () => {
      if (armed) throw stop;
      return kind === 'manager' ? 'home' : 'origin';
    },
    disableLog() {},
    read: name => files.get(name) || '',
    write: (name, value) => files.set(name, value),
    ls: (host, pattern = '') => [...files.keys()].filter(name => name.includes(pattern)),
    fileExists: () => false,
    hasTorRouter: () => true,
    getResetInfo: () => ({lastNodeReset: 1, lastAugReset: 1}),
    getPlayer: () => ({skills: {charisma: 0}}),
    print: line => {
      if (armed) throw stop;
      messages.push(String(line));
    },
    scp: async () => true,
    ps: () => [],
    getServerMaxRam: () => 16,
    getServerUsedRam: () => 16,
    getScriptRam: () => 0,
    sleep: ms => {
      sleeps.push(ms);
      if (kind === 'scout') return Promise.reject(stop);
      return new Promise(() => {});
    },
    dnet: {
      probe: () => ['target'],
      getServerDetails: host => host === 'target'
        ? {modelId: 'ZeroLogon', passwordLength: 0, passwordFormat: 'numeric', blockedRam: 0, hasSession: false, requiredCharismaSkill: 1e9}
        : {depth: 0, difficulty: 0},
      authenticate: async () => ({success: true, code: 200}),
      getServerRequiredCharismaLevel: () => 1e9,
      getStasisLinkedServers: () => [],
      getStasisLinkLimit: () => 0,
      getDarknetInstability: () => ({authenticationTimeoutChance: 0, authenticationDurationMultiplier: 1}),
      nextMutation: () => {
        nextMutationCalls++;
        if (kind === 'manager') {
          files.set('remote-control/paused/darknet-manager.js.txt', 'true');
          return Promise.resolve();
        }
        if (nextMutationCalls > 1) throw stop;
        return new Promise(resolve => { setTimeout(() => { armed = true; resolve(); }, 0); });
      },
    },
  });
  fixture.ns = ns;
  fixture.violations = violations;
  fixture.messages = messages;
  fixture.stop = stop;
  return fixture;
}

test('manager and scout loop iterations wait for network mutation without concurrent ns calls', async () => {
  for (const kind of ['manager', 'scout']) {
    const fixture = await runNetworkChangeLoopIteration(kind);
    let failure;
    try {
      if (kind === 'manager') await managerMain(fixture.ns);
      else await scoutMain(fixture.ns);
    } catch (error) {
      failure = error;
    }
    assert.deepEqual(fixture.violations, [], `${kind} made concurrent ns calls: ${JSON.stringify(fixture.violations)}`);
    assert.deepEqual(fixture.sleeps, [], `${kind} should not start ns.sleep when nextMutation is available`);
    if (kind === 'scout') assert.equal(failure, fixture.stop);
    assert.equal(fixture.messages.some(line => /TypeError|ReferenceError/.test(line)), false, fixture.messages.join('\n'));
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
