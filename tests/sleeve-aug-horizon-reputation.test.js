import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as workPolicy from '../sleeve-work-policy.js';
import {planSleeveWorkAugPurchase,sleeveWorkOutput,sampleSleeveReputation,observeSleeveReputation} from '../sleeve-work-policy.js';
import {planSleeveAugPurchase,allocateSleeveAugBudget} from '../sleeve-development-policy.js';

const reset={lastNodeReset:1,lastAugReset:2};
const keys=['hacking','strength','defense','dexterity','agility','charisma'];
const sleeve=(xp=0)=>({shock:0,sync:100,skills:{...Object.fromEntries(keys.map(k=>[k,Math.max(1,Math.floor(32*Math.log(xp+534.6)-200))])),intelligence:1},
 exp:Object.fromEntries(keys.map(k=>[k,xp])),mults:Object.fromEntries([...keys,...keys.map(k=>k+'_exp'),'faction_rep','company_rep','work_money','bladeburner_analysis'].map(k=>[k,1]))});
const repWork={objective:'reputation',rates:p=>({reputation:p.skills.hacking*p.mults.faction_rep,hackExp:p.mults.hacking_exp})};

test('install horizon reads progression-speed and pending reset plans with a multi-hour default',()=>{
 assert.equal(typeof workPolicy.sleeveAugmentationHorizon,'function');
 const sleeveAugmentationHorizon=workPolicy.sleeveAugmentationHorizon;
 const now=100000;
 const files=new Map();
 const ns={read:p=>files.get(p)||'',getResetInfo:()=>reset};
 let h=sleeveAugmentationHorizon(ns,{now,reset});
 assert.equal(h.source,'default');assert.equal(h.installImminent,false);assert.ok(h.horizonSeconds>=4*3600);
 files.set('tasks/progression-speed.json',JSON.stringify({at:now-1000,augReset:2,next:{eta:3600000},delayMs:60000,paybackLimitMs:4*3600*1000}));
 h=sleeveAugmentationHorizon(ns,{now,reset});
 assert.equal(h.source,'progression-speed');assert.equal(h.horizonSeconds,3660);assert.equal(h.installImminent,false);
 files.set('tasks/progression-speed.json',JSON.stringify({at:now-1000,augReset:2,paybackLimitMs:5*3600*1000}));
 assert.equal(sleeveAugmentationHorizon(ns,{now,reset}).horizonSeconds,5*3600);
 files.set('tasks/augmentation-reset-plan.json',JSON.stringify({pending:true,augReset:2,expiresAt:now+60000}));
 h=sleeveAugmentationHorizon(ns,{now,reset});
 assert.equal(h.installImminent,true);assert.ok(h.horizonSeconds>=6*3600);
 files.set('tasks/augmentation-reset-plan.json',JSON.stringify({pending:true,augReset:99,expiresAt:now+60000}));
 assert.equal(sleeveAugmentationHorizon(ns,{now,reset}).installImminent,false);
});

test('sleeve augmentation ROI uses a long horizon and a small positive-gain margin',()=>{
 const small=planSleeveAugPurchase({sleeve:{shock:0,sync:100},offers:[{name:'Small',cost:1,stats:{faction_rep:1.02}}],budget:1,objective:'reputation',horizon:21600,workForecast:(s,stats,t,reset)=>reset?100*(stats.faction_rep??1):100});
 assert.deepEqual(small.names,['Small']);assert.equal(small.horizon,21600);
 const long=planSleeveAugPurchase({sleeve:sleeve(1e5),offers:[{name:'Rep',cost:1,stats:{faction_rep:1.5,hacking_exp:2}}],budget:1,objective:'reputation',horizon:21600,workForecast:(s,stats,seconds,reset)=>sleeveWorkOutput(s,stats,seconds,repWork,reset)});
 assert.deepEqual(long.names,['Rep']);assert.ok(long.horizon>900);
});

test('long-horizon purchases include every beneficial affordable augmentation ordered by gain per cost',()=>{
 const offers=[{name:'Better',cost:10,stats:{strength:4}},{name:'Cheaper',cost:5,stats:{dexterity:1.5}}];
 const forecast=(s,stats,t,reset)=>reset?100*(stats.strength??1)*(stats.dexterity??1):100;
 const p=planSleeveAugPurchase({sleeve:{shock:0,sync:100},offers,budget:15,objective:'xp',horizon:21600,workForecast:forecast});
 assert.deepEqual(p.names,['Better','Cheaper']);
 const q=allocateSleeveAugBudget([{index:0,plan:p}],15);
 assert.deepEqual(q.plan[0].names,['Better','Cheaper']);
});

