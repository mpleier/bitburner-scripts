import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {corporationWorthCreating, corporationControllerReady} from '../automation-manifest.js';

const bn = (CorporationValuation, CorporationSoftcap) => ({CorporationValuation, CorporationSoftcap});

test('only nodes whose valuation lets investment rounds fund growth are worth a corporation', () => {
 for (const m of [bn(0.001, 0.4), bn(0, 0), bn(0.2, 0.9), bn(0.2, 0.4), bn(0.1, 0.9), bn(0.4, 0.9)]) assert.equal(corporationWorthCreating(m), false, JSON.stringify(m)); // BN13, BN8, BN6/7, BN15, BN11, BN14
 for (const m of [bn(1, 1), bn(0.75, 1), bn(0.5, 0.75), bn(0.5, 0.9)]) assert.equal(corporationWorthCreating(m), true, JSON.stringify(m));
 assert.equal(corporationWorthCreating(null), true);
 assert.equal(corporationWorthCreating({}), true);
});

test('the controller is not launched to create one in BN13, but still manages an existing corporation', () => {
 const base = {sourceFiles: {3: 3}, node: 13, money: 200e9, multipliers: bn(0.001, 0.4)};
 assert.equal(corporationControllerReady(base), false);
 assert.equal(corporationControllerReady({...base, hasCorporation: true}), true);
 assert.equal(corporationControllerReady({...base, node: 6, multipliers: bn(0.2, 0.9)}), false);
 assert.equal(corporationControllerReady({...base, node: 9, multipliers: bn(0.5, 0.75)}), true);
});

test('autopilot also drops the $150b startup reserve where a corporation is not worth creating', () => {
 const a = readFileSync(new URL('../autopilot.js', import.meta.url), 'utf8');
 assert.match(a, /corporationStartup=!await getNsDataThroughFile\(ns,'ns\.corporation\.hasCorporation\(\)','\/Temp\/budget-corporation\.txt'\)&&corporationWorthCreating\(bitNodeMults,\{devMode:options\['corporation-dev-mode'\]===true\}\);/);
 assert.match(a, /multipliers:bitNodeMults, devMode:options\['corporation-dev-mode'\]===true\}\);/);
});

test('stock holdings count toward the corporation startup, and allowances only divide cash', async () => {
 const {spendingPlan} = await import('../spending-policy.js');
 const signals = {corporationStartup: true, activeCategories: {corporation: true}};
 const plan = spendingPlan({money: 31e9, reserve: 6e9, signals, stocks: 311e9, ownerPid: 1, reset: 1});
 assert.equal(plan.corporationStartupReserve, 150e9);
 assert.ok(plan.reasons.includes('Raise the corporation creation cost from stock holdings'));
 const others = Object.entries(plan.allowances).filter(([k]) => k !== 'corporation').reduce((a, [, b]) => a + b, 0);
 assert.equal(others, 0, 'cash below the startup goes to nobody else');
 assert.equal(spendingPlan({money: 31e9, reserve: 6e9, signals, ownerPid: 1, reset: 1}).corporationStartupReserve, 0);
});

test('autopilot liquidates stocks once when only stocks cover the startup', () => {
 const a = readFileSync(new URL('../autopilot.js', import.meta.url), 'utf8');
 assert.match(a, /spendingPlan\(\{money:player\.money,reserve:Number\(ns\.read\('reserve\.txt'\)\)\|\|0,homeRam,node:resetInfo\.currentNode,ownerPid:ns\.pid,reset:resetInfo\.lastAugReset,signals,stocks,bitNodeMults\}\)/);
 assert.match(a, /launchScriptHelper\(ns,'stockmaster\.js',\['--liquidate'\]\);/);
});

test('the liquidation check does not touch findScript before it is declared', () => {
 const a = readFileSync(new URL('../autopilot.js', import.meta.url), 'utf8');
 const check = a.indexOf('const cashShort='), declared = a.indexOf('const findScript =');
 assert.ok(check > 0 && declared > check);
 assert.ok(!a.slice(check, a.indexOf("launchScriptHelper(ns,'stockmaster.js',['--liquidate'])", check)).includes('findScript('));
});

test('the corporation allowance is the whole startup even when cash dips just below it', async () => {
 const {spendingPlan} = await import('../spending-policy.js');
 const signals = {corporationStartup: true, activeCategories: {corporation: true}};
 const plan = spendingPlan({money: 149.7e9, reserve: 0, signals, stocks: 20e9, ownerPid: 1, reset: 1});
 assert.equal(plan.corporationStartupReserve, 150e9);
 assert.ok(plan.allowances.corporation >= 150e9);
 for (const [k, v] of Object.entries(plan.allowances)) if (k !== 'corporation') assert.equal(v, 0, k);
});

test('product and chemical divisions wait for an established, profitable Agriculture', async () => {
 const {secondaryDivisionReady} = await import('../corporation-policy.js');
 const ready = {agriCities: 6, revenue: 2e6, expenses: 1e6, funds: 50e9, reserve: 1e9, cost: 20e9};
 assert.equal(secondaryDivisionReady(ready), true);
 // BN6: one Agriculture city, a loss, $1.5b funds.
 assert.equal(secondaryDivisionReady({...ready, agriCities: 1}), false);
 assert.equal(secondaryDivisionReady({...ready, revenue: 13e3, expenses: 23e3}), false);
 // Start cost plus the first city's ~$9b office and warehouse.
 assert.equal(secondaryDivisionReady({...ready, funds: 30e9}), true);
 assert.equal(secondaryDivisionReady({...ready, funds: 28e9}), false);
 assert.equal(secondaryDivisionReady({...ready, cost: NaN}), false);
 const m = readFileSync(new URL('../corporation-manager.js', import.meta.url), 'utf8');
 assert.match(m, /!hasDivision\(tobacco\)&&secondaryReady\('Tobacco'\)\)createDivision\('Tobacco',tobacco\)/);
});
