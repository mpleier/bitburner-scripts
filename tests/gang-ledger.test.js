import test from 'node:test';
import assert from 'node:assert/strict';
import {updateGangLedger,gangAscensionRecheckBase,gangAscensionGain} from '../gang-ledger-policy.js';

const reset={lastNodeReset:1,lastAugReset:2};
test('the pre-ascension re-check uses the threshold the planner screened with',()=>{
 // BN10 first ascension: the planner screened at 1.001 but whole-crew plans were re-checked at 1.10, so members with
 // gains between the two were quoted and refused as eligibility-changed on every pass.
 assert.equal(gangAscensionRecheckBase({model:'whole-crew'},1.001),1.001);
 assert.equal(gangAscensionRecheckBase({model:'whole-crew'},1.1),1.1);
 assert.equal(gangAscensionRecheckBase({model:'first-ascension'},1.1),1.001);
});
test('purchases are kept and marked wiped with their lifetime when the member ascends',()=>{
 let l=updateGangLedger(null,{reset,at:1000,purchases:[{member:'A',equipmentName:'Katana',actualCost:5e6,reason:'production',type:'Weapon',lifetimeExpiresAt:601000},
  {member:'A',equipmentName:'Bionic Arms',actualCost:2e8,type:'Augmentation',lifetimeExpiresAt:null},{member:'B',equipmentName:'Vest',actualCost:1e6,type:'Armor'}]});
 l=updateGangLedger(l,{reset,at:301000,ascended:'A'});
 const katana=l.purchases.find(p=>p.item==='Katana'),arms=l.purchases.find(p=>p.item==='Bionic Arms'),vest=l.purchases.find(p=>p.item==='Vest');
 assert.equal(katana.wipedAt,301000);assert.equal(katana.livedSeconds,300);assert.equal(katana.expectedLifetimeSeconds,600);
 assert.equal(arms.wipedAt,null);assert.equal(vest.wipedAt,null);
 assert.deepEqual(l.summary,{spent:5e6+2e8+1e6,wiped:5e6,wipedBeforeExpectedLifetime:5e6});
});
test('rejections keep the quote that was refused, newest twelve',()=>{
 let l=null;for(let i=0;i<15;i++)l=updateGangLedger(l,{reset,at:i,rejection:{name:'T'+i,reason:'eligibility-changed',model:'whole-crew',base:1.1,gain:1.05,loss:3}});
 assert.equal(l.rejections.length,12);assert.equal(l.rejections[0].name,'T3');assert.deepEqual(l.rejections.at(-1),{at:14,name:'T14',reason:'eligibility-changed',model:'whole-crew',base:1.1,gain:1.05,loss:3});
});
test('a new install starts a new ledger; bad input is ignored',()=>{
 const l=updateGangLedger(null,{reset,at:1,purchases:[{member:'A',equipmentName:'Bat',actualCost:1}]});
 assert.equal(updateGangLedger(l,{reset:{...reset,lastAugReset:3},at:2}).purchases.length,0);
 assert.equal(updateGangLedger(l,{reset:{lastNodeReset:1},at:2}),null);
 assert.equal(updateGangLedger(null,{reset,at:1,purchases:[{member:'A',equipmentName:'X',actualCost:NaN}]}).purchases.length,0);
});
test('gain matches the per-member weighted geometric mean',()=>{
 assert.ok(Math.abs(gangAscensionGain({str:1.21,def:1,dex:1,agi:1},{A:{str:1,def:1}},'A')-1.1)<1e-12);
 assert.equal(gangAscensionGain(null,{A:{str:1}},'A'),null);
});
test('a purchase keeps the motive and payback the manager bought it for, not the receipt state',()=>{
 const l=updateGangLedger(null,{reset,at:0,purchases:[{member:'A',equipmentName:'NUKE Rootkit',actualCost:3.9e6,motive:'power',reason:'purchased',type:'Rootkit',paybackSeconds:812.4,usefulSeconds:5000}]});
 assert.equal(l.purchases[0].reason,'power');assert.equal(l.purchases[0].paybackSeconds,812);assert.equal(l.purchases[0].usefulSeconds,5000);
});
