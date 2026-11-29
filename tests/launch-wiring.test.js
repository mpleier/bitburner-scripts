import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

// The relaunch loop this guards against was wiring, not arithmetic: autopilot relaunched a supervised script beside a
// live copy with no arguments, so the copy stood down on purpose, and the stand-down was retried as a crash with the
// hash-spending policy silently dropped. These assertions fail if that wiring is removed again.
const source=name=>readFileSync(fileURLToPath(new URL('../'+name,import.meta.url)),'utf8');
const autopilot=source('autopilot.js');
const spend=source('spend-hacknet-hashes.js');
const work=source('work-for-factions.js');

test('autopilot imports the launch policy it now depends on',()=>{
 const line=autopilot.match(/import\s*\{([^}]*)\}\s*from\s*'\.\/launch-cooldown-policy\.js';/);
 assert.ok(line,'autopilot must import the launch cooldown policy module');
 for (const symbol of ['launchCooldown','recordLaunch','launchCooldownKey','benignExitNote','singleInstanceScripts','recordedArgs'])
  assert.match(line[1],new RegExp('\\b'+symbol+'\\b'),'autopilot must import '+symbol);
});

test('a running single-instance owner is returned instead of a second copy being started',()=>{
 const guard=autopilot.match(/if\s*\(\s*singleInstanceScripts\.has\(scriptFile\)\s*\)\s*\{[^}]*return\s+owner\.pid/);
 assert.ok(guard,'launchScriptHelper must refuse to start a copy of a single-instance script beside a live one');
 const guardAt=autopilot.indexOf(guard[0]);
 const keyAt=autopilot.indexOf('const launchKey=launchCooldownKey(');
 assert.ok(guardAt>0&&keyAt>0&&guardAt<keyAt,
  'the ownership check has to run before launch history and cooldown are consulted, or a duplicate still launches');
 assert.match(autopilot,/const owner=findScriptHelper\(baseScriptName,liveProcesses\)\|\|/,'the check must consult the live process list');
 assert.match(autopilot,/\[\.\.\.launchHistory\.values\(\)\]\.find\(r=>r\.pid&&r\.script\.split\('\/'\)\.pop\(\)===scriptFile&&ns\.isRunning\(r\.pid\)\)/,'a copy launched earlier this tick, before the snapshot refreshes, must still be adopted');
 assert.ok(!/const owner=findScript\(scriptFile\)/.test(autopilot),'findScript is a main() local and is not in scope for launchScriptHelper');
});

test('a bare relaunch inherits the recorded arguments of the current reset',()=>{
 const restore=autopilot.match(/if\s*\(\s*track\s*&&\s*!args\.length\s*\)\s*\{[\s\S]{0,400}?recordedArgs\(launchHistory,baseScriptName,resetInfo\.lastAugReset\)/);
 assert.ok(restore,'a caller that passes no arguments must reuse the arguments recorded for this reset');
 assert.ok(autopilot.indexOf(restore[0])<autopilot.indexOf('const launchKey=launchCooldownKey('),
  'the restore has to happen before the cooldown key is computed, or the key still describes the empty launch');
 assert.match(autopilot,/launchHistory\.set\(launchKey,\{[^}]*args:\[\.\.\.args\]/,
  'the launch history must record the arguments, or there is nothing to restore');
});

test('the hash overflow guard launches the worker bare and only when no copy runs',()=>{
 assert.match(autopilot,/if\s*\(9 in unlockedSFs && !findScript\('spend-hacknet-hashes\.js'\)\)\s*\n?\s*launchScriptHelper\(ns, 'spend-hacknet-hashes\.js'\);/,
  'the overflow guard must not decorate the launch: the recorded argument list is restored centrally');
 const targeted=autopilot.match(/Replacing the argument-free spend-hacknet-hashes\.js[\s\S]{0,200}?killScript\(ns, 'spend-hacknet-hashes\.js'/);
 assert.ok(targeted,'a hash-boost launch must clear a stray argument-free copy, or the guard suppresses the boost forever');
});

test('every supervised script records why it left on purpose',()=>{
 for (const [name,text] of [['spend-hacknet-hashes.js',spend],['work-for-factions.js',work]])
  assert.match(text,/ns\.write\('tasks\/[\w-]+-exit\.json'/,name+' must write an exit note the supervisor can classify');
 assert.match(spend,/noteExit\('superseded-owner'/,'a copy yielding the hash pool must say so');
 assert.match(work,/noteExit\('duplicate-instance'\)/,'a duplicate must say so');
});
