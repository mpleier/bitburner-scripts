import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {simulateGangAttrition} from '../gang-attrition-policy.js';
import {assessGangTraineePulse} from '../gang-power-policy.js';
import {gangWarfarePowerPerTick,gangWarfareMemberEligible,gangWarfareWorkFractions,forecastGangCrewTraining,projectGangMember,gangWarfareDuty} from '../gang-policy.js';

const close=(a,b)=>assert.ok(Math.abs(a-b)<=1e-9*Math.max(1,Math.abs(b)),`${a} != ${b}`);
const keys=['hack','str','def','dex','agi','cha'];

test('NPC-vs-NPC clashes apply the native loser power penalty per rival',()=>{
 const members=Array.from({length:12},(_,i)=>({name:'M'+i,def:1e6}));
 const a={name:'Slum Snakes',power:10000,territory:.4,highRate:0},b={name:'Tetrads',power:12000,territory:.4,highRate:0};
 const r=simulateGangAttrition({w:{active:true,powerPriority:true,power:100,territory:.2,threshold:.75,rivals:[a,b]},cumulative:[{at:20,power:100}],members,attrition:false});
 const gain=(power,territory,mult)=>0.5*Math.min(.85,power*.005)+0.5*.75*.75*territory*mult;
 const pa=a.power+gain(a.power,a.territory,1),pb=b.power+gain(b.power,b.territory,2),prob=pa/(pa+pb);
 close(r.rivals[0].power,pa*Math.pow(1/1.01,1-prob));
 close(r.rivals[1].power,pb*Math.pow(1/1.01,prob));
});

test('clash death risk uses the native win-weighted formula per rival',()=>{
 const member=projectGangMember({name:'M',task:'Train Combat',...Object.fromEntries(keys.flatMap(k=>[[k+'_exp',k==='hack'?1000:1e8],[k+'_mult',10],[k+'_asc_mult',1000]])),upgrades:[],augmentations:[]},null,0);
 const task={name:'Train Combat',difficulty:100,strWeight:25,defWeight:25,dexWeight:25,agiWeight:25,hackWeight:0,chaWeight:0};
 const warfare={active:true,power:10000,territory:.3,threshold:.75,clashChance:1,powerPriority:true,powerFocus:true,rivals:[{name:'A',power:100,territory:.3},{name:'B',power:500,territory:.4}],duty:{normalFraction:.1,bonusFraction:.25}};
 const r=assessGangTraineePulse(member,task,warfare,3600,0,projectGangMember);
 const death=(p,def)=>.35*(p*.005+(1-p)*.01)/Math.pow(def,.6);
 const updates=Math.ceil(3750/20);
 const expected=updates*(2/warfare.rivals.length)*warfare.rivals.reduce((sum,x)=>sum+death(warfare.power/(warfare.power+x.power),member.def),0);
 assert.equal(r.allowed,true);
 close(r.expectedDeaths,expected);
 assert.ok(r.expectedDeaths<updates*2*.35*.01/Math.pow(member.def,.6));
});

test('rival growth uses the game expected value with the real faction multiplier',()=>{
 const members=[{name:'M',def:1e6}];
 const powerFor=name=>simulateGangAttrition({w:{active:true,powerPriority:true,power:100,territory:.2,threshold:.75,rivals:[{name,power:10000,territory:.8,highRate:0}]},cumulative:[{at:20,power:100},{at:40,power:100},{at:60,power:100}],members}).rivals[0].power;
 const expected=mult=>{let power=10000;for(let i=0;i<3;i++)power+=0.5*Math.min(.85,power*.005)+0.5*.75*.75*.8*mult;return power;};
 close(powerFor('Slum Snakes'),expected(1));
 close(powerFor('Tetrads'),expected(2));
 assert.ok(powerFor('Tetrads')>powerFor('Slum Snakes'));
});

