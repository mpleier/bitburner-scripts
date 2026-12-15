import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {sleeveStartupPlan} from '../sleeve-policy.js';

const keys=['hacking','strength','defense','dexterity','agility','charisma'];
const sleeve=(extra={})=>({shock:0,sync:100,city:'Sector-12',hp:{current:10},skills:Object.fromEntries(keys.map(k=>[k,1])),exp:Object.fromEntries(keys.map(k=>[k,0])),mults:{},...extra});

test('default conditioning recovers shock only when it pays off over the horizon',()=>{
 const plan=shock=>sleeveStartupPlan({sleeves:[sleeve({shock})],crimes:{},money:1e9,casinoPending:false,gangAvailable:false,enabled:true});
 assert.equal(plan(79).assignments[0],'recovery');
 assert.equal(plan(34).assignments[0],'recovery');
 assert.equal(plan(10).assignments[0],undefined);
 assert.equal(plan(10).stage,'normal');
 assert.equal(plan(79).assignments[0],'recovery');
 const short=sleeveStartupPlan({sleeves:[sleeve({shock:79})],crimes:{},money:1e9,casinoPending:false,gangAvailable:false,enabled:true,shockRecoveryHorizonSeconds:3600});
 assert.equal(short.assignments[0],undefined);
 const karma=sleeveStartupPlan({sleeves:[sleeve({shock:79})],crimes:{},money:1e9,casinoPending:false,gangAvailable:false,enabled:true,karmaPending:true});
 assert.equal(karma.assignments[0],undefined);
});

function pickHarness(options={}){
 const source=readFileSync(new URL('../sleeve.js',import.meta.url),'utf8');
 const start=source.indexOf('async function pickSleeveTask('),end=source.indexOf('/** Helper to prepare the shock recovery task',start);
 const context={startupPlan:{assignments:{}},lastSleeveHp:[10],lastSleeveShock:[0],worldDaemonPriority:false,playerInGang:true,ownedSourceFiles:{4:1},
  reputationAssignments:{},shockChance:[],lastRerollTime:[],rerollTime:61000,bladeburnerSupportSleeves:new Set(),
  playerInBladeburner:false,adaptiveBladeburnerTasks:{},bladeburnerCityChaos:0,bladeburnerContractChances:{},bladeburnerContractCounts:{},
  bladeburnerCooldown:[],bladeburnerDevelopmentPlan:null,combatLevelMultipliers:{},crimeExpMultiplier:1,combatGymProgress:{},
  combatGymCommitments:{},combatGymQuotes:[],blackOpMetadata:{},trainStats:['strength','defense','dexterity','agility'],
  trainSmarts:['hacking','charisma'],works:['security','field','hacking'],workByFaction:{},followPlayerSleeve:-1,playerWorkInfo:{},
  options:{'min-shock-recovery':0,'shock-recovery':0,'shock-recovery-horizon-hours':24,'disable-gang-homicide-priority':true,
   'train-to-strength':105,'train-to-defense':105,'train-to-dexterity':70,'train-to-agility':70,'study-to-hacking':25,'study-to-charisma':25,...options},
  sleeveShockRecoveryWorthwhile:({shock,intelligence=0,horizonSeconds=24*3600}={})=>{
   if(!Number.isFinite(shock)||shock<=0||shock>100||!Number.isFinite(horizonSeconds)||horizonSeconds<=0)return false;
   const bonus=1+.75*Math.pow(Math.max(0,Number(intelligence)||0),.8)/600,passive=.0005*bonus,extra=.001*bonus;
   return extra/100*Math.min(horizonSeconds,shock/passive)>1-shock/100;
  },bestSleeveCrime:()=> 'Mug',cachedCrimeStats:{},crimeNodeMultiplier:1,
  shockRecoveryTask:(s,i,r)=>['recovery',r],crimeTask:async(_ns,crime,i,_s,reason)=>['crime',crime,reason],
  calculateCrimeChance:async()=>.5,log:()=>{},formatDuration:String,
  minBbProbability:.99,minBbContracts:2,waitForContractCooldown:60000,sleeveBbContractNames:['Tracking','Bounty Hunter','Retirement'],
  getNsDataThroughFile:async()=>null,
  ns:{pid:1,heart:{break:()=>0},getPlayer:()=>({money:1e9}),read:()=>'',enums:{UniversityClassType:{algorithms:'Algorithms',leadership:'Leadership'},CityName:{Sector12:'Sector-12'},LocationName:{Sector12PowerhouseGym:'Gym'}}},
  ...{}};
 vm.runInNewContext(source.slice(start,end)+';globalThis.pick=pickSleeveTask;',context);
 return context;
}

test('default pickSleeveTask uses the horizon instead of recovering every shock',async()=>{
 const h=pickHarness();
 const worth=await h.pick(h.ns,{}, {},0,sleeve({shock:34}),false);
 assert.equal(worth[0],'recovery');
 const small=await h.pick(h.ns,{}, {},0,sleeve({shock:10}),false);
 assert.deepEqual(small.slice(0,2),['crime','Mug']);
 const disabled=pickHarness({'shock-recovery-horizon-hours':0});
 assert.deepEqual((await disabled.pick(disabled.ns,{}, {},0,sleeve({shock:79}),false)).slice(0,2),['crime','Mug']);
});

test('explicit --min-shock-recovery keeps strict recovery behavior and karma crime ignores shock',async()=>{
 const h=pickHarness({'min-shock-recovery':5});
 assert.equal((await h.pick(h.ns,{}, {},0,sleeve({shock:10}),false))[0],'recovery');
 const karma=pickHarness({'disable-gang-homicide-priority':false});
 karma.playerInGang=false;karma.ownedSourceFiles={2:1,4:1};
 assert.deepEqual((await karma.pick(karma.ns,{}, {},0,sleeve({shock:79}),false)).slice(0,2),['crime','Mug']);
});
