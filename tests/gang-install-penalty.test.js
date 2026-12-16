import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {projectFutureGangAscension,forecastGangCrewTraining,forecastGangCrewAscensions,projectGangMember} from '../gang-policy.js';

const keys=['hack','str','def','dex','agi','cha'];
function ascensionFixture(){
 const training={name:'Train Combat',difficulty:100,strWeight:100,baseWanted:0};
 const work={name:'Work',difficulty:1,strWeight:100,baseWanted:0};
 const members=Object.fromEntries(['A','B'].map(name=>[name,projectGangMember({name,str_exp:10000,str_mult:1,str_asc_mult:1,task:'Work',upgrades:[],augmentations:[]},null,0)]));
 return {members,names:['A'],ascensions:{A:{member:{...members.A,str_exp:0,str_asc_mult:10},respectLoss:10}},gang:{respect:1000,wantedLevel:1,respectGainRate:0},training,tasks:{Work:work,'Train Combat':training},horizonSeconds:900,waitWindows:[20,60,120],evaluate:(m,g,t)=>({task:t,value:t==='Work'?m.str:0,money:t==='Work'?m.str:0,respect:0,wanted:0})};
}

test('future ascension penalty discounts existing points but not later converted experience',()=>{
 const member={name:'A',task:'Work',earnedRespect:10,upgrades:[],augmentations:[]};
 for(const key of keys)Object.assign(member,{[key+'_exp']:key==='str'?5000:0,[key+'_asc_points']:key==='str'?8000:0,[key+'_asc_mult']:key==='str'?2:1,[key+'_mult']:1});
 const plain=projectFutureGangAscension(member,member);
 assert.equal(plain.member.str_asc_points,12000);
 const penalized=projectFutureGangAscension(member,member,{installPending:true});
 assert.equal(penalized.member.str_asc_points,8000*0.95+5000-1000);
 assert.equal(penalized.member.str_asc_mult,Math.sqrt(penalized.member.str_asc_points/2000));
});

test('crew forecast applies the install penalty at the expected install time',()=>{
 const training={name:'Train Combat',difficulty:100,strWeight:100,baseWanted:0};
 const work={name:'Work',difficulty:0,strWeight:100,baseWanted:0};
 const member=projectGangMember({name:'A',earnedRespect:0,str_exp:100000,str_mult:1,str_asc_mult:3,str_asc_points:18000,task:'Work',upgrades:[],augmentations:[]},null,0);
 const input={members:{A:member,B:{...member,name:'B'}},names:['A'],gang:{respect:10000,wantedLevel:1},training,tasks:{Work:work,'Train Combat':training},assignments:{A:'Work',B:'Work'},evaluate:(m,g,t)=>({task:t,value:t==='Work'?m.str:0,money:t==='Work'?m.str:0,respect:0,wanted:0}),maxSimulations:0};
 const unpenalized=forecastGangCrewTraining(input);
 const penalized=forecastGangCrewTraining({...input,installSeconds:100});
 assert.equal(penalized.diagnostics.installPenalty?.atSeconds,100);
 assert.equal(penalized.diagnostics.installPenalty?.penalty,0.95);
 assert.ok(penalized.forecasts.A.baseline<unpenalized.forecasts.A.baseline);
});

test('imminent player install defers immediate ascension until after the penalty',()=>{
 const input=ascensionFixture();
 assert.equal(forecastGangCrewAscensions(input).plans.length,1);
 const soon=forecastGangCrewAscensions({...input,installSeconds:55});
 assert.deepEqual(soon.plans,[]);
 assert.equal(soon.deferred.length,1);
 assert.match(soon.deferred[0].reason,/install/i);
 assert.equal(soon.deferred[0].waitSeconds,60);
 const pending=forecastGangCrewAscensions({...input,installPending:true});
 assert.deepEqual(pending.plans,[]);
 assert.equal(pending.deferred[0].waitSeconds,20);
 assert.match(pending.deferred[0].reason,/install/i);
});

test('faction-manager models the install penalty instead of a flat five percent money loss',async()=>{
 const source=await readFile(new URL('../faction-manager.js',import.meta.url),'utf8');
 assert.match(source,/GANG_INSTALL_ASCENSION_PENALTY\s*=\s*0\.95/);
 assert.match(source,/GANG_INSTALL_INCOME_LOSS\s*=\s*1\s*-\s*Math\.sqrt\(GANG_INSTALL_ASCENSION_PENALTY\)/);
 assert.doesNotMatch(source,/moneyGainRate\|\|0\)\*5\*\.05/);
 assert.ok(Math.abs((1-Math.sqrt(0.95))-0.05)>0.01);
});