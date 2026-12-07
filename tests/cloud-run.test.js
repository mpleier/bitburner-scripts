import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {cloudDataFile,importClosure,chooseCloudHost,cloudPurchaseRam,cloudPullFiles,cloudRunScript,cloudEligible} from '../cloud-run-policy.js';
import {main as cloudRun} from '../cloud-run.js';

test('shared data files are tasks/ and root json/txt, never Temp or scripts', () => {
 for(const f of ['tasks/a.json','/tasks/b.txt','reserve.txt','autopilot.js.config.txt'])assert.equal(cloudDataFile(f),true,f);
 for(const f of ['Temp/x.txt','/Temp/affordable-augs.txt','helpers.js','tasks/sub/x.json','tasks/a.js'])assert.equal(cloudDataFile(f),false,f);
});

test('the import closure follows relative, root and dynamic imports and fails on a missing file', () => {
 const files={'a.js':"import {x} from './b.js';\nexport {y} from \"lib/c.js\";",'b.js':"const m=await import('./lib/c.js');",'lib/c.js':"import z from '../d.js';",'d.js':'export default 1;'};
 assert.deepEqual(importClosure('a.js',f=>files[f]??null).sort(),['a.js','b.js','d.js','lib/c.js']);
 assert.equal(importClosure('a.js',f=>f==='d.js'?null:files[f]??null),null);
});

test('host choice keeps large cloud-run servers free; purchases start at 1 TB within budget', () => {
 const servers=[{name:'cloud-run',max:1024,used:1000},{name:'cloud-run-0',max:1024,used:900},{name:'cloud-run-1',max:4096,used:0},{name:'daemon-0',max:8192,used:0}];
 assert.equal(chooseCloudHost(servers,40),'cloud-run-0');
 assert.equal(chooseCloudHost(servers,5000),null);
 const cost=s=>s*55000;
 assert.equal(cloudPurchaseRam(21.45,1e9,cost,1048576),1024);
 assert.equal(cloudPurchaseRam(900,1e9,cost,1048576),2048);
 assert.equal(cloudPurchaseRam(21.45,1e6,cost,1048576),null);
});

test('only changed data files and declared outputs come back', () => {
 const m={'tasks/x.json':200,'tasks/old.json':50,'Temp/affordable-augs.txt':300,'Temp/other.txt':300,'helpers.js':400};
 assert.deepEqual(cloudPullFiles(Object.keys(m),{since:100,outputs:['/Temp/affordable-augs.txt'],mtime:f=>m[f]}).sort(),['Temp/affordable-augs.txt','tasks/x.json']);
});

test('autopilot recognises a cloud-run process as the script it runs', () => {
 assert.equal(cloudRunScript({filename:'cloud-run.js',args:[JSON.stringify({script:'faction-manager.js',args:[]})]}),'faction-manager.js');
 assert.equal(cloudRunScript({filename:'faction-manager.js',args:[]}),null);
 const s=readFileSync(new URL('../autopilot.js',import.meta.url),'utf8');
 assert.match(s,/s\.filename == getFilePath\(baseScriptName\) \|\| cloud\(s\)===base/);assert.match(s,/!=='cloud-run\.js'\)return null;try\{return JSON\.parse\(s\.args\?\.\[0\]\)\?\.script/);
 assert.match(s,/Object\.hasOwn\(cloudEligible,scriptName\)&&runnerRam>0&&reclaimHomeRam\(ns,runnerRam\+4\)/);
 assert.ok(Object.hasOwn(cloudEligible,'faction-manager.js'));
});

test('the runner buys a server, copies code and data, runs the script and copies its outputs back', async () => {
 const home={'faction-manager.js':"import {a} from './helpers.js';",'helpers.js':'export const a=1;','reserve.txt':'0','tasks/goals.json':'{}','Temp/private.txt':'x'};
 const remote={},calls=[];let running=true;
 const ns={args:[JSON.stringify({script:'faction-manager.js',args:['--log-only']})],disableLog(){},print(){},tprint(){},atExit(){},
  read:f=>home[f]??'',fileExists:(f)=>f in home,ls:h=>Object.keys(h==='home'?home:remote),getScriptRam:()=>21.45,
  getServerMoneyAvailable:()=>18e9,getServerMaxRam:()=>1024,getServerUsedRam:()=>0,getPlayer:()=>({money:18e9}),
  getFileMetadata:(f,h)=>({mtime:h==='home'?0:Date.now()+5}),
  cloud:{getServerNames:()=>calls.includes('buy')?['cloud-run']:[],getServerLimit:()=>25,getRamLimit:()=>1048576,getServerCost:s=>s*55000,purchaseServer:(n,s)=>{calls.push('buy');return n;}},
  scp:(files,dest,src)=>{calls.push('scp:'+dest);for(const f of files){const v=(src==='home'?home:remote)[f.replace(/^\//,'')];if(dest==='home')home[f.replace(/^\//,'')]='from-cloud';else remote[f]=v;}return true;},
  exec:(f,h,t,...a)=>{calls.push('exec:'+f+':'+h+':'+a.join(','));remote['Temp/affordable-augs.txt']='summary';remote['Temp/private-remote.txt']='y';return 7;},
  isRunning:()=>{const r=running;running=false;return r;},kill(){},sleep:async()=>{}};
 // claimSpending reads the spending plan; none is present, so the unmanaged fallback applies.
 await cloudRun(ns);
 assert.deepEqual(calls.slice(0,3),['buy','scp:cloud-run','exec:faction-manager.js:cloud-run:--log-only']);
 assert.ok('helpers.js' in remote&&'tasks/goals.json' in remote&&!('Temp/private.txt' in remote));
 assert.equal(home['Temp/affordable-augs.txt'],'from-cloud');
 assert.ok(!('Temp/private-remote.txt' in home));
});
