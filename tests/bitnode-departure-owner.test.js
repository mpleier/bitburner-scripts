import test from 'node:test';
import assert from 'node:assert/strict';
import {main} from '../auto-destroy-world-daemon.js';

const reset={currentNode:12,lastNodeReset:5,lastAugReset:6};
/** Bladeburner is complete; run the real script and return what it did, in order. */
async function run({processes=[],cloud=[],files={}}={}){
 const calls=[],data={...files},printed=[];
 const ns={pid:9,disableLog:()=>{},print:m=>printed.push(m),getResetInfo:()=>reset,serverExists:()=>false,getHackingLevel:()=>1,
  scan:()=>cloud.length?['n00dles','cloud-run-0']:['n00dles'],ps:h=>h==='home'?processes:h==='cloud-run-0'?cloud:[],
  read:f=>data[f]||'',write:async(f,v)=>{data[f]=v;if(f==='tasks/save-backup-request.json'){calls.push('backup');
   data['tasks/save-backup-receipt.json']=JSON.stringify({id:JSON.parse(v).id,status:'saved',bytes:1});}},
  rm:()=>true,ls:()=>[],fileExists:()=>false,sleep:async()=>{},isRunning:()=>false,
  bladeburner:{inBladeburner:()=>true,getBlackOpNames:()=>['Operation Daedalus'],getActionCountRemaining:()=>0},
  singularity:{destroyW0r1dD43m0n:async(next,script)=>{calls.push('destroy:'+next+':'+script);}}};
 await main(ns);return {calls,printed:printed.join('\n')};
}
const plan=extra=>({'tasks/bitnode-priority.json':JSON.stringify({nextBn:13,nodeReset:5,autoEnter:true,...extra})});
const goals=extra=>({'tasks/achievement-goals.json':JSON.stringify({nodeReset:5,expiresAt:Date.now()+60000,ownerPid:3,holdDeparture:['GOAL'],...extra})});

test('a running autopilot owns the departure, on home or on a cloud-run host',async()=>{
 for(const where of [{processes:[{pid:2,filename:'autopilot.js'}]},{cloud:[{pid:2,filename:'/autopilot.js'}]}]){
  const r=await run({...where,files:plan()});assert.deepEqual(r.calls,[]);assert.match(r.printed,/autopilot\.js is running/);
 }
});
test('without autopilot the script saves a backup first, then leaves',async()=>{
 assert.deepEqual((await run({files:plan()})).calls,['backup','destroy:13:bootstrap-start.js']);
});
test('a disabled departure and a live achievement hold still apply without autopilot',async()=>{
 assert.deepEqual((await run({files:plan({autoEnter:false})})).calls,[]);
 const processes=[{pid:3,filename:'achievement-manager.js'}];
 assert.deepEqual((await run({processes,files:{...plan(),...goals()}})).calls,[]);
});
test('holds left over from another BitNode, or from a dead owner, do not trap the player',async()=>{
 assert.equal((await run({files:plan({autoEnter:false,nodeReset:4})})).calls.length,2);
 assert.equal((await run({files:{...plan(),...goals()}})).calls.length,2);
});
