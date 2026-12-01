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
