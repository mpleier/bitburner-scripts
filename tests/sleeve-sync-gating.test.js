import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {sleeveRepAssignments,sleeveBladeburnerSupport,sleeveBladeburnerTasks,sleeveStartupPlan} from '../sleeve-policy.js';

const keys=['hacking','strength','defense','dexterity','agility','charisma'];
const sleeve=(extra={})=>({shock:0,sync:10,city:'Sector-12',hp:{current:10},skills:Object.fromEntries(keys.map(k=>[k,1])),exp:Object.fromEntries(keys.map(k=>[k,0])),mults:{},...extra});

test('reputation and Bladeburner assignments allow sleeves below full synchronization',()=>{
 const targets=[{type:'FACTION',name:'CyberSec',workTypes:['hacking']},{type:'COMPANY',name:'ECorp'}];
 const assigned=sleeveRepAssignments([sleeve({sync:10})],targets,{},-1,false,[],null,false);
 assert.equal(assigned[0]?.name,'CyberSec');
 const ready=[sleeve({sync:10}),sleeve({shock:1})];
 assert.deepEqual(sleeveBladeburnerSupport(ready,[],{state:'needs-recruitment',required:1,available:0}),[0]);
 const plan={chaos:0,threshold:.99,rankReady:true,chance:[.5,.6],counts:{Assassination:100}};
 assert.deepEqual(sleeveBladeburnerTasks(ready,[],plan),{0:'combat-xp'});
});

test('startup conditioning leaves low-sync sleeves free to take better objective work',()=>{
 const result=sleeveStartupPlan({sleeves:[sleeve({shock:0,sync:10})],crimes:{},money:1e9,casinoPending:false,gangAvailable:false,enabled:true});
 assert.equal(result.assignments[0],undefined);
 assert.equal(result.stage,'normal');
});

function pickHarness(overrides={}){
 const source=readFileSync(new URL('../sleeve.js',import.meta.url),'utf8');
 const start=source.indexOf('async function pickSleeveTask('),end=source.indexOf('/** Helper to prepare the shock recovery task',start);
 const options={'min-shock-recovery':0,'shock-recovery':0,'shock-recovery-horizon-hours':0,'disable-gang-homicide-priority':true,
  'train-to-strength':105,'train-to-defense':105,'train-to-dexterity':70,'train-to-agility':70,'study-to-hacking':25,'study-to-charisma':25,...(overrides.options||{})};
 const {options:_options,...rest}=overrides;
 const context={startupPlan:{assignments:{}},lastSleeveHp:[10],lastSleeveShock:[0],worldDaemonPriority:false,playerInGang:false,ownedSourceFiles:{4:1},
  reputationAssignments:{},options,shockChance:[],lastRerollTime:[],rerollTime:61000,bladeburnerSupportSleeves:new Set(),
  playerInBladeburner:false,adaptiveBladeburnerTasks:{},
  bladeburnerCityChaos:0,bladeburnerContractChances:{},bladeburnerContractCounts:{},bladeburnerCooldown:[],bladeburnerDevelopmentPlan:null,
  combatLevelMultipliers:{},crimeExpMultiplier:1,combatGymProgress:{},combatGymCommitments:{},combatGymQuotes:[],blackOpMetadata:{},
  trainStats:['strength','defense','dexterity','agility'],trainSmarts:['hacking','charisma'],works:['security','field','hacking'],workByFaction:{},
  followPlayerSleeve:-1,playerWorkInfo:{},
  sleeveShockRecoveryWorthwhile:()=>false,bestSleeveCrime:()=> 'Mug',cachedCrimeStats:{},crimeNodeMultiplier:1,
  sleeveReputationTask:(rep,i)=>['rep '+rep.name],shockRecoveryTask:(s,i,r)=>['recovery',r],
  crimeTask:async(_ns,crime,i,_s,reason)=>['crime',crime,reason],calculateCrimeChance:async()=>.5,
  log:()=>{},formatDuration:String,achievementActionAllowed:()=>true,sleeveControlAllowed:()=>true,claimSpending:()=>true,
  augmentationCashReserve:()=>0,costByCombatLoop:()=>0,trainingReserve:0,
  minBbProbability:.99,minBbContracts:2,waitForContractCooldown:60000,sleeveBbContractNames:['Tracking','Bounty Hunter','Retirement'],
  getNsDataThroughFile:async()=>null,
  ns:{pid:1,heart:{break:()=>0},getPlayer:()=>({money:1e9}),read:()=>'',enums:{UniversityClassType:{algorithms:'Algorithms',leadership:'Leadership'},CityName:{Sector12:'Sector-12'},LocationName:{Sector12PowerhouseGym:'Gym'}},
   sleeve:{getTask:()=>({type:'CRIME'})}},
  ...rest};
 vm.runInNewContext(source.slice(start,end)+';globalThis.pick=pickSleeveTask;',context);
 return context;
}

test('low-sync sleeves work on faction, company, money and Bladeburner tasks instead of synchronizing',async()=>{
 const rep=pickHarness({reputationAssignments:{0:{type:'FACTION',name:'CyberSec',workType:'hacking'}}});
 assert.equal((await rep.pick(rep.ns,{}, {},0,sleeve({sync:10}),false))[0],"work for faction 'CyberSec' (hacking)");
 rep.reputationAssignments={0:{type:'COMPANY',name:'ECorp'}};
 assert.equal((await rep.pick(rep.ns,{}, {},0,sleeve({sync:10}),false))[0],"work for company 'ECorp'");

 const money=pickHarness();
 assert.deepEqual((await money.pick(money.ns,{}, {},0,sleeve({sync:10}),false)).slice(0,2),['crime','Mug']);

 const bb=pickHarness({playerInBladeburner:true});
 const task=await bb.pick(bb.ns,{}, {},0,sleeve({sync:10}),false);
 assert.match(task[0],/^Bladeburner Infiltrate Synthoids/);
});

test('low-sync sleeves still synchronize for karma crime and shared-exp training',async()=>{
 const karma=pickHarness({ownedSourceFiles:{2:1,4:1},options:{'disable-gang-homicide-priority':false}});
 assert.equal((await karma.pick(karma.ns,{}, {},0,sleeve({sync:10}),false))[0],'synchronize');

 const train=pickHarness({options:{'disable-gang-homicide-priority':true}});
 assert.equal((await train.pick(train.ns,{}, {},0,sleeve({sync:10}),true))[0],'synchronize');
});
