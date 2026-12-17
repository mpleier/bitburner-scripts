import test from 'node:test';
import assert from 'node:assert/strict';
import {ensureBn9FreeServerReset,bn9ResetWorker} from '../bootstrap-start.js';

// SF9.3's free starting hacknet server overflowed into Hacknet income (also while the game was closed) and failed
// CHALLENGE_BN9 twice (2026-12-16/17). A soft reset before any install drops it.
function fixture({node=9,nodeReset=100,augReset=100,profile={id:'CHALLENGE_BN9',active:true,nodeReset:100},processes=[],runResult=42}={}){
 const run=[];
 const ns={read:f=>f==='tasks/achievement-profile.json'&&profile?JSON.stringify(profile):'',run:(...a)=>{run.push(a);return runResult;}};
 return {ns,run,reset:{currentNode:node,lastNodeReset:nodeReset,lastAugReset:augReset},processes,result:{}};
}
const call=f=>{ensureBn9FreeServerReset(f.ns,f.reset,f.processes,f.result);return f;};

test('at BN9 start under the challenge, the reset worker is launched',()=>{
 const f=call(fixture());
 assert.deepEqual(f.run,[[bn9ResetWorker,1]]);
 assert.deepEqual(f.result.bn9Reset,{state:'starting',pid:42});
});
test('nothing happens after the first augmentation reset, outside BN9, or without the active challenge',()=>{
 for(const opts of [{augReset:200},{node:8},{profile:null},{profile:{id:'CHALLENGE_BN9',active:false,nodeReset:100}},
  {profile:{id:'CHALLENGE_BN9',active:true,nodeReset:50}},{profile:{id:'CHALLENGE_BN8',active:true,nodeReset:100}}]){
  const f=call(fixture(opts));
  assert.deepEqual(f.run,[],JSON.stringify(opts));
 }
});
test('a running reset worker is not launched twice',()=>{
 const f=call(fixture({processes:[{filename:bn9ResetWorker,pid:7}]}));
 assert.deepEqual(f.run,[]);assert.equal(f.result.bn9Reset.state,'running');
});
