import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {corporationHashBudgetReset} from '../corporation-priority-policy.js';
import {spendHashesWithPolicy} from '../hash-spending-policy.js';

const CAP = 20000; // staged funding milestone

test('our own hash sales never re-arm an exhausted cap', () => {
 // Replay: the budget was granted at an $8.5b gap; every sale shrinks it by $1b and spends more hashes.
 let entry = {purchases: 0, spent: 0, fundingGap: 8.5e9};
 for (let sale = 1; sale <= 8; sale++) {
  entry = {...entry, purchases: entry.purchases + 1, spent: Math.min(CAP, entry.spent + 2600)};
  const gapAfterSale = 8.5e9 - sale * 1e9;
  assert.equal(corporationHashBudgetReset(entry, gapAfterSale, CAP), null, 'sale ' + sale + ' must not reset');
 }
 assert.ok(entry.spent >= CAP * .9, 'the cap is genuinely exhausted and stays that way');
});

test('a gap that grows by at least max($1b, 25%) after the cap is spent grants a fresh budget', () => {
 const spent = {purchases: 8, spent: 19000, fundingGap: 4e9};
 assert.equal(corporationHashBudgetReset(spent, 4.9e9, CAP), null, '+$0.9b is below $1b');
 assert.equal(corporationHashBudgetReset(spent, 4.99e9, CAP), null, '+$0.99b is below max($1b, 25% of $4b)');
 const fresh = corporationHashBudgetReset(spent, 5.1e9, CAP, 123);
 assert.deepEqual(fresh, {purchases: 0, spent: 0, at: 123, fundingGap: 5.1e9});
 assert.equal(corporationHashBudgetReset({...fresh, spent: 100}, 9e9, CAP), null, 'not exhausted: no reset even if the gap grew');
 const big = {purchases: 8, spent: 19000, fundingGap: 20e9};
 assert.equal(corporationHashBudgetReset(big, 24e9, CAP), null, '+$4b is below 25% of $20b');
 assert.ok(corporationHashBudgetReset(big, 25e9, CAP));
});

test('entries from before baselines existed get one, and only an exhausted one is reset', () => {
 assert.deepEqual(corporationHashBudgetReset({purchases: 2, spent: 500, gap: 1e9}, 6e9, CAP), {purchases: 2, spent: 500, gap: 1e9, fundingGap: 6e9});
 assert.equal(corporationHashBudgetReset({purchases: 9, spent: 19500, gap: 1e9}, 6e9, CAP, 7).spent, 0);
 for (const bad of [[null, 1e9], [{spent: 1}, NaN], [{spent: 1}, -1]]) assert.equal(corporationHashBudgetReset(bad[0], bad[1], CAP), null);
});

test('the hash spender keeps the fundingGap baseline when it records a charge', () => {
 const files = {}, action = 'Sell for Corporation Funds', key = JSON.stringify([action, 'Expand', 9e9]);
 files['tasks/corporation-hash-budget.json'] = JSON.stringify({schemaVersion: 1, nodeReset: 1, entries: {[key]: {purchases: 3, spent: 300, fundingGap: 6e9}}});
 const ns = {pid: 2, read: f => files[f] || '', write: (f, v) => { files[f] = v; }, getResetInfo: () => ({lastAugReset: 1, lastNodeReset: 1}),
  getPlayer: () => ({money: 0}), ps: () => [], getServer: () => ({}), corporation: {getCorporation: () => ({funds: 0})},
  hacknet: {numHashes: () => 1e5, hashCapacity: () => 2e5, spendHashes: () => true, hashCost: () => 100}};
 const decision = () => ({allowed: true, nodeReset: 1, augReset: 1, corporateMilestone: {key, label: 'Expand', purchases: 1, totalHashes: 100, gap: 1e9}});
 const out = spendHashesWithPolicy(ns, action, undefined, 1, {}, decision);
 assert.equal(out.success, true);
 const entry = JSON.parse(files['tasks/corporation-hash-budget.json']).entries[key];
 assert.equal(entry.purchases, 4); assert.equal(entry.fundingGap, 6e9);
});

test('corporation-manager uses the bounded reset and no longer resets on any gap change', () => {
 const source = readFileSync(new URL('../corporation-manager.js', import.meta.url), 'utf8');
 assert.match(source, /corporationHashBudgetReset\(entries\[currentKey\],currentGap,funding\.staged===true\?20000:5000\)/);
 assert.doesNotMatch(source, /used\.gap!==currentGap/);
});
