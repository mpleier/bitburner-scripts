import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ascendInstallHelperRam,launchRamNeeded} from '../core-startup-policy.js';

test('a casino that kills every other script needs only its own RAM', () => {
 // Fresh BN6 home: 33.8 GB free, casino 19.05 GB, headroom 16, reliability-manager reservation 23.95.
 assert.equal(launchRamNeeded('casino.js', ['--kill-all-scripts', '--on-completion-script', 'autopilot.js'], 19.05, 16, 23.95), 19.05);
 assert.ok(launchRamNeeded('/casino.js', ['--kill-all-scripts'], 19.05, 16, 23.95) <= 33.8);
});

test('everything else keeps headroom and the controller reservation', () => {
 assert.equal(launchRamNeeded('casino.js', [], 19.05, 16, 23.95), 59);
 assert.equal(launchRamNeeded('daemon.js', ['--kill-all-scripts'], 10, 5, 2), 17);
});

test('autopilot launches through it and reports refused critical launches', () => {
 const a = readFileSync(new URL('../autopilot.js', import.meta.url), 'utf8');
 assert.match(a, /const needed=launchRamNeeded\(baseScriptName,args,required,headroom,coreStartupReservation\(ns,baseScriptName\)\);/);
 assert.match(a, /needs \$\{formatNumber\(needed\)\} GB free on home/);
});

test('a kill-all casino stops other home scripts, largest first, only until it fits', async () => {
 const {clearHomeForKillAll} = await import('../core-startup-policy.js');
 const procs = [{pid: 1, filename: 'bootstrap-start.js', ram: 11.1}, {pid: 2, filename: 'remote-api-agent.js', ram: 15.5},
  {pid: 3, filename: 'autopilot.js', ram: 67.6}, {pid: 4, filename: 'reliability-manager.js', ram: 23.95}];
 const killed = [];
 const ns = {pid: 3, getServerMaxRam: () => 128, getServerUsedRam: () => procs.filter(p => !killed.includes(p.pid)).reduce((s, p) => s + p.ram, 0),
  ps: () => procs.map(({pid, filename}) => ({pid, filename, threads: 1})), getScriptRam: f => procs.find(p => p.filename === f).ram, kill: pid => killed.push(pid)};
 assert.equal(clearHomeForKillAll(ns, 19.05), true);
 assert.deepEqual(killed, [4]);
 assert.equal(clearHomeForKillAll(ns, 200), false);
});

test('autopilot clears room before launching a kill-all casino', () => {
 const a = readFileSync(new URL('../autopilot.js', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
 assert.match(a, /if\(required>0&&killsAllScripts\(baseScriptName,args\)\)clearHomeForKillAll\(ns,needed\);\n\s*if\(!\(required>0\)\|\|preferCloud\|\|!reclaimHomeRam\(ns,needed\)\)/);
});

test('the one-thread hacking fallback needs only its own RAM', () => {
 assert.equal(launchRamNeeded('bootstrap-hacking.js', [3], 4.9, 32, 23.95), 4.9);
 assert.equal(launchRamNeeded('/bootstrap-hacking.js', [], 4.9, 32, 0), 4.9);
});

test('the install reserves its first helper worker as well as its own RAM', () => {
 // ascend.js calls getNsDataThroughFile before it can stop the scripts that free its RAM. Reserving only 26.3 GB let
 // a home with 27 GB free launch it, then its stop-services worker could not start and the install stalled. The
 // helper figure is specific worker RAM (the worst-case stop worker), not the old general 16 GB headroom.
 assert.ok(ascendInstallHelperRam >= 2.6, 'covers the getResetInfo worker that runs first');
 assert.ok(ascendInstallHelperRam < 16, 'specific helper RAM, not general headroom');
 assert.equal(launchRamNeeded('ascend.js', ['--install-augmentations', true, '--on-reset-script', 'bootstrap-start.js'], 26.3, 16, 11.5), 26.3 + ascendInstallHelperRam);
 assert.ok(launchRamNeeded('ascend.js', [], 26.3, 16, 11.5) > 26.3, 'own RAM alone is not enough for the first helper');
});

test('autopilot checks the casino fits before stopping daemon and faction work for it', () => {
 const a = readFileSync(new URL('../autopilot.js', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
 const guard = a.indexOf("cannot fit on home beside autopilot; skipping the casino");
 const kill = a.indexOf("await killScript(ns, 'daemon.js'); // We also have to kill daemon");
 assert.ok(guard > 0 && kill > guard && kill - guard < 1500);
});

test('the manifest defers reliability-manager below 256 GB of home RAM', async () => {
 const {priorityManagerPlan} = await import('../automation-manifest.js');
 const on = homeRam => priorityManagerPlan({homeRam}).find(m => m.name === 'reliability-manager.js')?.enabled;
 assert.equal(on(128), false); assert.equal(on(256), true); assert.equal(on(0), true);
});
