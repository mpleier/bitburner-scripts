import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {scheduleRamRecovery} from '../darknet-ram-policy.js';
import {main} from '../darknet-ram.js';

const scheduler = ({files = ['darknet-ram.js'], procs = [], max = 16, used = 12, yieldOk = true} = {}) => ({
 getHostname: () => 'h', fileExists: f => files.includes(f), ps: () => procs, getScriptRam: () => 3.95,
 getServerMaxRam: () => max, getServerUsedRam: () => used, exec: () => 42, pid: 7, getPlayer: () => ({}),
 formulas: {dnet: {getExpectedRamBlockRemoved: () => 1}},
 read: () => yieldOk ? '' : '', write: async () => {}, rm: () => true, isRunning: () => false,
});

test('scheduling reports why RAM recovery did not start', async () => {
 const reasons = [];const note = r => reasons.push(r);
 await scheduleRamRecovery(scheduler(), 't', {blockedRam: 0}, [], 'tok', note);
 await scheduleRamRecovery(scheduler(), 't', {blockedRam: 4, hasSession: false}, [], 'tok', note);
 await scheduleRamRecovery(scheduler({files: []}), 't', {blockedRam: 4}, [], 'tok', note);
 await scheduleRamRecovery(scheduler({procs: [{filename: 'darknet-ram.js'}]}), 't', {blockedRam: 4}, [], 'tok', note);
 assert.deepEqual(reasons, ['nothing-blocked', 'no-session', 'worker-missing', 'already-running']);
});

test('the worker records its outcome on the host for the survey to forward', async () => {
 const files = new Map([['tasks/dnet-cache-context.json', JSON.stringify({nodeReset: 1, augReset: 2})]]);
 const ns = {disableLog() {}, args: ['t', 5, JSON.stringify([1, 2, 't', '(RAM Recovery)', 'm']), 'tok'], getHostname: () => 'h', read: f => files.get(f) ?? '',
  write: async (f, s) => files.set(f, s), ps: () => [], print() {}, dnet: {probe: () => ['t']}};
 await main(ns);
 assert.equal(JSON.parse(files.get('tasks/dnet-ram-result.json')).outcome, 'parent-gone');
 ns.args[2] = JSON.stringify([9, 2, 't', '(RAM Recovery)', 'm']);await main(ns);
 assert.equal(JSON.parse(files.get('tasks/dnet-ram-result.json')).outcome, 'stale-scope');
});

test('darknet-node forwards both the schedule note and the worker result in its survey', () => {
 const s = readFileSync(new URL('../darknet-node.js', import.meta.url), 'utf8');
 assert.match(s, /ramRecovery:\{schedule:\[\.\.\.ramSchedule\.values\(\)\]\.slice\(-8\),result:ramResult\}/);
 assert.match(s, /else note\('no-lease'\);/);
});

test('the worker claims its own session with the stored password before reallocating', async () => {
 const files = new Map([['tasks/dnet-cache-context.json', JSON.stringify({nodeReset: 1, augReset: 2})]]);let session = false, calls = 0;
 const ns = {disableLog() {}, args: ['t', 5, JSON.stringify([1, 2, 't', '(RAM Recovery)', 'm']), 'root', 'pw'], getHostname: () => 'home', read: f => files.get(f) ?? '',
  write: async (f, s) => files.set(f, s), ps: () => [{pid: 5, filename: 'darknet-manager.js'}], print() {},
  dnet: {probe: () => ['t'], connectToSession: (h, p) => ({success: session = p === 'pw'}), getServerDetails: () => ({hasSession: session, blockedRam: calls ? 0 : 4, modelId: 'm'}),
   memoryReallocation: async () => (calls++, {success: true})}};
 await main(ns);
 const r = JSON.parse(files.get('tasks/dnet-ram-result.json'));
 assert.equal(r.outcome, 'freed');assert.equal(r.before, 4);assert.equal(r.after, 0);
 ns.args[4] = 'wrong';session = false;calls = 0;await main(ns);
 assert.equal(JSON.parse(files.get('tasks/dnet-ram-result.json')).outcome, 'session-refused');
});

test('a blank password is still used to claim the session', async () => {
 const files = new Map([['tasks/dnet-cache-context.json', JSON.stringify({nodeReset: 1, augReset: 2})]]);let session = false, calls = 0;
 const ns = {disableLog() {}, args: ['t', 5, JSON.stringify([1, 2, 't', '(RAM Recovery)', 'm']), 'root', ''], getHostname: () => 'home', read: f => files.get(f) ?? '',
  write: async (f, s) => files.set(f, s), ps: () => [{pid: 5, filename: 'darknet-manager.js'}], print() {},
  dnet: {probe: () => ['t'], connectToSession: (h, p) => ({success: session = p === ''}), getServerDetails: () => ({hasSession: session, blockedRam: calls ? 0 : 4, modelId: 'm'}),
   memoryReallocation: async () => (calls++, {success: true})}};
 await main(ns);
 assert.equal(JSON.parse(files.get('tasks/dnet-ram-result.json')).outcome, 'freed');
 ns.args.length = 4;session = false;calls = 0;await main(ns);
 assert.equal(JSON.parse(files.get('tasks/dnet-ram-result.json')).outcome, 'no-session');
});

test('recovery asks loot to yield enough RAM for the full thread count', async () => {
 const writes = [], notes = [];let execThreads = 0;
 const ns = {getHostname: () => 'h', fileExists: () => true, ps: () => [{filename: 'darknet-loot.js', threads: 6, pid: 9}],
  getScriptRam: f => f === 'darknet-loot.js' ? 3.95 : 3.95, getServerMaxRam: () => 44.8, getServerUsedRam: () => 7.55 + 6 * 3.95 + 8,
  exec: (f, h, t) => (execThreads = t, 1), pid: 7, getPlayer: () => ({}), formulas: {dnet: {getExpectedRamBlockRemoved: (d, n) => n * 0.2}},
  read: () => '', write: async (f, s) => writes.push([f, JSON.parse(s)]), rm: () => true};
 // 5.85 GB free fits one thread, but loot holds 23.7 GB more: ask it to yield instead of running one thread.
 assert.equal(await scheduleRamRecovery(ns, 't', {blockedRam: 32}, [], 'tok', (r, x) => notes.push([r, x])), 0);
 assert.equal(notes[0][0], 'waiting-for-loot-to-yield');assert.equal(notes[0][1].desired, 7);
 assert.equal(writes[0][1].reason, 'recovery');
});
