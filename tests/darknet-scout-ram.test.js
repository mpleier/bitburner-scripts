import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {staticRam} from '../scripts/static-ram-core.js';
import {main as manager} from '../darknet-manager.js';

const root = new URL('../', import.meta.url), surface = JSON.parse(readFileSync(new URL('scripts/api-surface.json', root), 'utf8'));
const ramOf = file => staticRam(file, name => readFileSync(new URL(name, root), 'utf8'), surface);
const NODE = 'darknet-node.js', WATCHER = 'darknet-cache-watch.js', LOOT = 'darknet-loot.js', DARKWEB_RAM = 16;

test('the static calculator charges bare names, only in functions the script reaches', () => {
  const files = {'a.js': "import {used} from './b.js';\nexport async function main(ns) { used(1); ns.ps(); }",
    'b.js': 'export function used(attempt) { return attempt + 1; }\nexport function unused(ns) { ns.exec(); }'};
  const result = staticRam('a.js', name => files[name], surface);
  assert.deepEqual(result.entries.map(e => e.name), ['codingcontract.attempt', 'ps']);
  assert.equal(result.cost, 11.8);
});

test('the scout fits darkweb together with the cache watcher or a phishing thread', () => {
  const scout = ramOf(NODE), breakdown = scout.entries.map(e => e.cost + ' ' + e.name).join(', ');
  assert.ok(scout.cost <= 10.8, NODE + ' costs ' + scout.cost + ' GB: ' + breakdown);
  for (const helper of [WATCHER, LOOT]) {
    const {cost} = ramOf(helper);
    assert.ok(scout.cost + cost <= DARKWEB_RAM, `${NODE} ${scout.cost} + ${helper} ${cost} exceeds ${DARKWEB_RAM} GB`);
  }
});

test('no script pays for the coding contract API without using it', () => {
  for (const file of readdirSync(root).filter(name => /^(?:darknet|install)-.*\.js$/.test(name)))
    assert.deepEqual(ramOf(file).entries.filter(e => e.name === 'codingcontract.attempt').map(e => file + ' via ' + e.via), []);
});

test('a migration helper fits beside the darkweb scout', () => {
  assert.ok(ramOf(NODE).cost + ramOf('darknet-migrate.js').cost <= DARKWEB_RAM);
});

test('saving a backup does not bill unrelated APIs to the scripts that import it', () => {
  for (const file of ['auto-destroy-world-daemon.js', 'ascend.js', 'autopilot.js'])
    assert.deepEqual(ramOf(file).entries.filter(e => e.via.some(ref => ref.startsWith('reset-backup.js')) && e.name.startsWith('codingcontract.')), []);
});

