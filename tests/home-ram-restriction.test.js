import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {spendingPlan,claimSpending} from '../spending-policy.js';

const src=readFileSync(new URL('../autopilot.js',import.meta.url),'utf8').replaceAll('\r\n','\n');
const homeExpression=src.match(/signals\.activeCategories\.home=(.+?);/)[1];
const homeActive=Function('ns','resetInfo','achievementActionAllowed','return ('+homeExpression+')');

const planSignals=home=>({bottleneck:'reputation',essentialHomeRam:{target:512},bootstrapRam:256,
 fullHomeRam:{complete:true,target:2048},
 activeCategories:{graft:true,soa:true,sleeves:true,sleeveExpansion:false,gang:true,corporation:true,shares:true,home}});

test('restrictHomePCUpgrade marks home inactive so the plan gives it no allowance or essential signal',()=>{
 const allowed=()=>true;
 assert.equal(homeActive({},{bitNodeOptions:{}},allowed),true);
 assert.equal(homeActive({},{bitNodeOptions:{restrictHomePCUpgrade:true}},allowed),false);
 const plan=spendingPlan({money:94e9,reserve:1e9,homeRam:128,node:1,ownerPid:3,reset:1,epoch:1000,
  signals:planSignals(homeActive({},{bitNodeOptions:{restrictHomePCUpgrade:true}},allowed))});
 assert.equal(plan.allowances.home,0);
 assert.ok(!plan.reasons.some(r=>/home RAM|manager RAM|capacity target/i.test(r)),plan.reasons.join('; '));
});

function essentialHarness(restricted){
 const files={},writes=[],workers=[];
 const ns={pid:1,getServerMaxRam:()=>128,read:f=>files[f]||'',write:async(f,s)=>{files[f]=s;writes.push(f);},
  ps:()=>[],scan:()=>[],getScriptRam:()=>0,getServerUsedRam:()=>0,singularity:{getUpgradeHomeRamCost:()=>0}};
 const begin=src.indexOf('    async function ensureEssentialHomeRam('),end=src.indexOf('    /** Logic to steal 10b',begin);
 assert.ok(begin>0&&end>begin,'ensureEssentialHomeRam source must be extractable');
 const context={ns,unlockedSFs:{4:1},achievementActionAllowed:()=>true,isScriptPaused:()=>false,bitNodeMults:{HacknetNodeMoney:1},
  resetInfo:{currentNode:1,lastAugReset:1,bitNodeOptions:{restrictHomePCUpgrade:restricted}},
  options:{},spendingPlan,essentialHomeRamSource:'',claimSpending,
  getPlayerMoneySources:async()=>({sinceInstall:{casino:1e11}}),
  getNsDataThroughFile:async()=>{workers.push('worker');},
  startupChargeRamTarget:()=>null,bootstrapRamTarget:()=>256};
 vm.runInNewContext(src.slice(begin,end)+'\nglobalThis.ensureEssentialHomeRam=ensureEssentialHomeRam;',context);
 return {run:()=>context.ensureEssentialHomeRam(ns,{money:1e10}),writes,files};
}

test('restrictHomePCUpgrade stops ensureEssentialHomeRam from publishing home signals',async()=>{
 const restricted=essentialHarness(true);
 await restricted.run();
 assert.deepEqual(restricted.writes,[],'a restricted node must not publish an essential home plan');
 const open=essentialHarness(false);
 await open.run();
 assert.ok(open.writes.includes('tasks/spending-plan.json'),'the harness still publishes when home may grow');
});

function homeBlockedFixture(){
 const files={},now=Date.now();
 const plan=spendingPlan({money:1e9,reserve:0,homeRam:128,node:1,ownerPid:1,reset:20,epoch:now,
  signals:planSignals(false)});
 plan.expiresAt=now+10000;
 files['tasks/spending-plan.json']=JSON.stringify(plan);
 const ns={pid:9,read:f=>files[f]||'',write:(f,s)=>files[f]=s,getResetInfo:()=>({lastAugReset:20,lastNodeReset:10}),
  getPlayer:()=>({money:1e9}),ps:()=>[{pid:1,filename:'autopilot.js'}],scan:()=>[],isRunning:()=>true,
  getServerMaxRam:()=>128};
 return {ns,files,plan};
}

test('a home-blocked plan refuses an essential bootstrap claim',()=>{
 const f=homeBlockedFixture();
 assert.equal(f.plan.allowances.home,0);
 assert.ok(f.plan.signals.bootstrapRam>f.plan.homeRam);
 assert.equal(claimSpending(f.ns,'home',100),false);
 const open=homeBlockedFixture();
 open.plan.signals.activeCategories.home=true;
 open.plan.expiresAt=Date.now()+10000;
 open.files['tasks/spending-plan.json']=JSON.stringify(open.plan);
 assert.equal(claimSpending(open.ns,'home',100),true,'without the block the same plan still funds bootstrap RAM');
});
