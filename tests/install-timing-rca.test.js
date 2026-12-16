import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {progressionSpeed,augmentationResetDecision} from '../progression-speed-policy.js';
import {sampleRouteProgress} from '../node-route-policy.js';

const fields=['hacking','hacknet','gang','sleeves','work','crime','corporation','bladeburner'];
const minute=60000,hour=60*minute,day=24*hour;
const sources=extra=>({...Object.fromEntries(fields.map(key=>[key,0])),stock:0,...extra});
const close=(actual,expected,tolerance=.02)=>assert.ok(Number.isFinite(actual)&&Math.abs(actual-expected)<=Math.max(1,Math.abs(expected))*tolerance,`${actual} != ${expected}`);

const start=1_000_000,stockRate=7.4e6;
function stockStep(seconds,{realized,pid=7,augReset=1,nodeReset=1,corpus=53.5e9,worth=53.5e9,extra={}}={}){
 const at=start+seconds*1000;
 const snapshot={at,augReset,worth,ready:[],targets:[],reputation:{A:1000},resetEconomics:{known:true,replacementCost:0,gangLossPerSecond:0},
  income:{at,sources:sources({hacking:seconds*10}),stock:{at,pid,augReset,nodeReset,realizedProfit:realized,corpus}}};
 return {at,snapshot,extra};
}

test('lumpy realized stock closes retain the time-weighted rate instead of collapsing to the lower median',()=>{
 let previous;
 // Closes arrive every third 30s interval; the rolling window sees cumulative profit / elapsed time.
 for(const seconds of [0,30,60,90,120,150,180]){
  const closed=Math.floor(seconds/90)*90;
  const realized=closed*stockRate;
  const {snapshot}=stockStep(seconds,{realized});
  const speed=progressionSpeed({snapshot,previous,now:snapshot.at,augReset:1,nodeReset:1,homeRam:128});
  previous=speed.observation;
  if(seconds===180)close(previous.stockRate,stockRate,.02);
 }
 close(previous.cashRate,stockRate+10,.02);
});

test('a stock controller restart drops only the restart interval and keeps the following window',()=>{
 let previous;
 for(const seconds of [0,30,60]){
  const {snapshot}=stockStep(seconds,{realized:seconds*stockRate});
  previous=progressionSpeed({snapshot,previous,now:snapshot.at,augReset:1,nodeReset:1,homeRam:128}).observation;
 }
 const restart=stockStep(90,{realized:0,pid:8});
 let speed=progressionSpeed({snapshot:restart.snapshot,previous,now:restart.at,augReset:1,nodeReset:1,homeRam:128});
 previous=speed.observation;
 assert.ok(Math.abs(previous.cashObservation.samples.at(-1).rate-10)<1e-9,'restart interval contains only non-stock income');
 const next=stockStep(120,{realized:30*stockRate,pid:8});
 speed=progressionSpeed({snapshot:next.snapshot,previous,now:next.at,augReset:1,nodeReset:1,homeRam:128});
 previous=speed.observation;
 close(previous.cashObservation.samples.at(-1).rate,stockRate+10,.05);
 close(previous.stockRate,stockRate,.05);
});

test('a single implausible realized-profit spike is rejected before it can enter the stock window',()=>{
 let previous;
 for(const seconds of [0,30,60,90]){
  const {snapshot}=stockStep(seconds,{realized:seconds*stockRate});
  previous=progressionSpeed({snapshot,previous,now:snapshot.at,augReset:1,nodeReset:1,homeRam:128}).observation;
 }
 const spikeProfit=90*stockRate+10e9; // 10b jump: above 8x the window rate and above 10% of the 53.5b corpus
 const spike=stockStep(120,{realized:spikeProfit});
 let speed=progressionSpeed({snapshot:spike.snapshot,previous,now:spike.at,augReset:1,nodeReset:1,homeRam:128});
 previous=speed.observation;
 assert.ok(previous.stockRate<20e6,'spike rejected');
 const after=stockStep(150,{realized:spikeProfit+30*stockRate});
 speed=progressionSpeed({snapshot:after.snapshot,previous,now:after.at,augReset:1,nodeReset:1,homeRam:128});
 previous=speed.observation;
 assert.ok(previous.stockRate<20e6,'spike stays excluded');
 close(previous.stockRate,stockRate,.1);
});

const routeSample=(seconds,worth,exp,extra={})=>({at:start+seconds*1000,exp,worth,rep:100,trackedRep:100,
 hackMult:1,hackingMultiplier:1,xpMultiplier:1,skillModel:'bn-effective-v2',augReset:1,nodeReset:1,xpMode:'xp',...extra});

