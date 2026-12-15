import test from 'node:test';
import assert from 'node:assert/strict';
import {corporationGrowthBudget} from '../corporation-policy.js';

test('free cash above the reserve and commitments feeds the growth budget', () => {
  const info = {funds: 6.4e9, revenue: 1e3, expenses: 1e3};
  assert.equal(corporationGrowthBudget(info, 1e9, 0, 10, true), 5.4e9);
  assert.equal(corporationGrowthBudget(info, 1e9, 0, 10, false), 5.4e9);
  assert.equal(corporationGrowthBudget(info, 1e9, 0, 10, true, 2e9), 3.4e9);
  assert.equal(corporationGrowthBudget(info, 5e9, 0, 10, true), 1.4e9);
  assert.equal(corporationGrowthBudget(info, 6.4e9, 0, 10, true), 0);
  assert.equal(corporationGrowthBudget({...info, funds: 1}, 1e9, 0, 10, true), 0);
  assert.equal(corporationGrowthBudget(info, 1e9, 0, 10, true, NaN), 0);
  assert.equal(corporationGrowthBudget(info, 1e9, -1, 10, true), 0);
});
