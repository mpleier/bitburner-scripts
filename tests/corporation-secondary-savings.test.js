import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {secondaryDivisionSavings,secondaryDivisionReady} from '../corporation-policy.js';

// Live BN6.3, 2026-12-01: Agri in 6 cities, $4.56m/s revenue, $2.58m/s expenses, $1.25b funds, Tobacco $20b.
const live={agriCities:6,revenue:4.56e6,expenses:2.58e6,funds:1.25e9,reserve:0,cost:20e9};

test('BN6.3 saves for Tobacco: ~$28b gap at ~$2m/s is under the 6 h horizon', () => {
 const s=secondaryDivisionSavings(live);
 assert.ok(s, 'should be saving');
 assert.equal(s.cost, 29e9);
 assert.ok(Math.abs(s.gap-27.75e9)<1);
 assert.equal(s.amount, 1.25e9);
 // Not yet ready to create.
 assert.equal(secondaryDivisionReady(live), false);
});

test('no Tobacco savings goal when Agri is incomplete, unprofitable, already funded or too far away', () => {
 assert.equal(secondaryDivisionSavings({...live,agriCities:5}), null);
 assert.equal(secondaryDivisionSavings({...live,revenue:1e6}), null);
 assert.equal(secondaryDivisionSavings({...live,funds:30e9}), null);
 assert.equal(secondaryDivisionSavings({...live,revenue:2.58e6+1e5}), null); // ~77 h away
 assert.equal(secondaryDivisionSavings({...live,cost:NaN}), null);
 assert.ok(secondaryDivisionSavings({...live,revenue:2.58e6+1.4e6})); // ~5.5 h away
});

test('corporation-manager holds spending while saving for Tobacco', () => {
 const m=readFileSync(new URL('../corporation-manager.js', import.meta.url),'utf8').replaceAll('\r\n','\n');
 assert.match(m, /const criticalOfficeFunding = \(\) => \{\n    const secondary=secondaryFundingGoal\(\);\n    if\(secondary\)return secondary;/);
 assert.match(m, /const expansionFundingActive=\(\)=>!!secondaryFundingGoal\(\)\|\|/);
 assert.match(m, /if\(secondaryGoal\)growthGoal=\{label:secondaryGoal\.label,[^\n]*protect:true/);
 assert.match(m, /secondaryDivisionReady\(\{[^\n]*setup:secondarySetup\(\)/);
});
