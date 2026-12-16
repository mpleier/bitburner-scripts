import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as spendingPolicy from '../spending-policy.js';
const {spendingPlan}=spendingPolicy;

const signals=extra=>({bottleneck:'reputation',...extra,activeCategories:{graft:true,soa:true,sleeves:true,sleeveExpansion:false,gang:true,corporation:true,shares:true,home:true}});
const base={money:100e9,reserve:0,homeRam:128,node:8,ownerPid:3,reset:1,epoch:1000};

test('zero HacknetNodeMoney removes the hacknet allowance only when hashes cannot be spent',()=>{
 const hacknetBudgetUseful=spendingPolicy.hacknetBudgetUseful??(()=>true);
 assert.equal(typeof spendingPolicy.hacknetBudgetUseful,'function');
 assert.equal(hacknetBudgetUseful({HacknetNodeMoney:0},{}),false);
 assert.equal(hacknetBudgetUseful({HacknetNodeMoney:0},{hashes:4}),true);
 assert.equal(hacknetBudgetUseful({HacknetNodeMoney:0},{hashesUseful:true}),true);
 assert.equal(hacknetBudgetUseful({HacknetNodeMoney:0.3},{}),true);
 assert.equal(hacknetBudgetUseful(undefined,{}),true);
 const normal=spendingPlan({...base,bitNodeMults:{HacknetNodeMoney:1},signals:signals({})});
 const zero=spendingPlan({...base,bitNodeMults:{HacknetNodeMoney:0},signals:signals({})});
 assert.ok(normal.allowances.hacknet>0);
 assert.equal(zero.allowances.hacknet,0);
 assert.ok(zero.allowances.shares>normal.allowances.shares);
 assert.ok(zero.allowances.graft>normal.allowances.graft);
 assert.ok(Math.abs(Object.values(zero.allowances).reduce((a,b)=>a+b,0)-Object.values(normal.allowances).reduce((a,b)=>a+b,0))<.001);
 const held=spendingPlan({...base,bitNodeMults:{HacknetNodeMoney:0},signals:signals({hashes:8})});
 assert.ok(held.allowances.hacknet>0);
});

test('home gets no allowance once its RAM targets are met and the weight moves to useful categories',()=>{
 const target={complete:true,target:1024};
 const unmet=spendingPlan({...base,homeRam:128,bitNodeMults:{HacknetNodeMoney:1},signals:signals({fullHomeRam:target})});
 const met=spendingPlan({...base,homeRam:4096,bitNodeMults:{HacknetNodeMoney:1},signals:signals({fullHomeRam:target})});
 const essentialMet=spendingPlan({...base,homeRam:1024,bitNodeMults:{HacknetNodeMoney:1},signals:signals({essentialHomeRam:{target:1024}})});
 assert.ok(unmet.allowances.home>0);
 assert.equal(met.allowances.home,0);
 assert.equal(essentialMet.allowances.home,0);
 assert.ok(met.allowances.shares>unmet.allowances.shares);
 assert.ok(met.allowances.graft>unmet.allowances.graft);
 assert.ok(Math.abs(Object.values(met.allowances).reduce((a,b)=>a+b,0)-Object.values(unmet.allowances).reduce((a,b)=>a+b,0))<.001);
});

test('other BitNode budgets are unchanged and autopilot passes the multipliers',()=>{
 const a=spendingPlan({...base,node:10,homeRam:128,signals:signals({})});
 const b=spendingPlan({...base,node:10,homeRam:128,bitNodeMults:{HacknetNodeMoney:0.5},signals:signals({})});
 assert.deepEqual(b.allowances,a.allowances);
 const src=readFileSync(new URL('../autopilot.js',import.meta.url),'utf8');
 assert.match(src,/spendingPlan\(\{money:player\.money,reserve:Number\(ns\.read\('reserve\.txt'\)\)\|\|0,homeRam,node:resetInfo\.currentNode,ownerPid:ns\.pid,reset:resetInfo\.lastAugReset,signals,stocks,bitNodeMults\}\)/);
 assert.match(src,/signals:\{bottleneck:'ram',essentialHomeRam:\{target\},bootstrapRam:target\},bitNodeMults\}\)/);
});
