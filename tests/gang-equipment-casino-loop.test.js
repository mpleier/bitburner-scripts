import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gangEquipmentCasinoReset} from '../gang-equipment-collection-policy.js';

const base = {casinoEarnings: 10.037e9, nodeReset: 1, record: null};

test('the logged 2026-11-29 reset is held: $5.2b of a $10b payout was still unspent', () => {
 const r = gangEquipmentCasinoReset({...base, money: 5.213e9, remainingCost: 614.244e9, augReset: 100});
 assert.equal(r.reset, false); assert.equal(r.hold, 'unspent'); assert.equal(r.changed, true);
 assert.deepEqual(r.record, {schemaVersion: 1, nodeReset: 1, history: [{augReset: 100, remainingCost: 614.244e9}]});
});

test('once the cash is spent and the target shrinks, the loop may reset', () => {
 let record = null;
 for (const [augReset, cost] of [[1, 100e9], [2, 70e9]]) record = gangEquipmentCasinoReset({...base, money: 1e8, remainingCost: cost, augReset, record}).record;
 const r = gangEquipmentCasinoReset({...base, money: 1e8, remainingCost: 40e9, augReset: 3, record});
 assert.equal(r.reset, true); assert.equal(r.hold, null);
});

test('a target that has not fallen over two cycles stops the loop', () => {
 // The live trend: 614b, then 663b a cycle later.
 let record = null;
 for (const [augReset, cost] of [[1, 614.244e9], [2, 663.003e9]]) record = gangEquipmentCasinoReset({...base, money: 1e8, remainingCost: cost, augReset, record}).record;
 const r = gangEquipmentCasinoReset({...base, money: 1e8, remainingCost: 650e9, augReset: 3, record});
 assert.equal(r.reset, false); assert.equal(r.hold, 'no-progress'); assert.equal(r.baseline, 614.244e9);
});

test('one observation per reset keeps the lowest cost seen, history is bounded and per node', () => {
 let r = gangEquipmentCasinoReset({...base, money: 9e9, remainingCost: 500e9, augReset: 7});
 r = gangEquipmentCasinoReset({...base, money: 9e9, remainingCost: 490e9, augReset: 7, record: r.record});
 assert.deepEqual(r.record.history, [{augReset: 7, remainingCost: 490e9}]);
 const again = gangEquipmentCasinoReset({...base, money: 9e9, remainingCost: 495e9, augReset: 7, record: r.record});
 assert.equal(again.changed, false, 'a higher reading in the same reset is not written');
 let record = null; for (let i = 1; i <= 12; i++) record = gangEquipmentCasinoReset({...base, money: 1, remainingCost: 1e12 - i, augReset: i, record}).record;
 assert.equal(record.history.length, 8);
 const other = gangEquipmentCasinoReset({...base, nodeReset: 2, money: 1, remainingCost: 5, augReset: 99, record});
 assert.deepEqual(other.record.history, [{augReset: 99, remainingCost: 5}], 'a new BitNode starts a new history');
});

test('unknown money never resets; an unknown payout assumes the full $10b casino pass', () => {
 assert.equal(gangEquipmentCasinoReset({...base, money: NaN, remainingCost: 1e9, augReset: 1}).reset, false);
 const r = gangEquipmentCasinoReset({money: 1.5e9, casinoEarnings: undefined, remainingCost: 1e12, nodeReset: 1, augReset: 1});
 assert.equal(r.payout, 1e10); assert.equal(r.hold, 'unspent');
});

test('autopilot asks the guard before the gang-equipment reset and logs a held reset', () => {
 const s = readFileSync(new URL('../autopilot.js', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
 assert.match(s, /import \{gangEquipmentCasinoReset[,\w]*\} from '\.\/gang-equipment-collection-policy\.js';/);
 const at = s.indexOf('if(freshEquipment&&casinoExhausted&&equipmentFunding.remainingCost>player.money){');
 const block = s.slice(at, s.indexOf('const freshEquipmentComplete', at));
 const guard = block.indexOf('gangEquipmentCasinoReset('), reset = block.indexOf('shouldReset=true');
 assert.ok(guard > 0 && reset > guard && block.slice(guard, reset).includes('if(loop.reset){'), 'shouldReset only inside if(loop.reset)');
 assert.match(block, /persist_log\(ns,'  Gang equipment casino loop held \('/);
});

test('the BN6 2026-11-29 pace ($1,001b -> $979b in one cycle) is too slow to keep resetting', () => {
 const record = {schemaVersion: 1, nodeReset: 1, history: [{augReset: 1, remainingCost: 1001.438e9}]};
 const r = gangEquipmentCasinoReset({...base, money: 1e8, remainingCost: 978.63e9, augReset: 2, record});
 assert.equal(r.reset, false); assert.equal(r.hold, 'too-slow'); assert.ok(r.cyclesLeft > 40 && r.cyclesLeft < 45);
 const fast = gangEquipmentCasinoReset({...base, money: 1e8, remainingCost: 100e9, augReset: 2, record});
 assert.equal(fast.reset, true, 'a target within six cycles at this pace may still reset');
});
