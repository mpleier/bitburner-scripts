import test from 'node:test';
import assert from 'node:assert/strict';
import {hashSpendingDecision} from '../hash-spending-policy.js';

const rank='Exchange for Bladeburner Rank',cash='Sell for Money';
// BN2 2026-12-08: rank 193k had already unlocked Ion Storm (175k) while Daedalus still needed 400k.
function fixture({rankNow=193000,nextRequired=175000,maxRank=400000,corporate=true}={}){
 const now=Date.now(),reset={lastNodeReset:1,lastAugReset:2,currentNode:2};
 const files={
  'tasks/node-route-plan.json':{at:now-1000,nodeReset:1,augReset:2,ownerPid:10,selected:'bladeburner',routes:{bladeburner:{etaMs:null}},
   development:{entry:{joined:true},rankRate:3.56,nextBlackOp:{name:'Next',requiredRank:nextRequired,safe:true,staminaBlocked:false}}},
  'tasks/hash-bladeburner-state.json':{at:now-1000,ownerPid:11,nodeReset:1,augReset:2,joined:true,rank:rankNow,points:3851},
  'tasks/hash-rank-history.json':{nodeReset:1,augReset:2,probed:true,knownMax:true,maxRank:173000,observedRankGain:100},
  'tasks/hash-skill-goal.json':{schemaVersion:1,state:'no-useful-upgrade',points:3851,at:now-1000,ownerPid:11,nodeReset:1,augReset:2},
  'tasks/bladeburner-rank-reserves.json':{maxRank,nodeReset:1,augReset:2},
 };
 if(corporate)files['tasks/corporation-hash-goal.json']={schemaVersion:2,at:now-1000,ownerPid:12,nodeReset:1,augReset:2,priority:true,
  milestone:{action:'Sell for Corporation Funds',label:'Upgrade office X',gap:1e9,reward:1e9,purchases:1,totalHashes:300,target:1.5e9,staged:true},capacityNeed:null};
 return {read:f=>files[f]?JSON.stringify(files[f]):'',getResetInfo:()=>reset,
  ps:()=>[{pid:10,filename:'autopilot.js'},{pid:11,filename:'bladeburner.js'},{pid:12,filename:'corporation-manager.js'}],
  scan:()=>[],disableLog(){},getPlayer:()=>({money:6.7e12}),getServerMoneyAvailable:()=>6.7e12,
  hacknet:{numHashes:()=>600,hashCapacity:()=>640,hashCost:(a,q=1)=>({[rank]:250,'Exchange for Bladeburner SP':250,[cash]:4,'Sell for Corporation Funds':300}[a]*q)}};
}

test('rank keeps its value after the next BlackOp unlocks while the final BlackOp still needs rank',()=>{
 const d=hashSpendingDecision(fixture({corporate:false}),rank);
 assert.equal(d.preferred,rank);
 assert.ok(d.rankSecondsSaved>0);
 assert.equal(d.allowed,true);
});
test('on the Bladeburner route rank toward the exit comes before corporation funds',()=>{
 assert.equal(hashSpendingDecision(fixture(),rank).preferred,rank);
});
test('corporation funds resume once rank has reached the final BlackOp requirement',()=>{
 assert.equal(hashSpendingDecision(fixture({rankNow:400000}),rank).preferred,'Sell for Corporation Funds');
});
