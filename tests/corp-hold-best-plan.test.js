import test from 'node:test';
import assert from 'node:assert/strict';
import {corporationFundingGoal} from '../corporation-priority-policy.js';
import {executeCorporationGrowth} from '../corporation-policy.js';

// BN9 2026-12-20: once #13 let global upgrades be ranked, Smart Storage (score 1.5e-3, $2.25b) kept losing to cheaper,
// lower-scored upgrades ($1.12b, 4e-4): cash refilled from ~0 at ~$4m/s, so a $1.12b item was always affordable first.
// With B affordable (cost_B <= cash F), buying B before A only pays when score_B*(cost_A - F + cost_B) > score_A*cost_A,
// which cannot hold for score_B <= score_A. So the best-scoring ordinary plan within reach is saved for.
const info={funds:1.3e9,revenue:7.5e6,expenses:2.1e6},reserve=.1e9,bank=1.2e9;
const office={label:'Upgrade office Tobacco/Sector-12',cost:2.98e9,score:1/2.98e9,priority:2};
const storage={label:'Level Smart Storage',cost:2.25e9,score:1.5e-3,priority:0};
const implants={label:'Level Nuoptimal Nootropic Injector Implants',cost:1.12e9,score:4e-4,priority:0};

test('the best-scoring plan within reach is protected over a cheaper lower-ranked one',()=>{
 const goal=corporationFundingGoal([office,storage,implants],info,reserve,bank);
 assert.equal(goal?.label,'Level Smart Storage');assert.equal(goal.protect,true);assert.equal(goal.amount,1.2e9);
 let bought=[];const run=p=>({...p,run:()=>{bought.push(p.label);return true;}});
 const r=executeCorporationGrowth([run(storage),run(implants)],bank,()=>info.funds,reserve,()=>true,{hold:goal});
 assert.deepEqual(bought,[]);assert.equal(r.decisions.find(d=>d.label===implants.label).state,'growth-reserved');
});
test('a best plan more than half an hour away is not saved for',()=>{
 const goal=corporationFundingGoal([office,{...storage,cost:100e9},implants],info,reserve,bank);
 assert.notEqual(goal?.protect,true);
});
test('an affordable special-priority plan is never held back',()=>{
 const goal=corporationFundingGoal([office,storage,{...implants,priority:1}],info,reserve,bank);
 assert.notEqual(goal?.protect,true);
});
test('repeated cycles buy the best upgrade within minutes instead of starving it',()=>{
 function simulate(){
  let cash=1.3e9,bank=1.2e9,storageAt=null,implantCost=1.12e9;
  for(let t=10;t<=3600;t+=10){
   cash+=4.05e7;bank=Math.min(cash-reserve,bank+4.05e7);
   const plans=[{...storage,run:()=>{cash-=storage.cost;storageAt=t;return true;}},{...implants,cost:implantCost,run:()=>{cash-=implantCost;implantCost*=1.06;return true;}}];
   const goal=corporationFundingGoal(storageAt?plans.slice(1):plans,{...info,funds:cash},reserve,bank);
   bank=executeCorporationGrowth(storageAt?plans.slice(1):plans,bank,()=>cash,reserve,()=>true,{hold:goal}).remaining;
   if(storageAt)return storageAt;
  }
  return null;
 }
 const at=simulate();assert.ok(at!==null&&at<=600,'Smart Storage bought at '+at);
});