test('route progress prefers the stabilized income rate through noisy worth snapshots and late polls',()=>{
 let previous=null;
 for(let index=0;index<=6;index++){
  const seconds=index*60;
  const worth=50e9+seconds*stockRate+(index%2?1e9:-1e9);
  const sample=routeSample(seconds,worth,1000+seconds*100);
  const options={cashRate:stockRate,at:sample.at-1000,augReset:1,nodeReset:1};
  previous=sampleRouteProgress(previous,sample,options);
  assert.equal(previous.cashRate,stockRate);
  assert.equal(previous.cashRateBasis,'stabilized-income');
 }
 assert.ok(previous.worthSamples.length>=2,'worth history survives a late poll gap');
});

test('worth-slope fallback survives a single late poll and stays close to the trend',()=>{
 let previous=null;
 for(let index=0;index<=6;index++){
  const seconds=index*60;
  const sample=routeSample(seconds,50e9+seconds*stockRate,1000+seconds*100);
  previous=sampleRouteProgress(previous,sample);
 }
 assert.ok(Array.isArray(previous.worthSamples)&&previous.worthSamples.length>=6,'late polls do not reset the worth window');
 close(previous.cashRate,stockRate,.05);
});

const fourAugs=[{name:'A',stats:{hacking:1.2}},{name:'B',stats:{hacking:1.2}},{name:'C',stats:{hacking:1.2}},{name:'D',stats:{hacking:1.1}}];
const seven=[{name:'a',stats:{hacking:1.2}},{name:'b',stats:{hacking:1.2}},{name:'c',stats:{hacking:1.2}},{name:'d',stats:{hacking:1.1}},
 {name:'e',stats:{hacking:1.1}},{name:'f',stats:{hacking:1.08}},{name:'g',stats:{hacking:1.08}}];
const now=start+10*minute;

function speedAt(seconds,previous,snapshotPatch={},params={}){
 const at=start+seconds*1000;
 const snapshot={at,augReset:2,worth:53.51e9,ready:fourAugs,targets:[],reputation:{A:1000},
  resetEconomics:{known:true,replacementCost:0,gangLossPerSecond:0},hackingRequirement:{targetLevel:2500,multiplier:4.17,xpPerSecond:2e8},
  income:{at,sources:sources({hacking:seconds*10}),stock:{at,pid:7,augReset:2,nodeReset:1,realizedProfit:seconds*stockRate,corpus:53.51e9}},...snapshotPatch};
 return progressionSpeed({snapshot,previous,now:at,augReset:2,nodeReset:1,homeRam:1024,...params});
}

test('the observed BN8 Daedalus situation blocks an install while the money stage does not improve',()=>{
 const route={selected:'hacking',redPill:{stage:'prepare',entryEtaMs:133000,cashEtaMs:46.49e9/stockRate*1000}};
 let previous;
 for(const seconds of [0,30]){
  const speed=speedAt(seconds,previous,{worth:53.51e9,income:{at:start+seconds*1000,sources:sources({hacking:seconds*10}),
   stock:{at:start+seconds*1000,pid:7,augReset:2,nodeReset:1,realizedProfit:seconds*stockRate,corpus:53.51e9}}},{route});
  previous=speed.observation;
 }
 const second=speedAt(60,previous,{worth:53.51e9,income:{at:start+60000,sources:sources({hacking:600}),stock:{at:start+60000,pid:7,augReset:2,nodeReset:1,realizedProfit:60*stockRate,corpus:53.51e9}}},
  {route,stockLossMs:20*minute});
 close(second.observation.cashRate,stockRate+10,.05);
 assert.equal(second.installBlocked,true);
 assert.equal(second.hackingInstallOverride,false);
 assert.equal(second.resetPaysBack,false);
 assert.equal(second.earlyInstall,false);
 assert.equal(augmentationResetDecision({requested:true,speed:second,now:second.observation.at,augReset:2,nodeReset:1}).allowed,false);
 assert.equal(second.installGuard.bindingStage,'cash');
});

test('a far-ETA route where hacking is the bottleneck still allows the queued hacking multiplier install',()=>{
 let previous=speedAt(0,null,{worth:95e9,ready:[],hackingRequirement:{targetLevel:3000,multiplier:3.97,xpPerSecond:30000},
  income:{at:start,sources:sources(),stock:{at:start,pid:7,augReset:2,nodeReset:1,realizedProfit:0}}}).observation;
 previous=speedAt(30,previous,{worth:95e9,ready:[],hackingRequirement:{targetLevel:3000,multiplier:3.97,xpPerSecond:30000},
  income:{at:start+30000,sources:sources({hacking:3000}),stock:{at:start+30000,pid:7,augReset:2,nodeReset:1,realizedProfit:0}}}).observation;
 const speed=speedAt(60,previous,{worth:95e9,ready:seven,hackingRequirement:{targetLevel:3000,multiplier:3.97,xpPerSecond:30000},
  income:{at:start+60000,sources:sources({hacking:6000})}},{elapsed:5*hour,
  route:{selected:'hacking',redPill:{stage:'prepare',entryEtaMs:3*day,cashEtaMs:10*minute}},stockLossMs:minute});
 assert.equal(speed.installBlocked,false);
 assert.equal(speed.installGuard.bindingStage,'hacking');
 assert.equal(speed.hackingInstallOverride,true);
 assert.equal(speed.resetPaysBack,true);
 assert.equal(speed.earlyInstall,true);
 assert.equal(augmentationResetDecision({requested:true,speed,now:speed.observation.at,augReset:2,nodeReset:1}).allowed,true);
});

