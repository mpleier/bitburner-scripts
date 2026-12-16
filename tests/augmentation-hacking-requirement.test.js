import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {hackingExperienceForLevel,normalizeHackingRequirement,augmentationHackingTimeSaved,basketHackingTimeSaved,hackingInstallValuation,bindingHackingRequirement} from '../augmentation-hacking-policy.js';
import {progressionSpeed,augmentationResetDecision} from '../progression-speed-policy.js';
import {selectAugmentationBasketDrop} from '../faction-policy.js';

const minute=60000,hour=60*minute,day=24*hour;
const seven=[
 {name:'nextSENS Gene Modification',stats:{hacking:1.2}},
 {name:'OmniTek InfoLoad',stats:{hacking:1.2}},
 {name:'Xanipher',stats:{hacking:1.2}},
 {name:'Embedded Netburner Module Core V3 Upgrade',stats:{hacking:1.1}},
 {name:'PC Direct-Neural Interface Optimization Submodule',stats:{hacking:1.1}},
 {name:'Embedded Netburner Module Core V2 Upgrade',stats:{hacking:1.08}},
 {name:'PC Direct-Neural Interface',stats:{hacking:1.08}}
];

test('live BN8 hacking requirement numbers match the native skill inverse and seven-augmentation jump',()=>{
 const before=normalizeHackingRequirement({targetLevel:3000,multiplier:3.97,xpPerSecond:30000});
 assert.ok(Math.abs(before.requiredExperience-9.333298186824105e12)/before.requiredExperience<1e-9);
 assert.ok(before.baselineEtaMs>3000*day);
 const level2500=hackingExperienceForLevel(2500,3.97);
 assert.ok(Math.abs(level2500-1.8228574255733517e11)/level2500<1e-9);
 const jump=basketHackingTimeSaved(seven,before);
 assert.ok(Math.abs(jump.multiplierAfter-9.682045655040001)<1e-9);
 assert.ok(Math.abs(jump.expAfter-8.3086421421394115e6)/jump.expAfter<1e-6);
 assert.ok(jump.afterMs<10*minute);
 assert.ok(jump.timeSavedMs>3000*day-jump.afterMs-1);
 assert.ok(jump.fractionSaved>.999999);
 assert.equal(augmentationHackingTimeSaved({stats:{hacking_exp:2}},before).timeSavedMs,0);
});

test('binding context selects Daedalus 2500 before the Red Pill and daemon 3000 after it',()=>{
 const player={mults:{hacking:3.97}};
 assert.equal(bindingHackingRequirement({player,bitNodeMultipliers:{HackingLevelMultiplier:1},xpPerSecond:30000}).targetLevel,2500);
 assert.equal(bindingHackingRequirement({player,bitNodeMultipliers:{HackingLevelMultiplier:1},daedalusJoined:true,xpPerSecond:30000}).targetLevel,3000);
 assert.equal(bindingHackingRequirement({player,bitNodeMultipliers:{HackingLevelMultiplier:1},redPillInstalled:true,xpPerSecond:30000}).targetLevel,3000);
 assert.equal(bindingHackingRequirement({player,bitNodeMultipliers:{HackingLevelMultiplier:1},route:'bladeburner',xpPerSecond:30000}),null);
 const bn13=bindingHackingRequirement({player,bitNodeMultipliers:{HackingLevelMultiplier:.5},xpPerSecond:30000});
 assert.ok(Math.abs(bn13.multiplier-3.97*.5)<1e-12);
 for(const bad of [{targetLevel:3000,multiplier:0,xpPerSecond:1},{targetLevel:3000,multiplier:1,xpPerSecond:0}])
  assert.equal(normalizeHackingRequirement(bad),null);
});

test('next purchase target and reputation planning prioritize the hacking-requirement time saved',()=>{
 const now=2e6,augReset=2;
 const sources=extra=>({hacking:0,hacknet:0,gang:0,sleeves:0,work:0,crime:0,corporation:0,bladeburner:0,stock:0,casino:0,codingcontract:0,infiltration:0,other:0,...extra});
 const hackingRequirement={targetLevel:2500,multiplier:3.97,xpPerSecond:30000};
 const base={augReset,worth:0,reputation:{A:100},ready:[],targets:[]};
 let previous=progressionSpeed({snapshot:{...base,at:now-62000,income:{at:now-62000,sources:sources()}},now:now-62000,augReset,homeRam:1024}).observation;
 previous=progressionSpeed({snapshot:{...base,at:now-31000,income:{at:now-31000,sources:sources({hacking:31000})}},previous,now:now-31000,augReset,homeRam:1024}).observation;
 const snapshot={...base,at:now,income:{at:now,sources:sources({hacking:62000})},hackingRequirement,
  resetEconomics:{known:true,replacementCost:0},targets:[
   {name:'Cheap filler',cost:100,rep:100,factions:['A'],stats:{hacking:1.0001}},
   {name:'Hacking multiplier',cost:1e6,rep:100,factions:['A'],stats:{hacking:1.2}}
  ]};
 const result=progressionSpeed({snapshot,previous,now,augReset,homeRam:1024});
 assert.equal(result.next.name,'Hacking multiplier');
 assert.ok(result.next.hackingTimeSavedMs>day);
 assert.ok(Number.isFinite(result.next.completionEtaMs));
 assert.equal(result.reputationPlanningContext.targets[0].name,'Hacking multiplier');
 assert.equal(result.reputationPlanningContext.targets[0].hackingTimeSavedMs,result.next.hackingTimeSavedMs);
 const plain=progressionSpeed({snapshot:{...snapshot,hackingRequirement:undefined},previous,now,augReset,homeRam:1024});
 assert.equal(plain.next.name,'Cheap filler');
});

