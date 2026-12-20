import test from 'node:test';
import assert from 'node:assert/strict';
import {decideBlackOpRisk,blackOpRiskStartAllowed,blackOpLongWaitComparison,blackOpHospitalCost,LONG_WAIT_HORIZON_MS} from '../black-op-risk-policy.js';

// BN9 2026-12-19: Operation Typhoon sat at a 36% chance for ~35 h of play because adaptive Black Ops only
// started at 90% and needed a measured improvement wait within an hour.
const now=100000,reset={lastNodeReset:1,lastAugReset:2},target='Operation Typhoon';
function fixture(){
 const q={at:now,ownerPid:7,target,nodeReset:1,augReset:2,city:'A',p:.36,rank:7000,loss:100,time:60000,money:1e9,hp:{current:1000,max:1000},stamina:[1000,1000],rawChance:[.36,.36],team:0,totalTeam:0,supporting:0,bonusMs:0,recruit:{time:30000,chance:1},hrcTime:1000};
 const c={cashIncome:{at:now,rate:1e9,nodeReset:1,augReset:2},enabled:true,threshold:.99,floor:.3,target,ownerPid:7,reset,requiredRank:2500,hpLoss:100,difficulty:1,observedRankRate:1,rankRecovery:[{rate:1,supply:1000,net:2}],waits:[]};
 return {q,c,decide:()=>decideBlackOpRisk(q,c,now)};
}

test('a 36% Black Op with no improvement in sight within an hour is attempted',()=>{
 const d=fixture().decide();
 assert.equal(d.adaptive,true,d.reason);assert.equal(d.longWait,true);assert.equal(d.threshold,.36);assert.equal(d.fallback,.99);
 assert.ok(d.savingMs>=Math.max(30000,.2*d.waitMs));
});
test('it waits instead when improvement to the threshold is measured within the hour',()=>{
 const f=fixture();f.c.waits=[{ms:2400000,chance:.99},{ms:1800000,chance:.99}];
 const d=f.decide();assert.equal(d.adaptive,false);
 assert.equal(d.reason,'Improvement to 99% expected within an hour');assert.equal(d.waitMs,1800000);
});
test('below the floor, or with long attempts, or with the old .9 floor, it keeps the standard threshold',()=>{
 for(const mutate of [f=>f.q.p=.29,f=>f.c.floor=.9,f=>f.q.time=1800000]){const f=fixture();mutate(f);const d=f.decide();assert.equal(d.adaptive,false);assert.equal(d.threshold,.99);}
});
test('the long-wait comparison only covers the band below .9 and refuses a close improvement',()=>{
 const base={time:60000,p:.36,recoveryMs:1000,waits:[],threshold:.99};
 assert.ok(blackOpLongWaitComparison(base).savingMs>0);
 assert.equal(blackOpLongWaitComparison({...base,p:.95}),null);
 assert.equal(blackOpLongWaitComparison({...base,p:.2}),null);
 assert.equal(blackOpLongWaitComparison({...base,waits:[{ms:LONG_WAIT_HORIZON_MS,chance:.99}]}),null);
 assert.ok(blackOpLongWaitComparison({...base,waits:[{ms:LONG_WAIT_HORIZON_MS+1,chance:.99}]}));
});
test('the start recheck honours a long-wait ticket and still rejects a changed situation',()=>{
 const f=fixture(),ticket=f.decide();assert.equal(ticket.adaptive,true);
 const live={target,ownerPid:7,nodeReset:1,augReset:2,city:'A',rank:7000,money:1e9,hp:{current:1000,max:1000},p:.36,bonusMs:0,stamina:[1000,1000],time:60000,loss:100,hrcTime:1000,team:0,totalTeam:0,supporting:0,recruit:{time:30000,chance:1}};
 assert.equal(blackOpRiskStartAllowed(ticket,live,now+1000,undefined,blackOpHospitalCost),true);
 assert.equal(blackOpRiskStartAllowed({...ticket,waits:[{ms:600000,chance:.99}]},live,now+1000,undefined,blackOpHospitalCost),false);
 assert.equal(blackOpRiskStartAllowed(ticket,{...live,p:.3},now+1000,undefined,blackOpHospitalCost),false);
});
test('the hospitalization cost gate still applies to long-wait attempts',()=>{
 const f=fixture();f.q.hp={current:100,max:100};
 const d=f.decide();assert.equal(d.adaptive,false);assert.match(d.reason,/hospitalization/i);
});
