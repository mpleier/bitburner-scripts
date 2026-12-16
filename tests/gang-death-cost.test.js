import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {simulateGangAttrition,planGangAttrition} from '../gang-attrition-policy.js';

const keys=['hack','str','def','dex','agi','cha'];
const members=()=>Array.from({length:12},(_,i)=>({name:'M'+i,def:1e6,...Object.fromEntries(keys.map(k=>[k+'_exp',1000])),upgrades:[],augmentations:[],earnedRespect:i*10,rebuildSeconds:300+i*10}));
const input=(patch={})=>({w:{active:true,powerPriority:true,power:22000,territory:.2,threshold:.75,rivals:[{name:'Rival',power:10000,territory:.8,rate:0,highRate:.0425,samples:4}]},
 cumulative:Array.from({length:180},(_,i)=>({at:(i+1)*20,power:22000+(i+1)*100})),members:members(),powerFraction:1,...patch});

test('attrition simulation exposes per-member expected deaths for the exposed cohort only',()=>{
 const list=members(),participants=list.slice(0,9).map(m=>m.name);
 const result=simulateGangAttrition({...input(),members:list,participants,attrition:true});
 assert.ok(result.deaths>0);
 assert.equal(result.memberDeaths&&Object.keys(result.memberDeaths).length,9);
 for(const name of participants)assert.ok(result.memberDeaths[name]>0);
 assert.ok(Math.abs(Object.values(result.memberDeaths).reduce((a,b)=>a+b,0)-result.deaths)<1e-12);
});

test('casualty cost converts total and earned respect loss at the current rate plus member rebuild time',()=>{
 const list=members(),respect=20000,respectRate=10;
 const result=planGangAttrition(input({members:list,respect,respectRate}));
 assert.equal(result.engage,true);
 assert.ok(result.fight.memberDeaths&&result.wait.memberDeaths,'per-member expected deaths required');
 let expected=0;
 for(const member of list){
  const extra=Math.max(0,result.fight.memberDeaths[member.name]-result.wait.memberDeaths[member.name]);
  expected+=extra*((0.05*respect+member.earnedRespect)/respectRate+member.rebuildSeconds);
 }
 assert.ok(Math.abs(result.casualtyCostSeconds-expected)<1e-12);
 assert.ok(Math.abs(result.casualtyCostSeconds-result.extraDeaths*21600)>1e-6);

 const faster=planGangAttrition(input({members:list,respect,respectRate:20}));
 assert.ok(faster.casualtyCostSeconds<result.casualtyCostSeconds);
 const pricier=members();pricier[0].earnedRespect=100000;pricier[0].rebuildSeconds=1000;
 const costly=planGangAttrition(input({members:pricier,respect,respectRate}));
 assert.ok(costly.casualtyCostSeconds>result.casualtyCostSeconds);
});

test('zero respect rate makes extra deaths unaffordable rather than free',()=>{
 const result=planGangAttrition(input({respect:20000,respectRate:0}));
 assert.equal(result.engage,false);
});

test('gang controller publishes respect, respect rate and rebuild allowance to attrition planning',async()=>{
 const source=await readFile(new URL('../gangs.js',import.meta.url),'utf8');
 assert.match(source,/planGangAttrition\(\{w:context,allowTrainingFirst:true,participants,calibration,monitorHealth,cumulative:forecast\.baselineTrajectory\?\.cumulative,members:Object\.values\(members\),powerFraction:before>0\?Math\.min\(1,after\/before\):0,bonusSeconds:growthHorizon\.bonusSeconds,respect:myGangInfo\.respect,respectRate:Math\.max\(0,myGangInfo\.respectGainRate\|\|0\)\*5,rebuildSeconds:/);
});