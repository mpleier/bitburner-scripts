import test from 'node:test';
import assert from 'node:assert/strict';
import {ensureStatusAgent} from '../bootstrap-start.js';

// ascend.js stops every script but the Remote API agent, so the bb-api status/command agent (api-status.js)
// disappeared at each augmentation install until someone ran it by hand (2026-12-08/09).
function fixture({processes=[],paused=false,maxRam=1024,usedRam=16,agentRam=7.65,runResult=501}={}){
 const files=new Map();
 if(paused)files.set('remote-control/paused/api-status.js.txt','true');
 const run=[];
 const ns={read:f=>files.get(f)||'',getServerMaxRam:()=>maxRam,getServerUsedRam:()=>usedRam,
  getScriptRam:f=>f==='api-status.js'?agentRam:0,run:(...args)=>{run.push(args);return runResult;}};
 return {ns,run,result:{controllers:[]},processes};
}

test('a missing status agent is relaunched',()=>{
 const f=fixture();
 ensureStatusAgent(f.ns,f.processes,f.result);
 assert.deepEqual(f.run,[['api-status.js',1]]);
 assert.deepEqual(f.result.statusAgent,{script:'api-status.js',pid:501,state:'starting'});
});
test('a running status agent is not launched twice',()=>{
 const f=fixture({processes:[{filename:'api-status.js',pid:9}]});
 ensureStatusAgent(f.ns,f.processes,f.result);
 assert.deepEqual(f.run,[]);assert.equal(f.result.statusAgent.state,'running');
});
test('a paused, absent or RAM-starved status agent is left alone',()=>{
 for(const [opts,state] of [[{paused:true},'paused'],[{agentRam:0},'missing-or-uncompiled'],[{usedRam:1010},'waiting-for-ram']]){
  const f=fixture(opts);
  ensureStatusAgent(f.ns,f.processes,f.result);
  assert.deepEqual(f.run,[]);assert.equal(f.result.statusAgent.state,state);
 }
});
