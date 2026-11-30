import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {corporationSavingWorthwhile,productStrengthRatio,productReplacementReady} from '../corporation-policy.js';

test('a $9b expansion 21 h of profit away no longer holds cash; a near one still does', () => {
 // Live BN6, 2026-11-30: $7.56b gap, $154.6k/s revenue, $55.5k/s expenses.
 assert.equal(corporationSavingWorthwhile({gap: 7.5636e9, revenue: 154594, expenses: 55546}), false);
 assert.equal(corporationSavingWorthwhile({gap: 300e6, revenue: 154594, expenses: 55546}), true);
 assert.equal(corporationSavingWorthwhile({gap: 1e6, revenue: 1, expenses: 2}), false, 'no profit, no hold');
 assert.equal(corporationSavingWorthwhile({gap: 0, revenue: 0, expenses: 0}), true, 'affordable now');
 assert.equal(corporationSavingWorthwhile({gap: NaN}), false);
});

test('BN6 Tobacco replacements were under 1% stronger and are no longer made', () => {
 // Tobacco Auto 6 ($21.7m design) replaced from $10m, research 2,491 -> ~3,100, same 30-person office.
 const r = productStrengthRatio({product: {designInvestment: 10e6}, investment: 21.7e6, baselineResearch: 2491, research: 3114, baselineEmployees: 30, employees: 30, scienceFactor: .642});
 assert.ok(r > 1 && r < 1.03, String(r));
 assert.equal(productReplacementReady({product: {designInvestment: 10e6}, investment: 21.7e6, at: 1, now: 1e9, baselineResearch: 2491, research: 3114, baselineEmployees: 30, employees: 30, scienceFactor: .642}), false);
 assert.equal(productReplacementReady({product: {designInvestment: 10e6}, investment: 10e6, at: 1, now: 1e9, baselineResearch: 2491, research: 30000, baselineEmployees: 30, employees: 30, scienceFactor: .642}), true, '12x research is ~45% better');
});

test('the manager gates holds on reachability and lets product divisions grow storage', () => {
 const src = readFileSync(new URL('../corporation-manager.js', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
 assert.match(src, /growthGoal\.cost > free && savingWorthwhile\(/);
 assert.match(src, /cost > free && savingWorthwhile\(cost - free\)/);
 assert.match(src, /expansionFundingActive=\(\)=>[^\n]*savingWorthwhile\(/);
 assert.doesNotMatch(src, /if\(info\.makesProducts\)continue;\n      for\(const city of info\.cities/);
 assert.match(src, /scienceFactor:corporationScienceFactor\(safe\('Replacement industry'/);
});
