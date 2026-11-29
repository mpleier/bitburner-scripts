import test from 'node:test';
import assert from 'node:assert/strict';
import {planRedPill} from '../red-pill-policy.js';

// Live 2026-11-29 18:40Z: Daedalus member, 855k of 2.5M reputation, favor 8.4 + 171.8 on reset, $1.017t worth.
const live = {singularityKnown: true, daedalus: true, hasRedPill: false, queuedRedPill: false, redPillOffered: true,
 redPillRep: 2.5e6, redPillPrice: 0, rep: 855448.55, favor: 8.358, favorGain: 171.75, favorToDonate: 150,
 repPerDollar: 8.0214e-6, worth: 1.017e12};
const repRate = (2.5e6 - 855448.55) / (0.95 * 3600); // 0.95h of direct reputation

test('a favor reset whose bill must be re-earned slower than direct reputation is not taken', () => {
 const r = planRedPill(live, {repRate, cashRate: 32e6});
 assert.equal(r.stage, 'reputation'); assert.equal(r.allowFavorReset, false); assert.equal(r.holdResets, true);
});

test('with income fast enough to re-earn the bill quickly, the favor reset is still chosen', () => {
 const r = planRedPill(live, {repRate, cashRate: 2e9}); // $312.7b in ~2.6 min
 assert.equal(r.stage, 'favor-reset'); assert.equal(r.allowFavorReset, true);
});

test('an unknown cash rate never justifies erasing reputation', () => {
 assert.equal(planRedPill(live, {repRate}).allowFavorReset, false);
 assert.equal(planRedPill(live, {repRate, cashRate: 0}).allowFavorReset, false);
});
