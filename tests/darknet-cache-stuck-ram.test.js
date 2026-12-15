import test from 'node:test';
import assert from 'node:assert/strict';
import {main as scout} from '../darknet-node.js';

test('a pending cache frees local watcher/loot RAM to run the cache opener on its host', async () => {
 const files=new Map([['tasks/dnet-cache-rewards-dark%3Acache.json',JSON.stringify({host:'dark:cache',at:0})]]);
 const procs=[{filename:'darknet-cache-watch.js',pid:21,threads:1},{filename:'darknet-loot.js',pid:22,threads:1}];
 const ramFor={ 'darknet-cache.js':2,'darknet-cache-watch.js':5.2,'darknet-loot.js':3.95,'darknet-node.js':7.55 };
 const execs=[],killed=[],stop=Error('stop'),messages=[];
 const ns={pid:7,getHostname:()=> 'dark:cache',disableLog(){},args:[],read:f=>files.get(f)||'',write:async(f,v)=>files.set(f,v),rm:async f=>files.delete(f),
  ls:(h,p='')=>p==='.cache'?['x.cache']:h==='dark:cache'?[...files.keys()]:[],fileExists:f=>f==='darknet-cache.js'||f==='darknet-cache-watch.js'||f==='darknet-loot.js',
  ps:(h)=>h==='dark:cache'?procs:[],getScriptRam:f=>ramFor[f]||1,getServerMaxRam:()=>16,getServerUsedRam:()=>7.55+procs.reduce((s,p)=>s+(ramFor[p.filename]||0)*(p.threads||1),0),
  kill:(x)=>{const pid=typeof x==='number'?x:null;const i=procs.findIndex(p=>p.pid===pid||p.filename===x);if(i<0)return false;killed.push(procs[i].filename);procs.splice(i,1);return true;},
  exec:(f,h,t,...args)=>{execs.push([f,h,t,...args]);return 33;},scp:async()=>true,isRunning:()=>true,hasRootAccess:()=>true,
  getPlayer:()=>({skills:{charisma:1000}}),print:s=>messages.push(s),sleep:async()=>{throw stop;},
  dnet:{getServerDetails:h=>({host:h,modelId:'NIL',hasSession:false,depth:1,passwordLength:0,passwordFormat:'numeric',data:'',isStationary:true,blockedRam:0}),
   getStasisLinkedServers:()=>[],probe:()=>[],getServerRequiredCharismaLevel:()=>0,heartbleed:async()=>({logs:[]})}};
 await assert.rejects(scout(ns),e=>e===stop);
 assert.ok(killed.includes('darknet-cache-watch.js'));
 assert.ok(execs.some(e=>e[0]==='darknet-cache.js'&&e[1]==='dark:cache'));
});