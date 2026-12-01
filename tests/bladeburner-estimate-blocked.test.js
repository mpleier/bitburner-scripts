import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {bladeburnerActionCandidates} from '../bladeburner-policy.js';

// Live BN6.2, 2026-12-01: pop/popEst = 0.61, so every operation read [0.61, 1] while its real chance was ~1.
const chances = {Assassination: [0.612, 1], 'Bounty Hunter': [0.612, 1], Raid: [0, 1], Tracking: [0.612, 1]};
const counts = {Assassination: 29, 'Bounty Hunter': 122, Raid: 360, Tracking: 100};

test('estimate-blocked operations are uncertain, not reliable', () => {
 const c = bladeburnerActionCandidates(Object.keys(chances), counts, chances, .99);
 assert.deepEqual(c.reliable, []);
 assert.ok(c.uncertain.includes('Assassination'));
 assert.ok(c.uncertain.some(a => chances[a][0] > 0), 'estimate-blocked: a positive low end that population fixes');
 const raidOnly = bladeburnerActionCandidates(['Raid'], counts, chances, .99);
 assert.equal(raidOnly.uncertain.some(a => chances[a][0] > 0), false, 'a zero low end is not estimate-blocked');
});

test('bladeburner.js runs Field Analysis instead of farming when operations are only estimate-blocked', () => {
 const s = readFileSync(new URL('../bladeburner.js', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
 assert.match(s, /const estimateBlocked=candidates\.uncertain\.some\(a=>actionChances\[a\]\?\.\[0\]>0\);\n\s*if\(!options\['disable-adaptive-farming'\]&&farmingContext&&!estimateBlocked\)\{/);
 const farm = s.indexOf("&&!estimateBlocked){"), fa = s.indexOf('bestActionName = "Field Analysis";');
 assert.ok(farm > 0 && fa > farm, 'the Field Analysis fallback follows the skipped farming step');
});

test('with every city above the chaos threshold, the fallback stays among the least chaotic cities', () => {
 const s = readFileSync(new URL('../bladeburner.js', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
 const start = s.indexOf('let acceptableCities = cityNames.filter'), end = s.indexOf('travelReason = `Highest population', start);
 const body = s.slice(start, end);
 const pick = (chaos, pop) => new Function('cityNames', 'chaosByCity', 'populationByCity', 'options', 'getMaxKeyValue',
  body + ';return goToCity;')(Object.keys(chaos), chaos, pop, {'chaos-recovery-threshold': 50},
  (o, keys) => { const k = keys.reduce((a, b) => o[b] > o[a] ? b : a); return [k, o[k]]; });
 // Live BN6.2 readings, 2026-12-01.
 const chaos = {Aevum: 78.7, Volhaven: 1130, Chongqing: 12.6e6, 'New Tokyo': 309023, Ishima: 10e6, 'Sector-12': 11e6};
 const pop = {Aevum: 1.31e9, Volhaven: 1.332e9, Chongqing: 1.322e9, 'New Tokyo': 1.336e9, Ishima: 0.96e9, 'Sector-12': 0};
 assert.equal(pick(chaos, pop), 'Aevum');
 assert.equal(pick({...chaos, Volhaven: 120}, pop), 'Volhaven', 'within 2x of the calmest, population decides');
 assert.equal(pick({...chaos, Aevum: 20}, pop), 'Aevum', 'an acceptable city still wins');
});
