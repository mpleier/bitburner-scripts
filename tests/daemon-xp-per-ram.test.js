import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as hackingPolicy from '../hacking-policy.js';

const daemon=readFileSync(new URL('../daemon.js',import.meta.url),'utf8');

test('source XP per GB-second ranks hack over grow over weaken',()=>{
 const rate=hackingPolicy.hackingXpPerRamSecond;
 assert.equal(typeof rate,'function');
 const xp=100, t=10;
 const hack=rate('hack',xp,t),grow=rate('grow',xp,t),weaken=rate('weaken',xp,t);
 // calculateHackingExpGain is identical for all three; durations are T, 3.2T, 4T and worker RAM 1.85/1.9/1.9 GB.
 assert.ok(Math.abs(hack-xp/(1.85*t))<1e-12);
 assert.ok(Math.abs(grow-xp/(3.2*1.9*t))<1e-12);
 assert.ok(Math.abs(weaken-xp/(4*1.9*t))<1e-12);
 assert.ok(Math.abs(hack/grow-3.2*1.9/1.85)<1e-12);
 assert.ok(Math.abs(hack/weaken-4*1.9/1.85)<1e-12);
 assert.equal(rate('other',xp,t),0);
 assert.equal(rate('hack',0,t),0);
});

test('advanced hack XP mode is not rejected merely for having at most effectiveHackThreads',()=>{
 assert.doesNotMatch(daemon,/threads <= effectiveHackThreads/);
 assert.match(daemon,/if \(!loopRunning && !\(percentPerThread > 0\)\)/);
 assert.match(daemon,/if \(threads < 1\) \{/);
 assert.match(daemon,/const percentPerThread = server\.percentageStolenPerHackThread\(\);/);
 assert.match(daemon,/Math\.min\(threads, effectiveHackThreads\) \* hackThreadHardening/);
 assert.match(daemon,/let tryAdvanceMode = bitNodeMults\.ScriptHackMoney != 0;/);
});
