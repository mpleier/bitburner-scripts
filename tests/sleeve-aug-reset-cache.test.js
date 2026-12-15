import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';

const source=readFileSync(new URL('../sleeve.js',import.meta.url),'utf8');

test('augmentation reset invalidates sleeve reputation and augmentation caches immediately',()=>{
 const start=source.indexOf('function invalidateSleeveCachesOnAugReset(');
 assert.ok(start>=0);
 const fnSource=source.slice(start,source.indexOf('\n}',start)+2);
 const state={availableAugs:[['A']],cacheExpiry:[123],reputationTargets:[{name:'X'}],nextRepRefresh:999,
  recoveryOffers:[{name:'A'}],recoveryOffersAt:55,combatGymAt:7,combatGymKey:'k',lastAugReset:3};
 vm.runInNewContext(fnSource+';globalThis.resetCaches=invalidateSleeveCachesOnAugReset;',state);
 assert.equal(state.resetCaches({lastAugReset:3}),false);
 assert.equal(state.availableAugs.length,1);
 assert.equal(state.availableAugs[0][0],'A');
 assert.equal(state.nextRepRefresh,999);
 assert.equal(state.resetCaches({lastAugReset:4}),true);
 assert.equal(state.availableAugs.length,0);
 assert.equal(state.cacheExpiry.length,0);
 assert.equal(state.reputationTargets.length,0);
 assert.equal(state.nextRepRefresh,0);
 assert.equal(state.recoveryOffers,null);
 assert.equal(state.recoveryOffersAt,0);
 assert.equal(state.combatGymKey,null);
 assert.equal(state.lastAugReset,4);
 state.availableAugs=[['B']];
 assert.equal(state.resetCaches({lastAugReset:4}),false);
 assert.equal(state.availableAugs.length,1);
 assert.equal(state.availableAugs[0][0],'B');
});

test('mainLoop checks augmentation reset before refreshing reputation targets and quoting augmentations',()=>{
 const main=source.slice(source.indexOf('async function mainLoop('),source.indexOf('async function pickSleeveTask('));
 const call=main.indexOf('invalidateSleeveCachesOnAugReset(reset)');
 const rep=main.indexOf("if ((4 in ownedSourceFiles) && !options['disable-auto-reputation'] && Date.now() >= nextRepRefresh)");
 const quotes=main.indexOf('const augmentationQuotes=[]');
 assert.ok(call>=0);
 assert.ok(call<rep);
 assert.ok(call<quotes);
});
