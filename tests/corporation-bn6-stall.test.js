import test from 'node:test';
import assert from 'node:assert/strict';
import {acceptVentureOffer} from '../corporation-lifecycle.js';
import {corporationBoostBootstrap,corporationResearchGoal} from '../corporation-policy.js';

// Live BN6 readings, 2026-11-29.
const info = {public: false, funds: 627.58e6, revenue: 14339, expenses: 25469, numShares: 1e9, totalShares: 1e9};

test('a BN6 round-1 offer larger than current funds is acceptable', () => {
 assert.equal(acceptVentureOffer(info, {round: 1, funds: 632.3e6, shares: 100e6}), true);
 assert.equal(acceptVentureOffer(info, {round: 1, funds: 600e6, shares: 100e6}), false, 'smaller than funds');
 assert.equal(acceptVentureOffer({...info, funds: 1e6}, {round: 1, funds: 50e6, shares: 100e6}), false, '$100m minimum');
 assert.equal(acceptVentureOffer({...info, funds: 5e9}, {round: 1, funds: 1.5e9, shares: 100e6}), true, 'floor capped at $1b');
 assert.equal(acceptVentureOffer({...info, numShares: 900e6}, {round: 2, funds: 900e6, shares: 350e6}), false, 'later rounds keep the $1b floor');
});

test('boost bootstrap spends to the floor unless profit reaches the critical goal within an hour', () => {
 const base = {funds: 627.58e6, reserve: 62.76e6, revenue: 14339, expenses: 25469, criticalGap: 2.649e9, floor: 313.79e6};
 assert.equal(corporationBoostBootstrap(base), 627.58e6 - 313.79e6);
 assert.equal(corporationBoostBootstrap({...base, revenue: 2e6, expenses: 1e6}), 0, '$2.6b gap closes in 44 min');
 assert.equal(corporationBoostBootstrap({...base, revenue: 1e5, expenses: 0}) > 0, true, 'gap takes 7 h');
 assert.equal(corporationBoostBootstrap({...base, funds: 300e6}), 0, 'below the floor');
 assert.equal(corporationBoostBootstrap({...base, floor: NaN}), 0);
});

test('distant research targets lose their heavy staffing weight', () => {
 const costs = {laboratory: true, ta1: false, ta1Cost: 20000, ta2Cost: 50000, points: 537};
 const near = corporationResearchGoal(costs, false, null);
 assert.equal(near.researchWeight, .35, 'unknown rate keeps the previous weight');
 const slow = corporationResearchGoal(costs, false, {rate: .05});
 assert.equal(slow.distant, true); assert.equal(slow.researchWeight, .08); assert.equal(slow.protectResearch, true);
 const fast = corporationResearchGoal(costs, false, {rate: 1e3});
 assert.equal(fast.distant, false); assert.equal(fast.researchWeight, .35);
});
