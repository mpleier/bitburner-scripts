import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {corporationProductScience,corporationProductScienceMinimum,corporationProductScienceHopeless} from '../corporation-policy.js';

const source = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');

test('product science uses the game formula (Product.ts sciMult)', () => {
  // src/Corporation/Product.ts:147 — sciMult = 1 + researchPoints^scienceFactor / 800
  assert.equal(corporationProductScience({points: 0}), 1);
  assert.equal(corporationProductScience({points: 10000, scienceFactor: 0.5}), 1.125);
  assert.equal(corporationProductScience({points: 40000, scienceFactor: 0.5}), 1.25);
  // The live Tobacco division sits at 87 research points: a 1.2% product cannot repay a $36.6m design cheque.
  assert.ok(corporationProductScience({points: 87, scienceFactor: 0.5}) < 1.02);
  assert.equal(corporationProductScienceHopeless, 1, 'no product is abandoned for low science');
  assert.equal(corporationProductScience({points: NaN, scienceFactor: NaN}), 1);
});

test('the science checks stay wired in front of makeProduct (now at the no-gate floor of 1)', () => {
  const manager = source('corporation-manager.js');
  const gate = manager.indexOf('if(science<corporationProductScienceMinimum){');
  const start = manager.indexOf("capitalPurchase('Develop '+division+'/'+name");
  assert.ok(gate > 0, 'the product start must be gated on science');
  assert.ok(start > gate, 'the gate must run before makeProduct is scheduled');
  assert.match(manager, /if\(science<corporationProductScienceHopeless\)\{/);
  assert.match(manager, /discontinueProduct\(division,pending\.name\)/);
  // The frozen-at-creation warning must point at the real formula, not an invented number.
  assert.match(manager, /sciMult = 1 \+ RP\^scienceFactor\/800/);
});

test('science no longer gates products: it scales quality by at most a few percent', () => {
  assert.equal(corporationProductScienceMinimum, 1);
  // BN6 Tobacco: 8.5 research points; the old 1.15 floor needed ~1,730 at 0.12 points per cycle (~40 hours).
  assert.ok(corporationProductScience({points: 8.5, scienceFactor: 0.75}) >= corporationProductScienceMinimum);
  const manager = source('corporation-manager.js');
  assert.match(manager, /if\(\(criticalOfficeFunding\(\)\|\|expansionFundingActive\(\)\)&&products\.some\(p=>p\.developmentProgress>=100\)\)return;/);
});
