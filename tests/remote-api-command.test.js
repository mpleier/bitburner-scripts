import test from 'node:test';
import assert from 'node:assert/strict';
import { validateCommand, renderCommandJob } from '../remote-api-command.js';
const command = (method,args=[]) => ({id:'test-id',method,args,expiresAt:Date.now()+60000});
test('remote controls reject expired, arbitrary, and destructive API requests', () => {
 for (const method of ['killall','deleteServer','corporation.expandIndustry','singularity.destroyW0r1dD43m0n','constructor']) assert.throws(()=>validateCommand(command(method)));
 assert.throws(()=>validateCommand({...command('status'),expiresAt:0}));
 assert.throws(()=>validateCommand(command('start',['other.js'])));
 assert.throws(()=>validateCommand(command('start',['autopilot.js','--custom'])));
});
test('remote controls permit state queries and named project start/stop', () => {
 for (const method of ['status','getPlayer','corporation.getCorporation']) assert.equal(validateCommand(command(method)).method,method);
 for (const method of ['start','stop']) assert.equal(validateCommand(command(method,['casino.js'])).method,method);
});
async function job(request) { return await import('data:text/javascript;base64,'+Buffer.from(renderCommandJob(request)).toString('base64')); }
test('remote jobs report unavailable API errors without throwing', async () => {
 const writes=[]; const request=command('corporation.getCorporation');
 const worker=await job(request);
 await worker.main({pid:1,args:[JSON.stringify(request.args),'result.json',request.id],write:async(file,text)=>writes.push(JSON.parse(text)),corporation:{getCorporation:()=>{throw new Error('Source File unavailable');}}});
 assert.equal(writes[0].state,'running'); assert.equal(writes.at(-1).state,'failed'); assert.match(writes.at(-1).error,/Source File/);
});
test('starting an existing managed script does not duplicate it', async () => {
 const request=command('start',['casino.js']); const writes=[]; const worker=await job(request);
 await worker.main({pid:1,args:[JSON.stringify(request.args),'result.json',request.id],write:async(file,text)=>writes.push(JSON.parse(text)),read:()=>'',rm:()=>true,ps:()=>[{filename:'casino.js',pid:9}],run:()=>{throw new Error('Must not launch twice');}});
 assert.deepEqual(writes.at(-1).result,{pid:9,alreadyRunning:true});
});

test('failed remote launches report failure and retain an existing pause', async () => {
 const request=command('start',['corporation-manager.js']);const writes=[],files=new Map([['remote-control/paused/corporation-manager.js.txt','true']]);
 const worker=await job(request);
 await worker.main({pid:1,args:[JSON.stringify(request.args),'result.json',request.id],read:file=>files.get(file)||'',rm:file=>files.delete(file),write:async(file,text)=>{files.set(file,text);if(file==='result.json')writes.push(JSON.parse(text));},ps:()=>[],getScriptRam:()=>5,getServerMaxRam:()=>100,getServerUsedRam:()=>0,run:()=>0,isRunning:()=>false});
 assert.equal(writes.at(-1).state,'failed');assert.match(writes.at(-1).error,/Failed to start/);
 assert.equal(files.get('remote-control/paused/corporation-manager.js.txt'),'true');
});
test('remote stop persists a pause before killing matching scripts', async () => {
 const request=command('stop',['corporation-manager.js']),files=new Map(),writes=[];const worker=await job(request);
 await worker.main({pid:1,args:[JSON.stringify(request.args),'result.json',request.id],write:async(file,text)=>{files.set(file,text);if(file==='result.json')writes.push(JSON.parse(text));},ps:()=>[{filename:'corporation-manager.js',pid:9}],kill:pid=>{assert.equal(files.get('remote-control/paused/corporation-manager.js.txt'),'true');assert.equal(pid,9);return true;}});
 assert.equal(writes.at(-1).state,'completed');assert.equal(writes.at(-1).result.paused,true);
});
test('remote start clears pause and verifies a live target', async () => {
 const request=command('start',['corporation-manager.js']);const files=new Map([['remote-control/paused/corporation-manager.js.txt','true']]),writes=[];const worker=await job(request);
 await worker.main({pid:1,args:[JSON.stringify(request.args),'result.json',request.id],read:file=>files.get(file)||'',rm:file=>files.delete(file),write:async(file,text)=>{if(file==='result.json')writes.push(JSON.parse(text));},ps:()=>[],getScriptRam:()=>5,getServerMaxRam:()=>100,getServerUsedRam:()=>0,run:()=>9,isRunning:pid=>pid===9});
 assert.equal(writes.at(-1).state,'completed');assert.deepEqual(writes.at(-1).result,{pid:9});assert.equal(files.has('remote-control/paused/corporation-manager.js.txt'),false);
});
test('legacy purchased-server query uses the current cloud API', async () => {
 const request=command('getPurchasedServers');const writes=[],worker=await job(request);
 await worker.main({pid:1,args:['[]','result.json',request.id],write:async(file,text)=>writes.push(JSON.parse(text)),cloud:{getServerNames:()=>['custom-server']}});
 assert.equal(writes.at(-1).state,'completed');assert.deepEqual(writes.at(-1).result,['custom-server']);
});

