import test from 'node:test';
import assert from 'node:assert/strict';
import * as ramPolicy from '../darknet-ram-policy.js';

test('non-adjacent home RAM recovery is skipped instead of execing a not-adjacent worker', async () => {
 const calls=[], notes=[];
 const ns={pid:7,getHostname:()=> 'home',dnet:{probe:()=>['other']},fileExists:()=>true,ps:()=>[],
  getScriptRam:()=>3,getServerMaxRam:()=>32,getServerUsedRam:()=>15,getPlayer:()=>({}),
  formulas:{dnet:{getExpectedRamBlockRemoved:(_d,n)=>n*0.2}},exec:(...args)=>{calls.push(args);return 99;},read:()=>'',write:async()=>{},rm:()=>true};
 assert.equal(typeof ramPolicy.chooseRamRecoverySource,'function');
 assert.equal(await ramPolicy.scheduleRamRecovery(ns,'target',{blockedRam:4,hasSession:true},[1,2,'target'],'root',(r)=>notes.push(r)),0);
 assert.deepEqual(notes,['not-adjacent']);
 assert.equal(calls.length,0);
});

test('home schedules only adjacent targets and delegation execs on a target-adjacent lease holder', async () => {
 assert.equal(typeof ramPolicy.orderRamRecoveryTargets,'function');
 assert.equal(typeof ramPolicy.chooseRamRecoverySource,'function');
 const rows=ramPolicy.orderRamRecoveryTargets([{host:'small',details:{blockedRam:4}},{host:'large',details:{blockedRam:40}},{host:'mid',details:{blockedRam:12}}]);
 assert.deepEqual(rows.map(r=>r.host),['large','mid','small']);
 const scope=[1,2,'target','(RAM Recovery)','model'],now=Date.now();
 const surveys=[
  {host:'home',pid:1,live:true,neighbours:['target']},
  {host:'relay',pid:77,live:true,neighbours:['target']},
  {host:'stale',pid:78,live:true,neighbours:['target']}
 ];
 const leases=[
  {host:'relay',pid:77,scope,expiresAt:now+60000},
  {host:'stale',pid:78,scope,expiresAt:now-1}
 ];
 const source=ramPolicy.chooseRamRecoverySource({target:'target',surveys,leases,scope,self:'home',now});
 assert.equal(source.host,'relay');assert.equal(source.pid,77);
 assert.equal(ramPolicy.chooseRamRecoverySource({target:'target',surveys,leases:[],scope,self:'home',now}),null);
 const calls=[];
 const ns={pid:7,getHostname:()=> 'home',dnet:{probe:()=>['target']},fileExists:()=>true,ps:(h)=>h==='home'?[]:[{filename:'darknet-node.js',pid:77}],
  getScriptRam:()=>3,getServerMaxRam:(h)=>h==='home'?32:64,getServerUsedRam:(h)=>h==='home'?15:20,getPlayer:()=>({}),
  formulas:{dnet:{getExpectedRamBlockRemoved:(_d,n)=>n*0.5}},exec:(...args)=>{calls.push(args);return 12;},read:()=>'',write:async()=>{},rm:()=>true};
 assert.equal(await ramPolicy.scheduleRamRecovery(ns,'target',{blockedRam:1.2,hasSession:true},scope,'tok',()=>{},'pw'),12);
 assert.equal(calls[0][1],'home');
 const homeCall=calls[0];
 calls.length=0;
 assert.equal(await ramPolicy.scheduleRamRecovery(ns,'remote',{blockedRam:1.2,hasSession:true},scope,'lease-token',()=>{},'pw',{sourceHost:'relay',parentPid:77}),12);
 assert.equal(calls[0][1],'relay');
 assert.equal(calls[0][3],'remote');assert.equal(calls[0][4],77);assert.equal(calls[0][6],'lease-token');
 assert.equal(homeCall[3],'target');
});