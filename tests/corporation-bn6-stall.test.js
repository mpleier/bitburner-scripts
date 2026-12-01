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

import {investmentDecision} from '../corporation-lifecycle.js';
test('an unfundable round-2 stage division is abandoned after two hours, not held forever', () => {
 // Live BN6.2, 2026-12-01: $43.3b for 35%, $0.38b funds, $0.6m/s profit, Chemical stage needs ~$88b.
 const info = {public: false, funds: 380e6, revenue: 1.34e6, expenses: .75e6, numShares: 900e6, totalShares: 1e9};
 const offer = {funds: 43.34e9, shares: 350e6, round: 2};
 const opts = {reserve: 57e6, cycleSeconds: 10, stageReady: false, stageCapital: 88e9, stageDivision: 'Chemical'};
 const t0 = 1e12, history = {round: 2, since: t0, peak: offer.funds, growthAnchor: offer.funds, lastGrowthAt: t0};
 const early = investmentDecision(info, offer, history, .1, {...opts, now: t0 + 40 * 60000});
 assert.equal(early.accept, false); assert.match(early.reason, /missing stage division/);
 const late = investmentDecision(info, offer, history, .1, {...opts, now: t0 + 121 * 60000});
 assert.equal(late.accept, true); assert.match(late.reason, /unfundable after bounded wait/);
});

test('rounds 3-4 stop waiting for completed products after a bounded wait', () => {
 // Live BN6.2, 2026-12-01: Agri only, round 4 offering $101.6b for 20%, first seen 04:40, settled since 07:37.
 const info = {public: false, funds: 1.67e9, revenue: 7.74e6, expenses: 2.88e6, numShares: 300e6, totalShares: 1e9};
 const offer = {funds: 101.57e9, shares: 200e6, round: 4};
 const t0 = 1e12, history = {round: 4, since: t0, peak: 105.9e9, growthAnchor: 105.9e9, lastGrowthAt: t0 + 3 * 3600e3};
 const opts = {reserve: 1e8, cycleSeconds: 10, stageReady: false};
 const early = investmentDecision(info, offer, {...history, lastGrowthAt: t0}, .1, {...opts, now: t0 + 60 * 60e3});
 assert.equal(early.accept, false);
 const late = investmentDecision(info, offer, history, .1, {...opts, now: t0 + 12 * 3600e3});
 assert.equal(late.accept, true); assert.match(late.reason, /No completed products after bounded wait/);
 const growing = investmentDecision(info, offer, {...history, lastGrowthAt: t0 + 12 * 3600e3 - 30e3}, .1, {...opts, now: t0 + 12 * 3600e3});
 assert.equal(growing.accept, false, 'an offer still growing keeps waiting');
});