test('IPvGO timing survives bounded status replies without expanding game histories',async()=>{
 const request=command('automation.status'),writes=[],worker=await job(request);
 const go={at:123,pid:9,state:'playing',timing:{ordinaryMoves:10,thinkingMs:20,nativeWaitMs:1000,validationMs:1},performance:{a:{games:20,totalReward:400,totalMs:10000,history:Array.from({length:1000},()=>({ms:500,win:1,reward:20}))}}};
 await worker.main({pid:1,args:['[]','result.json',request.id],read:p=>p==='tasks/go-status.json'?JSON.stringify(go):'',write:async(f,t)=>writes.push(JSON.parse(t)),getResetInfo:()=>({}),ps:()=>[],ls:()=>[],singularity:{}});
 const result=writes.at(-1);assert.equal(result.state,'completed');
 assert.equal(result.result.go.timing.nativeWaitMs,1000);assert.equal(result.result.go.performance.a.totalReward,400);
 assert.equal(result.result.go.performance.a.history,undefined);
});


test('division replies preserve supported fields without reading the deprecated type getter',async()=>{
 const request=command('corporation.getDivision',['Agri']),writes=[],args=[];
 const division={name:'Agri',industry:'Agriculture',awareness:1,popularity:2,productionMult:3,researchPoints:4,lastCycleRevenue:5,lastCycleExpenses:6,thisCycleRevenue:7,thisCycleExpenses:8,numAdVerts:9,cities:['Sector-12'],products:[],makesProducts:false,maxProducts:0};
 Object.defineProperty(division,'type',{enumerable:true,get(){throw Error('Deprecated division.type was read');}});
 const worker=await job(request);
 await worker.main({pid:1,args:[JSON.stringify(request.args),'result.json',request.id],write:async(_f,text)=>writes.push(JSON.parse(text)),corporation:{getDivision:(...input)=>{args.push(input);return division;}}});
 const response=writes.at(-1);assert.equal(response.state,'completed');assert.deepEqual(args,[['Agri']]);
 assert.equal(response.result.industry,'Agriculture');assert.equal(Object.hasOwn(response.result,'type'),false);
 assert.deepEqual(Object.keys(response.result).sort(),Object.keys(division).filter(n=>n!=='type').sort());
 for(const name of Object.keys(response.result))assert.deepEqual(response.result[name],division[name]);
});

test('division query failures remain graceful and other query type fields are preserved',async()=>{
 const request=command('corporation.getDivision',['Missing']),writes=[],worker=await job(request);
 await worker.main({pid:1,args:[JSON.stringify(request.args),'result.json',request.id],write:async(_f,text)=>writes.push(JSON.parse(text)),corporation:{getDivision:()=>{throw Error('Source File unavailable');}}});
 assert.equal(writes.at(-1).state,'failed');assert.match(writes.at(-1).error,/Source File/);
 const playerRequest=command('getPlayer'),player=await job(playerRequest),playerWrites=[];
 await player.main({pid:1,args:['[]','result.json',playerRequest.id],write:async(_f,text)=>playerWrites.push(JSON.parse(text)),getPlayer:()=>({type:'legitimate-data'})});
 assert.equal(playerWrites.at(-1).result.type,'legitimate-data');
});
test('remote stop scopes its pause to the current run so it cannot outlive the BitNode', async () => {
 const request=command('stop',['bladeburner.js']),files=new Map();const worker=await job(request);
 await worker.main({pid:1,args:[JSON.stringify(request.args),'result.json',request.id],write:async(file,text)=>{files.set(file,text);},getResetInfo:()=>({lastNodeReset:11,lastAugReset:22}),ps:()=>[],kill:()=>true});
 assert.equal(files.get('remote-control/paused/bladeburner.js.txt'),'true');
 const scope=JSON.parse(files.get('remote-control/paused/bladeburner.js.scope.json'));
 assert.equal(scope.nodeReset,11);assert.equal(scope.augReset,22);
});
test('remote start removes the pause scope too', async () => {
 const request=command('start',['bladeburner.js']);const files=new Map([['remote-control/paused/bladeburner.js.txt','true'],['remote-control/paused/bladeburner.js.scope.json','{}']]),writes=[];const worker=await job(request);
 await worker.main({pid:1,args:[JSON.stringify(request.args),'result.json',request.id],read:file=>files.get(file)||'',rm:file=>files.delete(file),write:async(file,text)=>{if(file==='result.json')writes.push(JSON.parse(text));},ps:()=>[],getScriptRam:()=>5,getServerMaxRam:()=>100,getServerUsedRam:()=>0,run:()=>9,isRunning:pid=>pid===9});
 assert.equal(files.has('remote-control/paused/bladeburner.js.scope.json'),false);
});
