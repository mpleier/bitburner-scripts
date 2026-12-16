import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {gangWantedTolerance,gangObjectiveValue,gangObjectiveWeight,gangTaskTotals,planGangWantedCrew,betterGangPlan,nextWantedDowngrade,largestWantedDowngrade,improveGangPlan} from '../gang-policy.js';
import {gangEarlyFundingAnchor} from '../gang-stat-policy.js';
const source=readFileSync(new URL('../gangs.js',import.meta.url),'utf8').replace(/\r/g,'');
const begin=source.indexOf('async function optimizeGangCrime('),end=source.indexOf('async function fixWantedGainRate(',begin);
function planner(table,initial,gangState,logs=[]){
 const assigned={A:initial};
 const ctx={growthHorizon:{bonusSeconds:0},lastOtherGangInfo:null,gangRivalsSnapshot:null,gangWarfareThreshold:()=>.7,territoryTickDetected:false,territoryTickWaitPadding:200,updateInterval:200,postTickRestoreMs:0,territoryTickTime:20000,gangWarfareContext:()=>({}),gangWarfareWorkFractions:()=>({}),memberRecoveryProtected:()=>false,gangMoneyAllowed:g=>g?.territory>.9,gangEarlyFundingAnchor,incomeFunding:{known:false},options:{manualTasks:{}},Date,Math,Object,Number,JSON,gangTaskTotals,planGangWantedCrew,betterGangPlan,nextWantedDowngrade,largestWantedDowngrade,improveGangPlan,gangWantedTolerance,
  myGangMembers:['A'],allTaskStats:Object.fromEntries(table.map(t=>[t.name,t])),allTaskNames:table.map(t=>t.name),assignedTasks:assigned,purchaseGoal:null,purchaseFocusQuote:null,purchaseFocusContext:null,growthFocus:'respect',wantedPenaltyThreshold:.01,lastWantedEmergencyLog:0,isHackGang:false,strWantedReduction:'Recovery',memberProtectedTask:()=>null,memberNeedsTraining:()=>false,getGangInfoDict:async()=>({A:{name:'A',task:assigned.A}}),updateGrowthFocus:async()=> 'respect',refreshForecastWantedLimits(){},refreshTrainingPlans(){},computeRepGains:(_,name)=>table.find(t=>t.name===name).respect,calculateMoneyGains:()=>0,computeWantedGains:(_,name)=>table.find(t=>t.name===name).wanted,shuffleArray:x=>x,updateMemberActivities:async()=>{},waitForGameUpdate:async()=>({moneyGainRate:0,respectGainRate:0,wantedLevelGainRate:0,updateObserved:false}),formatMoney:String,formatNumberShort:String,gangObjectiveValue,gangObjectiveWeight,log(...args){logs.push(args)},fixWantedGainRate:async()=>{throw Error('Unexpected wanted repair');}};
 vm.runInNewContext(source.slice(begin,end)+';globalThis.run=optimizeGangCrime;',ctx);
 return {assigned,run:async()=>{await ctx.run({fileExists:()=>false},{territory:1,...gangState});return assigned.A;}};
}
test('planned respect rate raises wanted tolerance across planner iterations',async()=>{
 const table=[{name:'Crime',respect:1000,money:0,wanted:1.5},{name:'Mid',respect:500,money:0,wanted:.05},{name:'Recovery',respect:0,money:0,wanted:-1}];
 const gang={respect:10000,wantedLevel:5,respectGainRate:0,wantedLevelGainRate:0};
 assert.equal(gangWantedTolerance(gang,.01,1000)>gangWantedTolerance(gang,.01),true);
 const p=planner(table,'Mid',gang);
 assert.equal(await p.run(),'Crime');
});
test('wanted tolerance has no absolute one-per-cycle floor at low wanted',async()=>{
 const table=[{name:'Crime',respect:10,money:0,wanted:.5},{name:'Recovery',respect:.05,money:0,wanted:0}];
 const p=planner(table,'Crime',{respect:10000,wantedLevel:1,respectGainRate:0,wantedLevelGainRate:0});
 assert.equal(await p.run(),'Recovery');
});
test('planner converges to a stable fixed point instead of oscillating',async()=>{
 const table=[{name:'Mid',respect:100,money:0,wanted:.05},{name:'Recovery',respect:0,money:0,wanted:-1}];
 const gang={respect:10000,wantedLevel:5,respectGainRate:100,wantedLevelGainRate:0};
 const p=planner(table,'Mid',gang);
 const first=await p.run(),second=await p.run();
 assert.equal(first,'Mid');assert.equal(second,first);
});