/** Home manager with a RAM-accounted darkweb. `onPass` runs after each pass; the manager pauses after `passes`. */
async function runManager({passes, scoutRam = 8.55, phishing = false, processes = [], heartbeat = null, onPass = () => {}}) {
  const ram = {[NODE]: scoutRam, [WATCHER]: 5.2, [LOOT]: 3.95}, names = phishing ? [NODE, WATCHER, LOOT] : [NODE, WATCHER];
  const files = new Map(names.map(name => [name, 'code v1 ' + name]));
  let list = processes.map((filename, i) => ({pid: 10 + i, filename, threads: 1, args: []})), nextPid = 100, pass = 0;
  const used = () => list.reduce((sum, p) => sum + ram[p.filename] * p.threads, 0), log = [];
  if (heartbeat) files.set('tasks/dnet-darkweb.json', JSON.stringify(heartbeat(files, list)));
  const state = {files, log, kill: filename => { list = list.filter(p => p.filename !== filename); }, pids: () => Object.fromEntries(list.map(p => [p.filename, p.pid]))};
  await manager({
    pid: 991, args: [], getScriptName: () => 'darknet-manager.js', getHostname: () => 'home', disableLog() {}, print() {},
    read: file => files.get(file) || '', write: async (file, text) => { files.set(file, text); }, rm: file => files.delete(file),
    ls: (host, pattern = '') => host === 'home' ? [...files.keys()].filter(name => name.includes(pattern)) : [],
    fileExists: file => names.includes(file), scp: async () => true, serverExists: () => true, hasTorRouter: () => true,
    ps: host => host === 'darkweb' ? list.map(p => ({...p})) : [], isRunning: () => false,
    kill: pid => { const p = list.find(p => p.pid === pid); if (!p) return false; log.push('kill ' + p.filename); list = list.filter(x => x !== p); return true; },
    exec: (filename, host, threads = 1) => {
      if (host !== 'darkweb' || used() + ram[filename] * threads > DARKWEB_RAM) return 0;
      list.push({pid: ++nextPid, filename, threads, args: []}); log.push('exec ' + filename); return nextPid;
    },
    getPlayer: () => ({skills: {charisma: 1}}), getResetInfo: () => ({lastNodeReset: 1, lastAugReset: 2}), getMoneySources: () => ({sinceInstall: {}}),
    getServerMaxRam: () => DARKWEB_RAM, getServerUsedRam: used, getScriptRam: file => ram[file] || 0,
    sleep: async () => { onPass(++pass, state); if (pass >= passes) files.set('remote-control/paused/darknet-manager.js.txt', 'true'); },
    dnet: {probe: () => ['darkweb'], getStasisLinkedServers: () => [], getStasisLinkLimit: () => 0, getServerRequiredCharismaLevel: () => 0,
      getServerDetails: () => ({isOnline: true, hasSession: true, isConnectedToCurrentServer: true, blockedRam: 0, modelId: 'x', depth: 0})},
  });
  return state;
}

test('an unchanged darkweb deployment keeps its scout and watcher across passes', async () => {
  const seen = [];
  const state = await runManager({passes: 4, onPass: (pass, s) => seen.push(s.pids())});
  assert.ok(seen[0][NODE] > 0 && seen[0][WATCHER] > 0, JSON.stringify(seen[0]));
  for (const pids of seen) assert.deepEqual(pids, seen[0]);
  assert.deepEqual(state.log, ['exec ' + NODE, 'exec ' + WATCHER]);
});

test('changed code or a missing scout refreshes darkweb once', async () => {
  const changed = await runManager({passes: 4, onPass: (pass, s) => { if (pass === 2) { s.log.length = 0; s.files.set(WATCHER, 'code v2'); } }});
  assert.deepEqual(changed.log, ['kill ' + WATCHER, 'kill ' + NODE, 'exec ' + NODE, 'exec ' + WATCHER]);
  const missing = await runManager({passes: 4, onPass: (pass, s) => { if (pass === 2) { s.log.length = 0; s.kill(NODE); } }});
  assert.deepEqual(missing.log, ['exec ' + NODE], 'the watcher stays when the scout fits beside it');
});

test('a missing scout takes the watcher RAM only when that lets it start', async () => {
  const wins = await runManager({passes: 2, scoutRam: 12, processes: [WATCHER]});
  assert.deepEqual(wins.log, ['kill ' + WATCHER, 'exec ' + NODE]);
  const hopeless = await runManager({passes: 3, scoutRam: 18.55, processes: [WATCHER]});
  assert.deepEqual(hopeless.log, []);
  assert.deepEqual(hopeless.pids(), {[WATCHER]: 10});
});

test('the manager leaves the phishing thread its room instead of restarting the watcher', async () => {
  const state = await runManager({passes: 3, phishing: true});
  assert.deepEqual(state.log, ['exec ' + NODE], 'the watcher would leave too little RAM for a phishing thread');
  const roomy = await runManager({passes: 3, phishing: true, scoutRam: 6});
  assert.deepEqual(roomy.log, ['exec ' + NODE, 'exec ' + WATCHER]);
});