test('an imminent player install buys remaining useful affordable augmentations including below min batch',()=>{
 const forecast=(s,stats,t,reset)=>reset?100*(stats.strength??1):100;
 const offers=[{name:'Useful',cost:1,stats:{strength:1.05}},{name:'Other',cost:100,stats:{strength:2}},{name:'Other2',cost:100,stats:{strength:2}}];
 const normal=planSleeveAugPurchase({sleeve:{shock:0,sync:100},offers,budget:1,objective:'xp',horizon:21600,minBatch:2,workForecast:forecast});
 assert.deepEqual(normal.names,[]);
 const pending=planSleeveAugPurchase({sleeve:{shock:0,sync:100},offers,budget:1,objective:'xp',horizon:900,minBatch:2,installImminent:true,workForecast:forecast});
 assert.deepEqual(pending.names,['Useful']);
 const now=Date.now(),files=new Map([['tasks/augmentation-reset-plan.json',JSON.stringify({pending:true,augReset:2,expiresAt:now+60000})]]);
 const ns={read:p=>files.get(p)||'',getResetInfo:()=>reset,sleeve:{getSleeve:()=>sleeve(1e9),getTask:()=>task},getPlayer:()=>({jobs:{}}),
  singularity:{getFactionFavor:()=>0},formulas:{work:{factionGains:p=>({reputation:p.skills.hacking*p.mults.faction_rep,hackExp:p.mults.hacking_exp})}},isRunning:()=>false};
 const task={type:'FACTION',factionName:'Test',factionWorkType:'hacking'};
 const plan=planSleeveWorkAugPurchase(ns,0,[{name:'Rep',cost:1,stats:{faction_rep:20}}],100,{task,minBatch:1},planSleeveAugPurchase,sleeveWorkOutput);
 assert.equal(plan.installImminent,true);assert.ok(plan.horizon>=6*3600);assert.deepEqual(plan.names,['Rep']);
});

test('reputation sampler applies the sleeve favor multiplier to both factions and companies',()=>{
 let tasks=[{type:'FACTION',factionName:'Aevum',factionWorkType:'hacking'}],favor=150,companyFavor=200;
 const person={shock:0,sync:100,storedCycles:0,mults:{faction_rep:1}};
 const ns={getPlayer:()=>({jobs:{C:'Intern'}}),sleeve:{getNumSleeves:()=>tasks.length,getTask:i=>tasks[i],getSleeve:()=>person},
  singularity:{getCurrentWork:()=>null,getFactionFavor:()=>favor,getFactionRep:()=>300,getCompanyFavor:()=>companyFavor,getCompanyRep:()=>400},
  gang:{inGang:()=>false},formulas:{work:{factionGains:()=>({reputation:2}),companyGains:()=>({reputation:3})}}};
 assert.equal(sampleSleeveReputation(ns)[0].rate,25);
 tasks=[{type:'COMPANY',companyName:'C'}];
 assert.equal(sampleSleeveReputation(ns)[0].rate,45);
});

test('reputation audit calibrates from thirty-second deltas with bounded factors used by ROI',()=>{
 const quote=(rep,rate=10,key='faction')=>({index:0,eligible:true,key,rep,rate});
 const measure=factor=>{let r=null;for(let t=0;t<=30;t+=10)r=observeSleeveReputation(r,[quote(t*10*factor)],1000+t*1000,reset,7);return r;};
 const measured=measure(2);
 assert.equal(measured.results[0].calibration,2);assert.equal(measured.calibrations[0].factor,2);
 assert.equal(measure(10).calibrations[0].factor,4);
 assert.equal(measure(.01).calibrations[0].factor,.25);
 const task={type:'FACTION',factionName:'Test',factionWorkType:'hacking'};
 const make=calibration=>({read:()=>'',getResetInfo:()=>reset,sleeve:{getSleeve:()=>sleeve(1e9),getTask:()=>task},getPlayer:()=>({jobs:{}}),
  singularity:{getFactionFavor:()=>0},formulas:{work:{factionGains:p=>({reputation:p.skills.hacking*p.mults.faction_rep,hackExp:p.mults.hacking_exp})}},isRunning:()=>false});
 const offers=[{name:'Rep',cost:1,stats:{faction_rep:20}}],options={task,minBatch:1,horizonSeconds:21600};
 const uncalibrated=planSleeveWorkAugPurchase(make(1),0,offers,100,options,planSleeveAugPurchase,sleeveWorkOutput);
 const calibrated=planSleeveWorkAugPurchase(make(2),0,offers,100,{...options,reputationCalibration:2},planSleeveAugPurchase,sleeveWorkOutput);
 assert.deepEqual(uncalibrated.names,['Rep']);assert.equal(calibrated.reputationCalibration,2);
 assert.ok(calibrated.output>uncalibrated.output*1.9);
});

test('sleeve manager wires install horizon and observed reputation calibration into purchase quotes',()=>{
 const source=readFileSync(new URL('../sleeve.js',import.meta.url),'utf8');
 assert.match(source,/sleeveAugmentationHorizon\(ns,\{reset\}\)/);
 assert.match(source,/horizonSeconds:sleeveAugmentationHorizonState\?\.horizonSeconds/);
 assert.match(source,/reputationCalibration/);
 assert.match(source,/installImminent:sleeveAugmentationHorizonState\?\.installImminent===true/);
});
