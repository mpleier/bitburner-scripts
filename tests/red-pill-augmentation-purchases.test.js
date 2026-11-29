import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {redPillHoldsAugmentationPurchases as holds} from '../red-pill-policy.js';

test('while the free Red Pill only waits for reputation, other purchases are allowed', () => {
 // 2026-11-29 live: stage reputation, canDonate false, targetCash $1b, $966b idle.
 assert.equal(holds({active: true, stage: 'reputation', canDonate: false, targetCash: 1e9, worth: 966e9}), false);
 assert.equal(holds({active: true, stage: 'buy', canDonate: false, targetCash: 1e9}), false);
});

test('stages that need the cash keep holding', () => {
 for (const pill of [
  {active: true, stage: 'commit'}, {active: true, stage: 'join'},
  {active: true, stage: 'fund', targetCash: 5e9}, {active: true, stage: 'fund-and-work', canDonate: true, targetCash: 50e9},
  {active: true, stage: 'reputation', canDonate: true, targetCash: 1e9},
  {active: true, stage: 'reputation', canDonate: false, targetCash: 2e9},
  {active: true, stage: 'buy', canDonate: false, targetCash: NaN}])
  assert.equal(holds(pill), true, JSON.stringify(pill));
});

test('previous rules are unchanged', () => {
 assert.equal(holds(null), false); assert.equal(holds({active: false, stage: 'commit'}), false);
 for (const stage of ['prepare', 'favor-reset']) assert.equal(holds({active: true, stage}), false);
 // The Red Pill is queued: the install that follows erases any cash kept back.
 assert.equal(holds({active: true, stage: 'install'}), false);
 assert.equal(holds({active: true, stage: 'install'}, {achievementQueue: true}), false);
});

test('faction-manager uses the policy', () => {
 const s = readFileSync(new URL('../faction-manager.js', import.meta.url), 'utf8');
 assert.match(s, /import \{redPillHoldsAugmentationPurchases\} from '\.\/red-pill-policy\.js';/);
 assert.match(s, /if\(redPillHoldsAugmentationPurchases\(redPill,\{achievementQueue\}\)\) \{/);
});

test('the Red Pill install goes through ascend.js instead of a bare installAugmentations', () => {
 const a = readFileSync(new URL('../autopilot.js', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
 const body = a.slice(a.indexOf('async function installQueuedRedPill('), a.indexOf('async function checkIfBnIsComplete('));
 assert.ok(!body.includes('installAugmentations('), 'no direct install that skips the spending steps');
 const queued = body.indexOf("'/Temp/red-pill-still-queued.txt'"), launch = body.indexOf("launchScriptHelper(ns,'ascend.js',['--install-augmentations',true,'--on-reset-script',getFilePath('bootstrap-start.js')])");
 assert.ok(queued > 0 && launch > queued, 'the Red Pill is confirmed still queued before ascend.js runs');
 assert.ok(body.indexOf("beginTransition(ns,'Red Pill installation',true)") < queued && body.indexOf("prepareResetBackup(ns,'Red Pill installation')") < launch);
});
