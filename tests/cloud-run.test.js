import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {cloudDataFile,importClosure,chooseCloudHost,cloudPurchaseRam,cloudPullFiles,cloudPushFiles,cloudRunScript,cloudEligible,cloudRunHosts,cloudSeedFiles,cloudPreferred,cloudManagerReserve} from '../cloud-run-policy.js';
import {main as cloudRun} from '../cloud-run.js';
import {main as cloudSync} from '../cloud-sync.js';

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
 assert.equal(cloudPurchaseRam(859,1024*55000,cost,1048576),1024,'an unaffordable 2x still buys the 1 TB it fits');
});

test('only changed data files and declared outputs come back', () => {
 const m={'tasks/x.json':200,'tasks/old.json':50,'Temp/affordable-augs.txt':300,'Temp/other.txt':300,'helpers.js':400};
 assert.deepEqual(cloudPullFiles(Object.keys(m),{since:100,outputs:['/Temp/affordable-augs.txt'],mtime:f=>m[f]}).sort(),['Temp/affordable-augs.txt','tasks/x.json']);
});

test('autopilot recognises a cloud-run process as the script it runs, with that script\'s own args', () => {
 assert.equal(cloudRunScript({filename:'cloud-run.js',args:[JSON.stringify({script:'faction-manager.js',args:[]})]}),'faction-manager.js');
 assert.equal(cloudRunScript({filename:'faction-manager.js',args:[]}),null);
 const src=readFileSync(new URL('../autopilot.js',import.meta.url),'utf8').replaceAll('\r\n','\n');
 const start=src.indexOf('function findScriptHelper(');let depth=0,i=src.indexOf('{',start);
 for(;i<src.length;i++){if(src[i]==='{')depth++;else if(src[i]==='}'&&--depth===0)break;}
 const findScriptHelper=new Function('getFilePath',src.slice(start,i+1)+';return findScriptHelper;')(n=>n);
 const procs=[{pid:3,filename:'stats.js',args:[]},{pid:9,filename:'cloud-run.js',args:[JSON.stringify({script:'daemon.js',args:['--reserved-ram',64]})]}];
 const found=findScriptHelper('daemon.js',procs);
 assert.equal(found.pid,9);assert.deepEqual(found.args,['--reserved-ram',64]);
 assert.equal(findScriptHelper('stats.js',procs).pid,3);
 assert.equal(findScriptHelper('gangs.js',procs),undefined);
 assert.match(src,/Object\.hasOwn\(cloudEligible,scriptName\)&&runnerRam>0&&reclaimHomeRam\(ns,runnerRam\+4\)/);
 assert.ok(Object.hasOwn(cloudEligible,'faction-manager.js')&&cloudEligible['daemon.js'].allScripts);
});

test('home data changes go out, except files just pulled from the cloud copy', () => {
 const m={'tasks/spending-plan.json':500,'reserve.txt':500,'tasks/pulled.json':500,'tasks/old.json':10,'Temp/x.txt':500,'helpers.js':500};
 const pulled=new Map([['tasks/pulled.json',499]]);
 assert.deepEqual(cloudPushFiles(Object.keys(m),{since:100,pulled,mtime:f=>m[f]}).sort(),['reserve.txt','tasks/spending-plan.json']);
 // Only a newer copy moves: a stale copy on another cloud host must not replace home's, nor home's a newer host copy.
 const host={'tasks/daemon-readiness.json':500,'tasks/old.json':200},home={'tasks/daemon-readiness.json':400,'tasks/old.json':300};
 assert.deepEqual(cloudPullFiles(Object.keys(host),{since:100,mtime:f=>host[f],homeMtime:f=>home[f]}),['tasks/daemon-readiness.json']);
 assert.deepEqual(cloudPushFiles(Object.keys(home),{since:100,mtime:f=>home[f],hostMtime:f=>host[f]}),['tasks/old.json']);
});

test('the daemon runs on whatever host it starts on and keeps helper room there', () => {
 const d=readFileSync(new URL('../daemon.js',import.meta.url),'utf8');
 assert.match(d,/daemonHost = ns\.getHostname\(\);/);
 assert.match(d,/readStockManipulationSnapshot\([^\n]*\[\.\.\.ns\.ps\('home'\),\.\.\.\(daemonHost!=='home'\?ns\.ps\(daemonHost\):\[\]\)\]/);
 assert.match(d,/this\.name===daemonHost&&daemonHost!=='home'\)maxRam=Math\.max\(0,maxRam-cloudDaemonReserve\(\)\)/);
});

