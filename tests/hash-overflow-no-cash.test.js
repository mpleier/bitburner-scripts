import test from 'node:test';
import assert from 'node:assert/strict';
import {spendHashOverflowWithoutCash,spendHashesWithPolicy,hashSpendingDecision} from '../hash-spending-policy.js';
import {challengeRules} from '../achievement-policy.js';

// BN9 2026-12-16: SF9.3's free starting server overflowed with spend-hacknet-hashes.js blocked; the game converted the
// overflow to cash ($2.2b of Hacknet income), failing CHALLENGE_BN9.
function fixture({hashes=1000,capacity=1000,costs={}}={}){
 const now=Date.now(),reset={lastNodeReset:1,lastAugReset:2,currentNode:9},calls=[],files={
  'tasks/achievement-profile.json':JSON.stringify({nodeReset:1,node:9,id:'CHALLENGE_BN9',active:true,deniedActions:['hacknetMoney','hacknetExpense']}),
  'tasks/node-route-plan.json':JSON.stringify({at:now,nodeReset:1,augReset:2,ownerPid:1,selected:'bladeburner',routes:{bladeburner:{etaMs:null}},development:{nextBlackOp:{rankGap:0}}})};
 const state={hashes,capacity,costs:{'Exchange for Bladeburner Rank':250,'Exchange for Bladeburner SP':400,'Improve Gym Training':50,'Improve Studying':50,'Generate Coding Contract':200,'Sell for Money':4,...costs}};
 const ns={pid:2,read:f=>files[f]||'',write(){},getResetInfo:()=>reset,ps:()=>[{pid:1,filename:'autopilot.js',args:[]},{pid:2,filename:'spend-hacknet-hashes.js',args:[]}],scan:()=>[],
  getPlayer:()=>({money:1e9}),getServerMoneyAvailable:()=>1e9,bladeburner:{inBladeburner:()=>true,getRank:()=>1000,getSkillPoints:()=>0},
  hacknet:{numHashes:()=>state.hashes,hashCapacity:()=>state.capacity,hashCost:a=>state.costs[a],
   spendHashes:(a,t,q=1)=>{calls.push(a);const c=state.costs[a]*q;if(c>state.hashes)return false;state.hashes-=c;state.costs[a]+=c;return true;}}};
 return {ns,state,calls};
}

test('the BN9 challenge rule no longer blocks the hash spender, only Hacknet money and expenses',()=>{
 assert.ok(!challengeRules[9].scripts.includes('spend-hacknet-hashes.js'));
 assert.deepEqual([...challengeRules[9].actions].sort(),['hacknetExpense','hacknetMoney']);
});
test('overflow goes to non-cash upgrades through the real policy, never to Sell for Money',()=>{
 const f=fixture();
 const receipts=spendHashOverflowWithoutCash(f.ns,30,{ownerPid:2,script:'spend-hacknet-hashes.js'});
 assert.ok(receipts.length>0);
 assert.ok(!f.calls.includes('Sell for Money'));
 assert.ok(f.state.hashes+30<=f.state.capacity);
});
test('nothing is bought while the pool can absorb the next tick',()=>{
 const f=fixture({hashes:500});
 assert.deepEqual(spendHashOverflowWithoutCash(f.ns,30,{},spendHashesWithPolicy),[]);
 assert.deepEqual(f.calls,[]);
});
test('it stops when no sink is affordable instead of looping',()=>{
 const f=fixture({hashes:1000,costs:{'Exchange for Bladeburner Rank':5000,'Exchange for Bladeburner SP':5000,'Improve Gym Training':5000,'Improve Studying':5000,'Generate Coding Contract':5000}});
 assert.deepEqual(spendHashOverflowWithoutCash(f.ns,30),[]);
});
