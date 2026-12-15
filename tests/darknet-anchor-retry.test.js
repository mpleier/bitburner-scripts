import test from 'node:test';
import assert from 'node:assert/strict';
import * as anchor from '../darknet-anchor-policy.js';

test('a failed release receipt retries with backoff instead of finishing done', () => {
 assert.equal(typeof anchor.anchorMaxAttempts,'number');
 const now=100000;
 const request={id:'x',action:'replace',source:'old',target:'new',phase:'release',at:now-1000,expiresAt:now+180000};
 const receipt={id:'x',phase:'release',host:'old',at:now,success:false,message:'Error: Replacement no longer ready'};
 const retried=anchor.advanceAnchorRequest(request,receipt,['old'],now);
 assert.notEqual(retried.phase,'done');
 assert.equal(retried.phase,'release');
 assert.ok(retried.retryAt>now);
 assert.equal(retried.attempts,1);
 assert.equal(anchor.advanceAnchorRequest(retried,receipt,['old'],now+1000),retried);
 let next=retried;
 for(let i=1;i<anchor.anchorMaxAttempts;i++){
  next=anchor.advanceAnchorRequest(next,{...receipt,at:next.retryAt+1,message:receipt.message},['old'],next.retryAt+1);
  if(i<anchor.anchorMaxAttempts-1)assert.equal(next.phase,'release');
 }
 assert.notEqual(next.phase,'release');
 assert.equal(anchor.advanceAnchorRequest(next,{...receipt,at:next.at+1},['old'],next.at+1000),next);
});

test('the scout honors retry backoff and re-runs a failed release when the backoff expires', async () => {
 const mod=await import('../darknet-node.js');
 assert.ok(mod);
 const request={id:'x',owner:7,nodeReset:1,augReset:2,action:'replace',source:'old',target:'new',sourceIdentity:'s',targetIdentity:'t',phase:'release',at:Date.now()-100,expiresAt:Date.now()+180000,retryAt:Date.now()+60000,attempts:1,retryPhase:'release',retryReceiptAt:Date.now()-100};
 const files=new Map([['tasks/dnet-anchor-request.json',JSON.stringify(request)],['tasks/dnet-cache-context.json',JSON.stringify({nodeReset:1,augReset:2})],['tasks/dnet-anchor-receipt.json',JSON.stringify({id:'x',phase:'release',host:'old',at:Date.now()-100,success:false,message:'Error: Replacement no longer ready'})]]);
 let execs=0;
 const ns={getHostname:()=> 'old',fileExists:f=>f==='tasks/dnet-anchor-request.json',scp:async()=>true,read:f=>files.get(f)||'',isRunning:()=>true,ps:()=>[],
  getScriptRam:()=>12,getServerMaxRam:()=>32,getServerUsedRam:()=>8,exec:()=>{execs++;return 55;},write:async()=>{},rm:()=>true};
 assert.equal(await anchor.serviceDarknetAnchor(ns),false);
 assert.equal(execs,0);
 request.retryAt=Date.now()-1;
 files.set('tasks/dnet-anchor-request.json',JSON.stringify(request));
 assert.equal(await anchor.serviceDarknetAnchor(ns),true);
 assert.equal(execs,1);
});