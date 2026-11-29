import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {launchRamNeeded} from '../core-startup-policy.js';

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