test('hacking override never applies when hacking is already met or is satisfied before the money stage',()=>{
 const met=speedAt(60,null,{hacking:2500,ready:seven,hackingRequirement:{targetLevel:2500,multiplier:3.97,xpPerSecond:30000}},
  {elapsed:5*hour,route:{selected:'hacking',redPill:{stage:'prepare',entryEtaMs:3*day,cashEtaMs:10*minute}}});
 assert.equal(met.installBlocked,false);
 assert.equal(met.hackingInstallOverride,false);
 const cashBinding=speedAt(60,null,{worth:95e9,ready:seven,hackingRequirement:{targetLevel:3000,multiplier:3.97,xpPerSecond:30000}},
  {elapsed:5*hour,route:{selected:'hacking',redPill:{stage:'prepare',entryEtaMs:133000,cashEtaMs:10*day}}});
 assert.equal(cashBinding.installBlocked,false);
 assert.equal(cashBinding.installGuard.bindingStage,'cash');
 assert.equal(cashBinding.hackingInstallOverride,false);
});

test('route guard recomputes post-install money with basket cost and lost stock positions',async()=>{
 const policy=await import('../progression-speed-policy.js');
 assert.equal(typeof policy.augmentationInstallRouteGuard,'function');
 const route={selected:'hacking',redPill:{stage:'prepare',entryEtaMs:2*minute,cashEtaMs:90*minute}};
 const snapshot={worth:100e9,ready:fourAugs,hackingRequirement:{targetLevel:2500,multiplier:4.17,xpPerSecond:1e8}};
 const base=policy.augmentationInstallRouteGuard({route,snapshot,cashRate:stockRate,hackingContext:{targetLevel:2500},
  hackingInstall:{beforeMs:5*day,afterMs:minute},stockLossMs:minute,recoveryMs:10*minute});
 assert.equal(base.blocked,false,'an install that shrinks entry time while keeping money funded pays back');
 const penalized=policy.augmentationInstallRouteGuard({route,snapshot,cashRate:1e6,hackingContext:{targetLevel:2500},
  hackingInstall:{beforeMs:5*day,afterMs:minute},stockLossMs:minute,recoveryMs:10*minute,installCost:40e9,stockPositionsValue:20e9});
 assert.equal(penalized.blocked,true);
 assert.ok(penalized.postRouteEtaMs>penalized.routeEtaMs);
});

test('stock install loss prices liquidation cost and open positions at the stabilized rate plus pre-4S history rebuild',async()=>{
 const policy=await import('../stock-policy.js');
 assert.equal(typeof policy.stockInstallLossMs,'function');
 const stock={at:now,pid:7,nodeReset:1,augReset:1,mode:'estimated forecasts',pre4s:true,holdings:1e9,
  positions:[{long:100,short:0}],liquidationLoss:{commission:1e5,spread:5e5,belowValue:1e6,total:1.6e6}};
 const observation={cashObservation:{stockRate:1e6}};
 const reset={lastAugReset:1,lastNodeReset:1};
 const loss=policy.stockInstallLossMs({stock,observation,reset,now});
 assert.equal(loss.lossValue,1.0016e9);
 assert.equal(loss.historyRebuildMs,21*6000);
 assert.equal(loss.stockLossMs,1.0016e9/1e6*1000+21*6000);
 const fourS=policy.stockInstallLossMs({stock:{...stock,mode:'4S forecasts',pre4s:false},observation,reset,now});
 assert.equal(fourS.historyRebuildMs,0);
 assert.equal(policy.stockInstallLossMs({stock:{...stock,at:now-6*minute},observation,reset,now}).stockLossMs,0);
});

test('autopilot wires stockLossMs, the stabilized route cash rate and the route guard into decisions',()=>{
 const source=readFileSync(new URL('../autopilot.js',import.meta.url),'utf8');
 assert.match(source,/stockInstallLossMs\(\{stock:stockStatus,observation:speedObservation,reset:resetInfo/);
 assert.match(source,/const stockLossMs=stockLoss\.stockLossMs/);
 assert.match(source,/progressionSpeed\(\{[^}]*stockLossMs,route:routePlan,[^}]*stockPositionsValue:stockLoss\.positionsValue/s);
 assert.match(source,/sampleRouteProgress\(routeObservation,s,stabilizedCash\)/);
 assert.match(source,/if \(speed\?\.installBlocked\)/);
 assert.match(source,/speed\.installGuard\?\.reason/);
 assert.match(readFileSync(new URL('../stockmaster.js',import.meta.url),'utf8'),/liquidationLoss:stockLiquidationLoss\(myStocks,\{commission\}\)/);
});
