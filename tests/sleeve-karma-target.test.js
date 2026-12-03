import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {shockedKarmaRoute} from '../sleeve-karma-training-policy.js';

// Live BN14 sleeves (2026-12-03): 86 shock, str 34 / def 33, Karma -18.9k, player Homicide 1 karma/s, gym x2.2.
const fx=JSON.parse(readFileSync(new URL('./fixtures/sleeve-karma-bn14.json',import.meta.url),'utf8'));
const base={sleeves:fx.sleeves,crime:fx.homicide,karma:fx.karma,recoveryRate:0.0015*1.07,externalKarmaPerSecond:1,nodeMultiplier:0.4,
 crimeExpMultiplier:1,levelMultipliers:{strength:.5,defense:.5,dexterity:.5,agility:.5},gymExpPerSecond:22};

test('BN14 shocked sleeves train to the fastest target instead of keeping target 0', () => {
 const r=shockedKarmaRoute(base);
 assert.equal(r.action,'train');
 assert.equal(r.target,50);
 const zero=shockedKarmaRoute({...base,trainTargets:[0]});
 assert.ok(r.etaSeconds<zero.etaSeconds,r.etaSeconds+' vs '+zero.etaSeconds);
});

test('a running target within 2% of the fastest is kept; a clearly slower one is replaced', () => {
 assert.equal(shockedKarmaRoute({...base,currentTarget:60}).target,60);
 assert.equal(shockedKarmaRoute({...base,currentTarget:0}).target,50);
});

test('sleeve.js passes the running target to the re-plan', () => {
 const s=readFileSync(new URL('../sleeve.js',import.meta.url),'utf8');
 assert.match(s,/currentTarget:shockedRoute\?\.action==='train'\?shockedRoute\.target:null\}\);/);
});
