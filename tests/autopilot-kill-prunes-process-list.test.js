import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

// Runs autopilot's own killScript/findScriptHelper source against a fake process list. Before the fix, a script killed
// during a maintenance tick stayed in the cached list, so the single-instance guard in launchScriptHelper saw it as
// still running: the retargeted spend-hacknet-hashes.js relaunch was skipped for a whole tick, and the stray-copy
// check "replaced" an already-killed process.
const autopilot = readFileSync(new URL('../autopilot.js', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const extract = name => {
 const start = autopilot.indexOf((name === 'killScript' ? 'async ' : '') + 'function ' + name + '(');
 assert.ok(start > 0, name + ' exists');
 let depth = 0, i = autopilot.indexOf('{', start);
 for (; i < autopilot.length; i++) { if (autopilot[i] === '{') depth++; else if (autopilot[i] === '}' && --depth === 0) break; }
 return autopilot.slice(start, i + 1);
};

function harness(killResult = true) {
 const procs = [{pid: 10, filename: 'spend-hacknet-hashes.js', args: ['--spend-on-server', 'old']}, {pid: 11, filename: 'stats.js', args: []}];
 const env = {liveProcesses: procs, launchHistory: new Map([['k', {pid: 10}]]), log() {}, getFilePath: n => n,
  getRunningScripts: async () => { throw new Error('a fresh ps is not what is being tested'); },
  getNsDataThroughFile: async (_ns, _cmd, _file, [pid]) => { env.killedPid = pid; return killResult; }};
 const factory = new Function('env', `let {liveProcesses, launchHistory, log, getFilePath, getRunningScripts, getNsDataThroughFile} = env;
  ${extract('findScriptHelper')}
  ${extract('killScript')}
  return {killScript, findScriptHelper, live: () => liveProcesses};`);
 return {env, procs, ...factory(env)};
}

test('a killed script disappears from the tick\'s process list, so it can be relaunched at once', async () => {
 const h = harness(true), runningScripts = h.procs; // the tick's runningScripts is the same array as liveProcesses
 const target = h.findScriptHelper('spend-hacknet-hashes.js', runningScripts, s => s.args.includes('--spend-on-server'));
 assert.equal(await h.killScript({}, 'spend-hacknet-hashes.js', null, target), true);
 assert.equal(h.env.killedPid, 10);
 assert.equal(h.findScriptHelper('spend-hacknet-hashes.js', runningScripts), undefined, 'no stray copy is "found" after the kill');
 assert.equal(h.findScriptHelper('spend-hacknet-hashes.js', h.live()), undefined, 'the single-instance guard sees no owner');
 assert.deepEqual(runningScripts.map(p => p.pid), [11], 'unrelated scripts stay');
 assert.equal(h.env.launchHistory.size, 0);
});

test('a kill that fails leaves the process listed', async () => {
 const h = harness(false);
 assert.equal(await h.killScript({}, 'spend-hacknet-hashes.js', null, h.procs[0]), false);
 assert.deepEqual(h.procs.map(p => p.pid), [10, 11]);
});

test('an explicitly passed list that is not the shared snapshot is pruned too', async () => {
 const h = harness(true), separate = h.procs.map(p => ({...p}));
 await h.killScript({}, 'spend-hacknet-hashes.js', separate, null);
 assert.deepEqual(separate.map(p => p.pid), [11]);
 assert.deepEqual(h.live().map(p => p.pid), [11]);
});
