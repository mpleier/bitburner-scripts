import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {investmentQuietHold} from '../corporation-lifecycle.js';

test('an acceptable offer waits for eleven clean cycles after the last capital purchase', () => {
 const now = 1e12;
 const held = investmentQuietHold({accept: true, lastSpendAt: now - 30e3, now});
 assert.deepEqual(held, {hold: true, until: now - 30e3 + 110e3});
 assert.equal(investmentQuietHold({accept: true, lastSpendAt: now - 111e3, now}).hold, false);
 assert.equal(investmentQuietHold({accept: true, emergency: true, lastSpendAt: now, now}).hold, false, 'emergencies accept at once');
 assert.equal(investmentQuietHold({accept: false, lastSpendAt: now, now}).hold, false);
 assert.equal(investmentQuietHold({accept: true, lastSpendAt: 0, now}).hold, false, 'no recorded spending');
});

test('the manager pauses capital spending, not boosts accounting, during the quiet window', () => {
 const src = readFileSync(new URL('../corporation-manager.js', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
 assert.match(src, /const canSpendCapital=\(\)=>canManage\(\)&&!fundingQuiet\(\);/);
 assert.match(src, /executeCorporationGrowth\(rankedGrowth,growthBank,funds,\(\)=>reserve,canSpendCapital,/);
 assert.match(src, /executeCorporationGrowth\(\[plan\],growthBank,funds,\(\)=>reserve,canSpendCapital\)/);
 assert.match(src, /!\/\^Boost inventory \/\.test\(d\.label\)/);
 assert.match(src, /const quiet=investmentQuietHold\(\{accept:financeDecision\.accept/);
});
