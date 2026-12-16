import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gangEquipmentCollectionWanted, GANG_ACHIEVEMENTS} from '../gang-equipment-collection-policy.js';

const below = {A: {hack: 100, str: 5000, def: 4000, dex: 3000, agi: 2000, cha: 1000}};
const reached = {A: {hack: 100, str: 10000, def: 4000, dex: 3000, agi: 2000, cha: 1000}};

test('only GANG_MEMBER_POWER is an equipment achievement goal', () => {
 assert.deepEqual(GANG_ACHIEVEMENTS, ['GANG_MEMBER_POWER']);
});

test('owned GANG_MEMBER_POWER, other missing gang achievements, or a reached threshold turn collection off', () => {
 for (const owned of [['GANG_MEMBER_POWER'], ['GANG_MEMBER_POWER', 'GANG', 'FULL_GANG'], ['NS2', ...GANG_ACHIEVEMENTS, 'TOR']])
  assert.equal(gangEquipmentCollectionWanted({owned, members: below, territory: 1}).wanted, false);
 assert.equal(gangEquipmentCollectionWanted({owned: ['GANG', 'FULL_GANG', 'GANG_TERRITORY'], members: below, territory: 1}).wanted, true);
 assert.equal(gangEquipmentCollectionWanted({owned: [], members: reached, territory: 1}).wanted, false);
});

test('missing achievement triggers only while a member stat is below 10000; unknown stats fail closed', () => {
 assert.equal(gangEquipmentCollectionWanted({owned: [], members: below, territory: .5}).wanted, true);
 for (const input of [{}, {owned: null, members: null}, {owned: [], members: {}}, {owned: [], members: {A: {str: 'unknown'}}}])
  assert.equal(gangEquipmentCollectionWanted(input).wanted, false);
});

test('an explicit flag requests collection, but never in softcap-0 mode', () => {
 assert.equal(gangEquipmentCollectionWanted({owned: [], members: reached, explicit: true}).wanted, true);
 assert.equal(gangEquipmentCollectionWanted({owned: ['GANG_MEMBER_POWER'], force: true}).wanted, true);
 assert.equal(gangEquipmentCollectionWanted({owned: [], members: below, explicit: true, softcapZero: true}).wanted, false);
});

test('autopilot routes every all-equipment use through the gate and passes member stats and softcap state', () => {
 const s = readFileSync(new URL('../autopilot.js', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
 assert.match(s, /import \{gangEquipmentCasinoReset,gangEquipmentCollectionWanted\} from '\.\/gang-equipment-collection-policy\.js';/);
 assert.match(s, /import \{gangSoftcapZero\} from '\.\/gang-stat-policy\.js';/);
 assert.doesNotMatch(s, /\['fully-fund-gang-equipment', true\]/);
 // The option itself is consulted only inside the gate.
 const uses = [...s.matchAll(/options\['fully-fund-gang-equipment'\]/g)].map(m => m.index);
 const gate = s.indexOf('function gangEquipmentCollectionActive(ns)');
 assert.equal(uses.length, 1); assert.ok(uses[0] > gate && uses[0] < gate + 300);
 assert.match(s, /gangSoftcapZero\(bitNodeMults\?\.GangSoftcap\)/);
 assert.match(s, /saved\.memberStats/);
 assert.match(s, /explicit: flag === true, softcapZero:/);
 assert.match(s, /function gangEquipmentCashTarget\(ns, reset = resetInfo\) \{\n\s*if \(gangSoftcapZero\(bitNodeMults\?\.GangSoftcap\)\) return null;/);
 assert.match(s, /const collectAll = gangEquipmentCollectionActive\(ns\);\n\s*const gangArgs = \[\.\.\.\(collectAll \?/);
 assert.match(s, /if\(playerInGang&&existingGang&&collectAll!==collecting\)/, 'a running gangs.js is restarted when the decision flips either way');
 assert.match(s, /if\(gangEquipmentCollectionActive\(ns\)&&playerInGang&&!shouldReset&&/, 'the casino refill reset loop is gated');
 assert.match(s, /if\(inGang&&!finalEarn&&gangEquipmentCollectionActive\(ns\)\)\{/, 'the pre-casino gangs.js launch is gated');
});