test('augmentation ranking uses the hacking time-saved term to retain skill-multiplier augmentations',()=>{
 const context={targetLevel:2500,multiplier:3.97,xpPerSecond:30000};
 const items=[
  {name:'Hacker',price:100,stats:{hacking:1.2},prereqs:[]},
  {name:'Rep',price:100,stats:{faction_rep:2},prereqs:[]}
 ];
 const plain=selectAugmentationBasketDrop(items,{multiplier:1});
 assert.equal(plain.name,'Hacker');
 const valued=selectAugmentationBasketDrop(items,{multiplier:1,hackingRequirement:context});
 assert.equal(valued.name,'Rep');
 assert.ok(valued.lostBenefit<1&&valued.remaining.some(a=>a.name==='Hacker'));
});

test('installing the queued hacking multipliers turns a multi-year BN8 requirement into minutes and pays back',()=>{
 const now=2e6,augReset=2;
 const hackingRequirement={targetLevel:3000,multiplier:3.97,xpPerSecond:30000};
 const snapshot={at:now,augReset,worth:1e9,ready:seven,reputation:{},targets:[],hackingRequirement,
  resetEconomics:{known:true,replacementCost:0,gangLossPerSecond:0}};
 const previous={at:now-60000,augReset,worth:1e9,reputation:{},fingerprint:JSON.stringify(seven.map(a=>a.name).sort()),lastGrowthAt:now-20*minute};
 const speed=progressionSpeed({snapshot,previous,now,augReset,node:8,elapsed:5*hour,homeRam:1024});
 assert.ok(speed.hackingInstall);
 assert.equal(speed.hackingInstallOverride,true);
 assert.ok(speed.hackingTimeSavedMs>3000*day-speed.hackingInstall.afterMs-1);
 assert.ok(speed.hackingInstall.afterMs<10*minute);
 assert.ok(speed.hackingInstall.timeSavedMs>speed.hackingInstall.installCostMs);
 assert.ok(speed.gain>.9);
 assert.equal(speed.resetPaysBack,true);
 assert.equal(speed.earlyInstall,true);
 assert.equal(augmentationResetDecision({requested:true,speed,now,augReset,nodeReset:1}).allowed,true);
 const blocked=progressionSpeed({snapshot:{...snapshot,ready:[{name:'Small',stats:{hacking:1.001}}]},previous,now,augReset,node:8,elapsed:5*hour,homeRam:1024});
 assert.equal(blocked.hackingInstallOverride,false);
 assert.equal(augmentationResetDecision({requested:true,speed:blocked,now,augReset,nodeReset:1}).allowed,false);
 const stockLoss=hackingInstallValuation({ready:seven,context:hackingRequirement,stockLossMs:4000*day});
 assert.equal(stockLoss.paysBack,false);
 assert.equal(stockLoss.override,false);
});

test('autopilot and faction-manager wire the hacking value without new native calls',()=>{
 const autopilot=readFileSync(new URL('../autopilot.js',import.meta.url),'utf8');
 const factionManager=readFileSync(new URL('../faction-manager.js',import.meta.url),'utf8');
 assert.ok(factionManager.includes("import {bindingHackingRequirement} from './augmentation-hacking-policy.js'"));
 assert.ok(factionManager.includes('hackingRequirement=bindingHackingRequirement'));
 assert.ok(factionManager.includes('readHackingXpRate(ns,nodeRoutePlan)'));
 assert.ok(factionManager.includes("reputationEstimator:estimateMixedAugmentationWait,hackingRequirement:typeof hackingRequirement==='undefined'?null:hackingRequirement"));
 assert.ok(factionManager.includes('hackingRequirement,'));
 assert.ok(autopilot.includes('reducedAugReq = -2'));
 assert.ok(autopilot.includes('speed?.hackingInstall?.override===true'));
 assert.ok(autopilot.includes('speed.hackingInstall.timeSavedMs>speed.hackingInstall.installCostMs'));
});
