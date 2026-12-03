import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {bladeburnerBlackOpTraining} from '../faction-policy.js';

const reset={lastAugReset:2,lastNodeReset:1};
const now=1e6;
const dev={at:now-1000,augReset:2,nodeReset:1,chanceBlocked:true,target:'Operation Typhoon'};
// BN6.3 before the install: Typhoon at 36%.
const skills={strength:479,defense:479,dexterity:862,agility:518};

test('a chance-blocked Black Op trains the weakest combat stat at the gym, past the next weakest', () => {
 const t=bladeburnerBlackOpTraining(dev,{reset,skills,simulacrum:true,now});
 assert.equal(t.stat,'strength');
 assert.equal(t.target,484);
 assert.equal(t.blackOp,'Operation Typhoon');
 assert.equal(bladeburnerBlackOpTraining(dev,{reset,skills:{...skills,strength:490},simulacrum:true,now}).stat,'defense');
});

test('no gym training without the Simulacrum, a chance block, or fresh state for this reset', () => {
 assert.equal(bladeburnerBlackOpTraining(dev,{reset,skills,simulacrum:false,now}),null);
 assert.equal(bladeburnerBlackOpTraining({...dev,chanceBlocked:false},{reset,skills,simulacrum:true,now}),null);
 assert.equal(bladeburnerBlackOpTraining({...dev,augReset:1},{reset,skills,simulacrum:true,now}),null);
 assert.equal(bladeburnerBlackOpTraining({...dev,at:now-10*60000},{reset,skills,simulacrum:true,now}),null);
 assert.equal(bladeburnerBlackOpTraining(null,{reset,skills,simulacrum:true,now}),null);
 assert.equal(bladeburnerBlackOpTraining(dev,{reset,skills:{strength:1},simulacrum:true,now}),null);
});

test('work-for-factions trains for the Black Op before overgrinding rep', () => {
 const src=readFileSync(new URL('../work-for-factions.js',import.meta.url),'utf8').replaceAll('\r\n','\n');
 const train=src.indexOf('foundWork = await trainCombatStatAtGym(ns, training.stat, training.target);');
 const overgrind=src.indexOf("if (!foundWork && factionsWeCanWorkFor.length > 0 && !options['crime-focus'])");
 assert.ok(train>0&&overgrind>train);
 assert.match(src,/if \(playerInBladeburner && hasSimulacrum\) \{\n[^\n]*bladeburner-development\.json/);
});