test('power projection and warfare assignments count all warriors while defense still gates death exposure',async()=>{
 const stats=(name,value)=>({name,...Object.fromEntries(keys.map(k=>[k,value]))});
 const crew={A:stats('A',50),B:stats('B',1000)};
 close(gangWarfarePowerPerTick(crew,.5,1),.015*.5*((6*50+6*1000)/95));
 const fractions=gangWarfareWorkFractions(crew,{active:true,clashChance:1,duty:{normalFraction:.1,bonusFraction:.25}});
 assert.deepEqual(fractions.A,{normal:.9,bonus:.75});assert.deepEqual(fractions.B,{normal:.9,bonus:.75});
 assert.equal(gangWarfareMemberEligible({def:50},1000,1),false);assert.equal(gangWarfareMemberEligible({def:200},1000,1),true);
 const members=Object.fromEntries(['A','B'].map(name=>{const m={name,task:'Work'};for(const k of keys)Object.assign(m,{[k+'_exp']:k==='def'&&name==='A'?0:1e6,[k+'_mult']:1,[k+'_asc_mult']:1});return [name,projectGangMember(m,null,0)];}));
 const training={name:'Train Combat',difficulty:100,strWeight:100,baseWanted:0},work={name:'Work',difficulty:0,strWeight:100,baseWanted:0},war={name:'Territory Warfare',difficulty:5,strWeight:20,defWeight:20,dexWeight:20,agiWeight:20,hackWeight:15,chaWeight:5,baseWanted:0};
 const forecast=forecastGangCrewTraining({members,gang:{respect:1000,wantedLevel:1,respectGainRate:0},training,tasks:{Work:work,'Train Combat':training,'Territory Warfare':war},warfare:{active:true,power:1e6,rivalPower:1,threshold:.75,territory:.5,clashChance:1,duty:gangWarfareDuty({detected:true,paddingMs:200,intervalMs:200,restoreMs:0})},horizonSeconds:100,maxSimulations:0,evaluate:(m,g,t)=>({task:t,value:t==='Work'?100:0,money:t==='Work'?100:0,respect:t==='Work'?10:0,wanted:0})});
 close(forecast.diagnostics.baselineWarfareMemberGameSeconds,20);
 const source=readFileSync(new URL('../gangs.js',import.meta.url),'utf8').replace(/\r/g,''),start=source.indexOf('async function updateMemberActivities('),end=source.indexOf('\n/** @param {NS} ns',start);
 let orders=[];const getNsDataThroughFile=async(ns,code,path,args)=>{orders=JSON.parse(args[0]);return {deferred:false,failed:[],assigned:orders.length};};
 const build=Function('gangWarfareMemberEligible','getNsDataThroughFile',`let pendingPowerPulse=null;const assignedTasks={Low:'Work',High:'Work'},memberNeedsTraining=()=>false,memberProtectedTask=()=>null,applyGangWorkOrders=()=>{},gangMutationAllowed=()=>true,log=()=>{};${source.slice(start,end)};return updateMemberActivities;`);
 await build(gangWarfareMemberEligible,getNsDataThroughFile)({}, {Low:{name:'Low',def:50,task:'Work'},High:{name:'High',def:200,task:'Work'}},'Territory Warfare',{territoryWarfareEngaged:true,territoryClashChance:1});
 assert.deepEqual(orders.map(o=>o.name),['Low','High']);
});

test('gang skill projections use the native 534.6 experience offset',()=>{
 const member={name:'M'};for(const k of keys)Object.assign(member,{[k+'_exp']:k==='hack'?1000:0,[k+'_mult']:k==='hack'?10:1,[k+'_asc_mult']:k==='hack'?1000:1});
 assert.equal(projectGangMember(member,null,0).hack,Math.max(1,Math.floor(10*1000*(32*Math.log(1000+534.6)-200))));
 const low={hack:1,str:1,def:1,dex:1,agi:1,cha:1,hack_exp:1000,hack_mult:10,hack_asc_mult:1000,str_exp:0,str_mult:1,str_asc_mult:1,def_exp:0,def_mult:1,def_asc_mult:1,dex_exp:0,dex_mult:1,dex_asc_mult:1,agi_exp:0,agi_mult:1,agi_asc_mult:1,cha_exp:0,cha_mult:1,cha_asc_mult:1};
 const add=100,project=(m,task)=>task?{...m,hack_exp:m.hack_exp+add}:m;
 const r=assessGangTraineePulse(low,{name:'Train Combat'},{active:true,clashChance:0,duty:{normalFraction:.1,bonusFraction:.25}},3600,0,project);
 const perBatch=Math.ceil(10*1000*32*Math.log((1000+add+534.6)/(1000+534.6))-1e-12);
 assert.equal(r.trainingLoss,perBatch*180);
 const policy=readFileSync(new URL('../gang-policy.js',import.meta.url),'utf8'),power=readFileSync(new URL('../gang-power-policy.js',import.meta.url),'utf8');
 assert.doesNotMatch(policy,/534\.5/);assert.doesNotMatch(power,/534\.5/);
});
