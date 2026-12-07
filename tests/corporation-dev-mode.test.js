import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {corporationWorthCreating,corporationControllerReady} from '../automation-manifest.js';

const bn6 = {CorporationValuation: 0.2, CorporationSoftcap: 0.9};

test('TEMPORARY corporation dev mode overrides the BN6 valuation rule only when set', () => {
 assert.equal(corporationWorthCreating(bn6), false);
 assert.equal(corporationWorthCreating(bn6, {devMode: true}), true);
 const base = {hasCorporation: false, sourceFiles: {3: 3}, node: 6, money: 200e9, reserve: 0, allowed: true, multipliers: bn6};
 assert.equal(corporationControllerReady(base), false);
 assert.equal(corporationControllerReady({...base, devMode: true}), true);
 assert.equal(corporationControllerReady({...base, devMode: true, money: 100e9}), false, 'still needs the $150b');
 assert.equal(corporationControllerReady({...base, devMode: true, disabled: true}), false, '--disable-corporation still wins');
});

test('dev mode is documented as temporary', () => {
 const doc = readFileSync(new URL('../TEMPORARY-SETTINGS.md', import.meta.url), 'utf8');
 assert.match(doc, /corporation-dev-mode/);
 const src = readFileSync(new URL('../autopilot.js', import.meta.url), 'utf8');
 assert.match(src, /TEMPORARY, for developing the corporation scripts/);
});

test('dev mode cannot create a corporation where the game disables it (BN8: CorporationSoftcap 0)', () => {
 const bn8={CorporationValuation:0,CorporationSoftcap:0};
 assert.equal(corporationWorthCreating(bn8,{devMode:true}),false);
 assert.equal(corporationControllerReady({node:8,sourceFiles:{3:3},money:500e9,multipliers:bn8,devMode:true}),false);
 assert.equal(corporationWorthCreating({CorporationValuation:0.4,CorporationSoftcap:0.9},{devMode:true}),true);
});
