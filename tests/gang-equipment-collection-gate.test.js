import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gangEquipmentCollectionWanted, GANG_ACHIEVEMENTS} from '../gang-equipment-collection-policy.js';

test('the live BN13 state turns all-equipment collection off', () => {
 // 2026-11-29: all four gang achievements owned, territory 1; $543b already spent for $0.7b of gang income.
 const r = gangEquipmentCollectionWanted({owned: ['NS2', ...GANG_ACHIEVEMENTS, 'TOR'], territory: 1});
 assert.deepEqual(r, {wanted: false, reason: 'all gang achievements owned (territory 100.0%)'});
});

test('collection stays on only while a gang achievement is missing or unknown', () => {
 assert.match(gangEquipmentCollectionWanted({owned: ['GANG', 'FULL_GANG', 'GANG_TERRITORY'], territory: 1}).reason, /missing GANG_MEMBER_POWER/);
 for (const input of [{}, {owned: null, territory: 1}])
  assert.equal(gangEquipmentCollectionWanted(input).wanted, true);
});

test('territory below 100% no longer keeps collecting every item (BN6.2: $59b of $93b in one cycle)', () => {
 assert.deepEqual(gangEquipmentCollectionWanted({owned: GANG_ACHIEVEMENTS, territory: .337}), {wanted: false, reason: 'all gang achievements owned (territory 33.7%)'});
 assert.equal(gangEquipmentCollectionWanted({owned: GANG_ACHIEVEMENTS, territory: NaN}).wanted, false);
 assert.equal(gangEquipmentCollectionWanted({owned: GANG_ACHIEVEMENTS}).wanted, false);
});

test('autopilot routes every all-equipment use through the gate', () => {
 const s = readFileSync(new URL('../autopilot.js', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
 assert.match(s, /import \{gangEquipmentCasinoReset,gangEquipmentCollectionWanted\} from '\.\/gang-equipment-collection-policy\.js';/);
 // The option itself is consulted only in its definition and inside the gate.
 const uses = [...s.matchAll(/options\['fully-fund-gang-equipment'\]/g)].map(m => m.index);
 const gate = s.indexOf('function gangEquipmentCollectionActive(ns)');
 assert.equal(uses.length, 1); assert.ok(uses[0] > gate && uses[0] < gate + 300);
 assert.match(s, /const collectAll = gangEquipmentCollectionActive\(ns\);\n\s*const gangArgs = \[\.\.\.\(collectAll \?/);
 assert.match(s, /if\(playerInGang&&existingGang&&collectAll!==collecting\)/, 'a running gangs.js is restarted when the decision flips either way');
 assert.match(s, /if\(gangEquipmentCollectionActive\(ns\)&&playerInGang&&!shouldReset&&/, 'the casino refill reset loop is gated');
 assert.match(s, /if\(inGang&&!finalEarn&&gangEquipmentCollectionActive\(ns\)\)\{/, 'the pre-casino gangs.js launch is gated');
});
