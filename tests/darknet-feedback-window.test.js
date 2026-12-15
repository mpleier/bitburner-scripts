import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {solveFeedbackPassword} from '../darknet-solvers.js';
import {main as bleedWorker} from '../darknet-bleed.js';

test('darknet heartbleed callers request the full 200-line native log window', () => {
  for (const file of ['darknet-node.js', 'darknet-manager.js', 'darknet-bleed.js']) {
    const source = readFileSync(new URL('../' + file, import.meta.url), 'utf8');
    const captures = [...source.matchAll(/logsToCapture:\s*(\d+)/g)].map(match => Number(match[1]));
    assert.ok(captures.length > 0, file + ' must request heartbleed logs');
    assert.ok(captures.every(count => count === 200), file + ' still requests a narrow log window: ' + captures.join(','));
  }
  const manager = readFileSync(new URL('../darknet-manager.js', import.meta.url), 'utf8');
  assert.match(manager, /bleedLogs\.set\(host, result\.logs\.slice\(-200\)\)/);
});

test('the heartbleed worker default keeps the full captured log window', async () => {
  let seen = null;
  const ns = {
    args: ['target-host', '', '/Temp/call.json'],
    dnet: {heartbleed: async (_host, options) => { seen = options; return {success: true, logs: []}; }},
    write: async () => {},
  };
  await bleedWorker(ns);
  assert.equal(seen.peek, true);
  assert.equal(seen.logsToCapture, 200);
});

test('a feedback miss re-reads logs before the guess can be re-authenticated', async () => {
  const guesses = [], logs = [];
  let reads = 0;
  const details = {modelId: 'AccountsManager_4.2', passwordLength: 2, passwordFormat: 'numeric', data: '0,9', probeBudget: 1};
  const authenticate = async password => {
    guesses.push(password);
    logs.unshift({code: 401, passwordAttempted: password, data: Number(password) > 42 ? 'Lower' : 'Higher'});
    return {success: false, code: 401};
  };
  const readLogs = async () => {
    reads++;
    return reads === 1 ? {success: true, logs: []} : {success: true, logs: [...logs]};
  };
  const result = await solveFeedbackPassword(details, authenticate, readLogs, {});
  assert.equal(guesses.length, 1);
  assert.equal(reads, 2, 'the missed read must be retried before giving up on the pending guess');
  assert.match(result.reason, /probe budget reached/);
  assert.doesNotMatch(result.reason, /matching authentication feedback not found/);
});
