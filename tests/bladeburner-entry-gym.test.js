import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {trainBladeburnerEntrySource,stopBladeburnerEntrySource} from '../node-route-selection-policy.js';

const train = vm.runInNewContext('(' + trainBladeburnerEntrySource + ')'), stop = vm.runInNewContext('(' + stopBladeburnerEntrySource + ')');
function fixture({money = 23.4e6, city = 'Aevum', skills = {strength: 1, defense: 1, dexterity: 2, agility: 2}} = {}) {
 const now = Date.now(), files = {'tasks/node-route-plan.json': {ownerPid: 1, selected: 'bladeburner', augReset: 10, nodeReset: 5, at: now}, 'tasks/activity-lock.json': {ownerPid: 2, expiresAt: now + 15000}};
 const calls = []; let work = null; const player = {money, city, skills};
 const ns = {read: f => JSON.stringify(files[f] ?? null), isRunning: () => true, getResetInfo: () => ({lastAugReset: 10, lastNodeReset: 5}), getPlayer: () => player, ps: () => [],
  singularity: {getCurrentWork: () => work, travelToCity: c => { calls.push(['travel', c]); player.city = c; return true; },
   gymWorkout: (g, s) => { calls.push(['gym', g, s]); work = {type: 'CLASS', location: g, classType: s}; return true; },
   commitCrime: c => { calls.push(['crime', c]); work = {type: 'CRIME', crimeType: c}; return 4000; },
   getCrimeStats: () => ({strength_exp: 4, defense_exp: 4, dexterity_exp: 4, agility_exp: 4, time: 4000}), getCrimeChance: () => .1, stopAction: () => { calls.push(['stop']); work = null; return true; }}};
 return {ns, calls, player, setWork: w => work = w};
}

test('BN6.3 start: entry training travels to Sector-12 and trains the weakest stat at Powerhouse Gym', () => {
 const f = fixture();
 const r = train(f.ns, 2);
 assert.deepEqual(r.state, 'training'); assert.equal(r.crime, 'gym:def'); assert.equal(r.gym, true);
 assert.deepEqual(f.calls, [['travel', 'Sector-12'], ['gym', 'Powerhouse Gym', 'def']]);
 f.calls.length = 0;
 assert.equal(train(f.ns, 2, 'gym:def').state, 'training'); assert.deepEqual(f.calls, [], 'an ongoing workout is left alone');
 f.player.skills.defense = 100; f.calls.length = 0;
 assert.equal(train(f.ns, 2, 'gym:def').crime, 'gym:str', 'moves on to the next weakest stat');
 assert.deepEqual(f.calls, [['gym', 'Powerhouse Gym', 'str']]);
});

test('without $1m it falls back to crime, and the stop helper only stops its own workout', () => {
 const poor = fixture({money: 5e5});
 assert.notEqual(train(poor.ns, 2).gym, true); assert.equal(poor.calls[0][0], 'crime');
 const f = fixture(); train(f.ns, 2);
 assert.equal(stop(f.ns, 2, 'gym:str'), false, 'not our stat');
 assert.equal(stop(f.ns, 2, 'gym:def'), true);
 f.setWork({type: 'CRIME', crimeType: 'Mug'});
 assert.equal(stop(f.ns, 2, 'Mug'), true, 'crime tokens still work');
});

test('when every stat reaches 100 the owned workout is stopped', () => {
 const f = fixture(); train(f.ns, 2);
 Object.assign(f.player.skills, {strength: 100, defense: 100, dexterity: 100, agility: 100}); f.calls.length = 0;
 assert.equal(train(f.ns, 2, 'gym:def').state, 'ready'); assert.deepEqual(f.calls, [['stop']]);
});

test('the trained stat is kept until it leads the weakest by five levels', () => {
 const f = fixture({money: 1e9, city: 'Sector-12', skills: {strength: 65, defense: 64, dexterity: 65, agility: 65}});
 f.setWork({type: 'CLASS', location: 'Powerhouse Gym', classType: 'agi'});
 assert.equal(train(f.ns, 2, 'gym:agi').crime, 'gym:agi'); assert.deepEqual(f.calls, []);
 f.player.skills.agility = 69; assert.equal(train(f.ns, 2, 'gym:agi').crime, 'gym:def', 'five levels ahead: switch');
});
