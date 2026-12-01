import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {boostCityTerm,divisionBoostGain,expansionGain,scoreCorporationGrowth} from '../corporation-policy.js';

const agri = {'Real Estate': .72, Hardware: .2, Robots: .3, 'AI Cores': .3};

test('a city term follows the source formula and boosts are valued against the division sum', () => {
 assert.equal(boostCityTerm({}, agri), 1);
 const t = boostCityTerm({'Real Estate': 27135, Hardware: 139, 'AI Cores': 75}, agri);
 assert.ok(t > 8 && t < 11, String(t)); // ~one fifth of BN6.2 Agri's 47.6 over five cities
 const gain = divisionBoostGain({before: {'Real Estate': 27135}, after: {'Real Estate': 30000}, factors: agri, divisionMult: 47.6});
 assert.ok(gain > 0 && gain < .02, String(gain));
 assert.equal(divisionBoostGain({before: {'Real Estate': 1}, after: {'Real Estate': 1}, factors: agri, divisionMult: 47.6}), 0);
});

test('a sixth city is worth about a fifth more output everywhere', () => {
 assert.equal(expansionGain(5), .2); assert.equal(expansionGain(1), 1); assert.equal(expansionGain(0), 0);
});

test('division-scoped plans are scored against every city of the division', () => {
 const row = (city, p) => ({division: 'Agri', city, ready: true, profitPerSecond: p, sellThrough: 1, pressure: .5, samples: []});
 const market = {locations: {a: row('A', 100), b: row('B', 300)}};
 const plan = scope => ({label: 'x', cost: 1, score: 1, market: {kind: 'production', division: 'Agri', city: 'A', ...(scope ? {scope} : {})}});
 assert.equal(scoreCorporationGrowth([plan()], market)[0].score, 100);
 assert.equal(scoreCorporationGrowth([plan('division')], market)[0].score, 400);
});

test('the manager wires boosts and expansions through the division-wide multiplier', () => {
 const src = readFileSync(new URL('../corporation-manager.js', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
 assert.match(src, /const benefit=divisionBoostGain\(/);
 assert.match(src, /expansionGain\(d\.cities\.length\)\/\(packageCost\+cityBoostValue\(division,d\.cities\)\)/);
 assert.doesNotMatch(src, /An understaffed office is a stronger growth lever/);
});
