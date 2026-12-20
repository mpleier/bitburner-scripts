import test from 'node:test';
import assert from 'node:assert/strict';
import {decideBlackOpRisk,blackOpRiskStartAllowed,blackOpHospitalCost,freshStockHoldings} from '../black-op-risk-policy.js';

// BN9 2026-12-19: Operation Typhoon at 66-85% was refused because a failure's hospital bill exceeded 1% of
// $1.37b cash, while $12.7b sat in stocks. The 1% gate counts fresh stock holdings (less liquidation loss).
const now=100000,reset={lastNodeReset:1,lastAugReset:2},target='Operation Typhoon';
function fixture(portfolio){
 const q={at:now,ownerPid:7,target,nodeReset:1,augReset:2,city:'A',p:.36,rank:7000,loss:100,time:60000,money:1e9,hp:{current:1000,max:1000},stamina:[1000,1000],rawChance:[.36,.36],team:0,totalTeam:0,supporting:0,bonusMs:0,recruit:{time:30000,chance:1},hrcTime:1000};
 const c={cashIncome:{at:now,rate:1e9,nodeReset:1,augReset:2},enabled:true,threshold:.99,floor:.3,target,ownerPid:7,reset,requiredRank:2500,hpLoss:1000,difficulty:1,observedRankRate:1,rankRecovery:[{rate:1,supply:1000,net:2}],waits:[],portfolio};
 return {q,c,decide:()=>decideBlackOpRisk(q,c,now)};
}
const stocks=(over={})=>({at:now-5000,nodeReset:1,augReset:2,holdings:2e10,liquidationLoss:1e8,...over});

test('cash alone fails the 1% hospital gate for a hospitalizing failure',()=>{
 const d=fixture(null).decide();
 assert.equal(d.adaptive,false);assert.match(d.reason,/hospitalization/);
});
test('fresh stock holdings for this reset count toward the 1% hospital gate',()=>{
 const d=fixture(stocks()).decide();
 assert.equal(d.adaptive,true,d.reason);assert.equal(d.holdings,2e10-1e8);
});
test('stale, other-reset or malformed stock reports do not count',()=>{
 for(const over of [{at:now-61000},{at:now+1},{augReset:3},{nodeReset:9},{holdings:-1},{holdings:NaN}]){
  const d=fixture(stocks(over)).decide();assert.equal(d.adaptive,false,JSON.stringify(over));
 }
 assert.equal(freshStockHoldings(undefined,{nodeReset:1,augReset:2},now),0);
 assert.equal(freshStockHoldings(stocks({liquidationLoss:3e10}),{nodeReset:1,augReset:2},now),0);
});
test('the start recheck uses the holdings recorded on the ticket',()=>{
 const f=fixture(stocks()),ticket=f.decide();assert.equal(ticket.adaptive,true,ticket.reason);
 const live={target,ownerPid:7,nodeReset:1,augReset:2,city:'A',rank:7000,money:1e9,hp:{current:1000,max:1000},p:.36,bonusMs:0,stamina:[1000,1000],time:60000,loss:100,hrcTime:1000,team:0,totalTeam:0,supporting:0,recruit:{time:30000,chance:1}};
 assert.equal(blackOpRiskStartAllowed(ticket,live,now+1000,undefined,blackOpHospitalCost),true);
 assert.equal(blackOpRiskStartAllowed({...ticket,holdings:0},live,now+1000,undefined,blackOpHospitalCost),false);
});
