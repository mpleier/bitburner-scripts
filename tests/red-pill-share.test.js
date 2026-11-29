import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {redPillShareArgs} from '../red-pill-policy.js';

test('while The Red Pill waits for reputation, daemon shares instead of farming XP the install erases', () => {
 for (const stage of ['reputation', 'fund-and-work'])
  assert.deepEqual(redPillShareArgs({active: true, stage}), {drop: ['--xp-only', '--no-share'], add: ['--share-max-utilization', 0.95, '--initial-max-targets', 1]});
});

test('no change outside those stages', () => {
 for (const pill of [null, {active: false, stage: 'reputation'}, ...['prepare', 'commit', 'join', 'fund', 'buy', 'install', 'favor-reset', 'installed'].map(stage => ({active: true, stage}))])
  assert.equal(redPillShareArgs(pill), null, JSON.stringify(pill));
});

test('never passes a bare --share (ns.flags would read the next token as its value)', () => {
 assert.ok(!redPillShareArgs({active: true, stage: 'reputation'}).add.includes('--share'));
 const daemon = readFileSync(new URL('../daemon.js', import.meta.url), 'utf8');
 assert.match(daemon, /\['share', undefined\]/, 'if daemon gives --share a boolean default this guard can be relaxed');
 assert.match(daemon, /options\['share'\] !== false && options\['no-share'\] !== true &&\s*\n?\s*\(options\['share'\] === true \|\| network\.totalMaxRam > 1024\)/);
});

test('autopilot applies it after the XP rules and not during an XP measurement', () => {
 const a = readFileSync(new URL('../autopilot.js', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
 const xp = a.indexOf("if((routeContinuousXp(options,routePlan)||prioritizeHackForWd||xpMeasurementActive)&&!daemonArgs.includes('--xp-only'))");
 const share = a.indexOf('const shareForRedPill=xpMeasurementActive?null:redPillShareArgs(routePlan?.redPill);');
 assert.ok(xp > 0 && share > xp);
 assert.match(a.slice(share, share + 250), /daemonArgs=daemonArgs\.filter\(a=>!shareForRedPill\.drop\.includes\(a\)\);daemonArgs\.push\(\.\.\.shareForRedPill\.add\);/);
});
