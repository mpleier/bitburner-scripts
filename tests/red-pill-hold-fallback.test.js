import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {carryRedPillPlan, unknownRedPillHold} from '../red-pill-policy.js';

const reset = {lastNodeReset: 100, lastAugReset: 200};

test('a failed route snapshot keeps the previous Red Pill plan for the same reset', () => {
 const kept = carryRedPillPlan({nodeReset: 100, augReset: 200, redPill: {active: true, stage: 'reputation', holdResets: true}}, reset, 5);
 assert.equal(kept.stage, 'reputation'); assert.equal(kept.holdResets, true); assert.equal(kept.stale, true); assert.equal(kept.staleSince, 5);
 assert.equal(carryRedPillPlan({nodeReset: 100, augReset: 200, redPill: {...kept}}, reset, 9).staleSince, 5);
});

test('a plan from another reset, or no plan, is not carried', () => {
 assert.equal(carryRedPillPlan({nodeReset: 100, augReset: 199, redPill: {stage: 'reputation'}}, reset), null);
 assert.equal(carryRedPillPlan({nodeReset: 99, augReset: 200, redPill: {stage: 'reputation'}}, reset), null);
 assert.equal(carryRedPillPlan(null, reset), null);
 assert.equal(carryRedPillPlan({nodeReset: 100, augReset: 200}, reset), null);
});

test('resets are held when no plan exists but Daedalus membership is at stake', () => {
 assert.equal(unknownRedPillHold(undefined, {factions: ['Daedalus'], installed: []}), true);
 assert.equal(unknownRedPillHold(undefined, {factions: ['Daedalus'], installed: ['The Red Pill']}), false);
 assert.equal(unknownRedPillHold(undefined, {factions: ['CyberSec'], installed: []}), false);
 assert.equal(unknownRedPillHold({stage: 'reputation'}, {factions: ['Daedalus'], installed: []}), false);
});

test('autopilot wires both into the fallback route and the install decision', () => {
 const a = readFileSync(new URL('../autopilot.js', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
 const fallback = a.indexOf("error:'Native route evidence unavailable: '");
 assert.ok(fallback > 0 && a.slice(fallback - 900, fallback).includes('carryRedPillPlan(routePlan,resetInfo,now)'));
 assert.ok(a.slice(fallback, fallback + 300).includes('redPill:keptRedPill'));
 const hold = a.indexOf('unknownRedPillHold(pill,');
 const wd = a.indexOf("const wdCompletion=committedRoute(routePlan)==='hacking';");
 assert.ok(hold > wd && hold - wd < 200);
});