test('the runner buys a server, copies code and data, runs the script and copies its outputs back', async () => {
 const home={'faction-manager.js':"import {a} from './helpers.js';",'helpers.js':'export const a=1;','reserve.txt':'0','tasks/goals.json':'{}','Temp/private.txt':'x'};
 const remote={},calls=[];let running=true;
 const ns={args:[JSON.stringify({script:'faction-manager.js',args:['--log-only']})],disableLog(){},print(){},tprint(){},atExit(){},
  read:f=>home[f]??'',fileExists:(f,h='home')=>f in (h==='home'?home:remote),ls:h=>Object.keys(h==='home'?home:remote),getScriptRam:()=>21.45,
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
test('a long-running daemon gets every script, starts the one cloud-sync and the runner exits', async () => {
 const home={'daemon.js':"import {a} from './helpers.js';",'helpers.js':'x','Remote/weak-target.js':'w','Tasks/contractor.js':'c','cloud-sync.js':'s','reserve.txt':'0','Temp/t.js':'t'};
 const remote={},execs=[];let polled=false;
 const mk=syncRunning=>({args:[JSON.stringify({script:'daemon.js',args:['--x']})],disableLog(){},print(){},tprint(){},atExit(){},nuke(){},
  read:f=>home[f]??'',fileExists:f=>f in home,ls:(h,sub)=>Object.keys(h==='home'?home:remote).filter(f=>!sub||f.includes(sub)),getScriptRam:()=>69,
  getServerMoneyAvailable:()=>18e9,getServerMaxRam:()=>1024,getServerUsedRam:()=>0,getFileMetadata:()=>({mtime:0}),
  cloud:{getServerNames:()=>['cloud-run'],getServerLimit:()=>25,getRamLimit:()=>1048576,getServerCost:s=>s*55000,purchaseServer:()=>''},
  scp:(files,dest)=>{for(const f of [files].flat())if(dest!=='home')remote[f]=home[f];return true;},
  exec:(f,h,t,...a)=>{execs.push(f+'@'+h+':'+a.join(','));return 7;},ps:h=>h==='cloud-run'&&syncRunning?[{filename:'cloud-sync.js',pid:70}]:[],scan:()=>['cloud-run','n00dles'],
  isRunning:()=>{polled=true;return true;},sleep:async()=>{throw Error('runner should not wait');}});
 await cloudRun(mk(false));
 assert.ok('Remote/weak-target.js' in remote&&'Tasks/contractor.js' in remote&&!('Temp/t.js' in remote),'every non-Temp script copied');
 assert.deepEqual(execs,['daemon.js@cloud-run:--x','cloud-sync.js@cloud-run:']);
 assert.equal(polled,false,'the runner does not stay resident');
 execs.length=0;await cloudRun(mk(true));
 assert.deepEqual(execs,['daemon.js@cloud-run:--x'],'a running cloud-sync is not duplicated');
});
test('cloud-sync carries changes between home and every cloud-run host, never straight back to their source', async () => {
 const files={home:{'reserve.txt':'0'},a:{},b:{}},mt={home:{},a:{},b:{}};
 let fake=1e6,ticks=0;const realNow=Date.now;Date.now=()=>fake;
 const ns={disableLog(){},print(){},getHostname:()=>'a',pid:5,ps:()=>[{filename:'cloud-sync.js',pid:5}],scan:()=>['a','b','n00dles'].map(h=>h==='n00dles'?h:'cloud-run-'+h),
  ls:h=>Object.keys(files[h.replace('cloud-run-','')]),getFileMetadata:(f,h)=>({mtime:mt[h.replace('cloud-run-','')][f]??0}),
  scp:(list,dest,src)=>{const d=dest.replace('cloud-run-',''),s=src.replace('cloud-run-','');for(const f of list){files[d][f]=files[s][f];mt[d][f]=Date.now();}return true;},
  sleep:async()=>{fake+=10000;ticks++;
   if(ticks===1){files.a['tasks/daemon-status.json']='new';mt.a['tasks/daemon-status.json']=fake;files.home['tasks/spending-plan.json']='plan';mt.home['tasks/spending-plan.json']=fake;}
   if(ticks===4)throw Error('stop');}};
 try{await assert.rejects(cloudSync(ns),/stop/);}finally{Date.now=realNow;}
 assert.equal(files.home['tasks/daemon-status.json'],'new','cloud output came home');
 assert.equal(files.b['tasks/daemon-status.json'],'new','and went on to the other host');
 assert.equal(files.a['tasks/spending-plan.json'],'plan');assert.equal(files.b['tasks/spending-plan.json'],'plan','home change went out');
 const copies=[];ns.scp=(l,d,s)=>{copies.push(s+'>'+d);return true;};
 ns.ps=()=>[{filename:'cloud-sync.js',pid:5},{filename:'cloud-sync.js',pid:9}];
 await cloudSync(ns);assert.deepEqual(copies,[],'a second instance stands down');
});
test('autopilot follows a cloud-run launch to the script it left running', () => {
 const a=readFileSync(new URL('../autopilot.js',import.meta.url),'utf8');
 assert.match(a,/const moved=runningScripts\.find\(p=>p\.host&&p\.host!=='home'&&String\(p\.filename\)\.replace\(\/\^\\\/\/,''\)===record\.script&&JSON\.stringify\(p\.args\)===JSON\.stringify\(record\.args\)\);if\(moved\)record=\{\.\.\.record,pid:moved\.pid\};/);
});
test('cloud-run hosts and eligibility', () => {
 assert.deepEqual(cloudRunHosts({scan:()=>['cloud-run','cloud-run-0','daemon-1','n00dles']}),['cloud-run','cloud-run-0']);
 assert.deepEqual(cloudRunHosts({scan:()=>{throw Error('no');}}),[]);
 for(const s of ['work-for-factions.js','bladeburner.js','sleeve.js','gangs.js','corporation-manager.js'])assert.ok(cloudEligible[s]?.allScripts,s);
 for(const s of ['ascend.js','casino.js','bootstrap-start.js','remote-api-agent.js','stanek.js'])assert.ok(!Object.hasOwn(cloudEligible,s),s);
});
test('script-presence checks across the scripts include cloud-run hosts; home-RAM accounting does not', () => {
 const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');
 const inline="[...ns.ps('home'),...(()=>{try{ns.disableLog?.('scan');return ns.scan('home').filter(h=>h.startsWith('cloud-run')).flatMap(h=>ns.ps(h));}catch{return [];}})()]";
 for(const f of ['work-for-factions.js','sleeve.js','spending-policy.js','reliability-manager.js'])assert.ok(read(f).includes(inline),f);
 for(const f of ['home-ram-policy.js','core-startup-policy.js','manager-capacity-policy.js'])assert.ok(!read(f).includes(inline),f);
 const a=read('autopilot.js');
 assert.match(a,/const homeScripts = runningScripts\.filter\(p => !p\.host \|\| p\.host === 'home'\);/);
 assert.match(a,/managerCapacityPlan\(ns,fullManagers,homeScripts\)/);
 const d=read('daemon.js');assert.match(d,/this\.name!==daemonHost&&this\.name\.startsWith\('cloud-run'\)\)return 0;/);
});
test('a launch seeds data files the host lacks or holds older, never over a newer cloud write', () => {
 const home={'tasks/daemon-readiness.json':100,'reserve.txt':300,'tasks/new.json':50,'helpers.js':999},host={'tasks/daemon-readiness.json':200,'reserve.txt':250};
 assert.deepEqual(cloudSeedFiles(Object.keys(home),{exists:f=>f in host,homeMtime:f=>home[f],hostMtime:f=>host[f]}).sort(),['reserve.txt','tasks/new.json']);
});
test('a small home with a cloud server sends eligible managers to the cloud even when they fit', () => {
 assert.equal(cloudPreferred('spend-hacknet-hashes.js',{homeMaxRam:128,cloudHosts:['cloud-run']}),true);
 assert.equal(cloudPreferred('/daemon.js',{homeMaxRam:128,cloudHosts:['cloud-run']}),true);
 assert.equal(cloudPreferred('spend-hacknet-hashes.js',{homeMaxRam:128,cloudHosts:[]}),false,'no cloud server yet');
 assert.equal(cloudPreferred('spend-hacknet-hashes.js',{homeMaxRam:1024,cloudHosts:['cloud-run']}),false,'big home');
 assert.equal(cloudPreferred('ascend.js',{homeMaxRam:128,cloudHosts:['cloud-run']}),false,'not eligible');
 const a=readFileSync(new URL('../autopilot.js',import.meta.url),'utf8');
 assert.match(a,/if\(!\(required>0\)\|\|preferCloud\|\|!reclaimHomeRam\(ns,needed\)\)/);
 const d=readFileSync(new URL('../daemon.js',import.meta.url),'utf8');
 for(const n of ['bootstrap-start.js','autopilot.js','remote-api-agent.js'])assert.match(d,new RegExp(`name: "${n.replace('.','\\.')}", shouldRun: \\(\\) => daemonHost === 'home' && reqRam`),n);
});
test('stop-cloud-run stops runners, cloud copies and a home copy of an eligible script', async () => {
 const {main}=await import('../Tasks/stop-cloud-run.js');
 const killed=[],ps={home:[{filename:'spend-hacknet-hashes.js',pid:4},{filename:'autopilot.js',pid:2},{filename:'cloud-run.js',pid:6,args:[JSON.stringify({script:'spend-hacknet-hashes.js',args:[]})]}],'cloud-run':[{filename:'spend-hacknet-hashes.js',pid:9},{filename:'daemon.js',pid:8}]};
 await main({args:['spend-hacknet-hashes.js'],ps:h=>ps[h]||[],scan:()=>['cloud-run'],kill:pid=>killed.push(pid),tprint(){}});
 assert.deepEqual(killed.sort((a,b)=>a-b),[4,6,9]);
 killed.length=0;await main({args:['autopilot.js'],ps:h=>ps[h]||[],scan:()=>['cloud-run'],kill:pid=>killed.push(pid),tprint(){}});
 assert.deepEqual(killed,[],'a home-only script is left alone');
});
test('a cloud daemon keeps room on its server for the managers that have not started yet', () => {
 const ram={'daemon.js':69,'sleeve.js':112,'gangs.js':68,'stockmaster.js':16};
 assert.equal(cloudManagerReserve({ram,running:new Set(),max:1024}),128+112+68+16);
 assert.equal(cloudManagerReserve({ram,running:new Set(['sleeve.js','gangs.js','stockmaster.js']),max:1024}),128,'all running: helper room only');
 assert.equal(cloudManagerReserve({ram:{...ram,'big.js':500},running:new Set(),max:1024}),Math.round(0.6*1024*100)/100,'capped');
 assert.equal(cloudManagerReserve({ram,running:new Set(),max:100}),128,'never below the helper room');
 const d=readFileSync(new URL('../daemon.js',import.meta.url),'utf8');
 assert.match(d,/cloudReserveCache=\{at:Date\.now\(\),value:cloudManagerReserve\(\{ram:cloudManagerRam,running,max:ns\.getServerMaxRam\(daemonHost\),notApplicable\}\)\};/);
});
test('the cloud reserve skips managers that cannot share the host or do not apply', () => {
 const ram={'daemon.js':69,'sleeve.js':112,'gangs.js':100,'stockmaster.js':16,'corporation-manager.js':859};
 assert.equal(cloudManagerReserve({ram,running:new Set(),max:1024}),128+112+100+16,'859 GB cannot share a 1 TB host');
 assert.equal(cloudManagerReserve({ram,running:new Set(),max:2048}),128+112+100+16+859,'it fits a 2 TB host');
 const autoOnly={'sleeve.js':112,'gangs.js':100,'stockmaster.js':16,'achievement-manager.js':50,'contract-validation.js':40};
 assert.equal(cloudManagerReserve({ram:autoOnly,running:new Set(),max:1024,notApplicable:new Set(['sleeve.js'])}),128+100+16+50+40,'a manager absent from the helper list still counts; one whose shouldRun is false does not');
 assert.equal(cloudManagerReserve({ram:autoOnly,running:new Set(),max:1024,notApplicable:s=>s==='gangs.js'}),128+112+16+50+40,'a predicate can exclude one');
});
test('a script over half an empty cloud server gets it to itself, but a shared server still refuses it', () => {
 assert.equal(chooseCloudHost([{name:'cloud-run',max:1024,used:0}],859),'cloud-run','corporation-manager gets the empty server alone');
 assert.equal(chooseCloudHost([{name:'cloud-run',max:1024,used:0}],512),'cloud-run');
 assert.equal(chooseCloudHost([{name:'cloud-run',max:2048,used:0}],859),'cloud-run');
 assert.equal(chooseCloudHost([{name:'cloud-run',max:1024,used:16}],859),null,'a server already in use does not take it');
 assert.equal(chooseCloudHost([{name:'cloud-run',max:1024,used:16}],513),null,'nor a script over half');
});
