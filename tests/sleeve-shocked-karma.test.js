import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {shockedKarmaRoute} from '../sleeve-karma-training-policy.js';

const homicide = {time: 3000, karma: 3, difficulty: 1, strength_success_weight: 2, defense_success_weight: 2, dexterity_success_weight: .5, agility_success_weight: .5,
 strength_exp: 2, defense_exp: 2, dexterity_exp: 2, agility_exp: 2};
const sleeve = shock => ({shock, sync: 100, skills: {strength: 1, defense: 1, dexterity: 2, agility: 2, intelligence: 107}, exp: {strength: 0, defense: 0, dexterity: 0, agility: 0}, mults: {}});
const bn6 = {sleeves: Array.from({length: 8}, () => sleeve(93.3)), crime: homicide, karma: -1156, recoveryRate: 0.00154, externalKarmaPerSecond: 0.076};

test('BN6 start: training while shocked reaches the gang well before recovering first', () => {
 const r = shockedKarmaRoute(bn6);
 assert.equal(r.action, 'train');
 assert.ok(r.target >= 25 && r.target <= 100, String(r.target));
 assert.ok(r.recoverSeconds > 18 * 3600 && r.recoverSeconds < 24 * 3600, String(r.recoverSeconds / 3600));
 assert.ok(r.etaSeconds < 12 * 3600, String(r.etaSeconds / 3600));
});

test('nearly recovered sleeves keep recovering', () => {
 assert.equal(shockedKarmaRoute({...bn6, sleeves: Array.from({length: 8}, () => sleeve(2))}).action, 'recover');
});

test('missing evidence keeps the recovery route', () => {
 for (const patch of [{crime: null}, {recoveryRate: 0}, {sleeves: []}, {karma: -54000}])
  assert.equal(shockedKarmaRoute({...bn6, ...patch}).action, 'recover', JSON.stringify(patch));
});

test('sleeve.js trains or commits Homicide for karma-gym instead of recovering', () => {
 const s = readFileSync(new URL('../sleeve.js', import.meta.url), 'utf8');
 assert.match(s, /startupPlan\.stage=shockedRoute\.action==='train'\?'shocked-karma':'shock-recovery';/);
 assert.match(s, /if\(openingTask==='karma-gym'\)\{/);
 assert.ok(s.indexOf("if(openingTask==='karma-gym')") < s.indexOf("if(openingTask==='recovery')"));
});

test('the plan survives training sleeves losing their measured recovery rate', () => {
 const s = readFileSync(new URL('../sleeve.js', import.meta.url), 'utf8');
 assert.match(s, /if\(rates\.length\)lastRecoveryRate=/);
 assert.match(s, /const recoveryRate=lastRecoveryRate>0\?lastRecoveryRate:0\.0002\*5\*/);
 assert.match(s, /!Number\.isFinite\(shockedRoute\.recoverSeconds\)/);
});
