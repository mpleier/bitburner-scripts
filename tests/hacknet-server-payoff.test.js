import test from 'node:test';
import assert from 'node:assert/strict';
import {hacknetServerPayoff,hacknetServerMultiplier,hacknetTierEligible} from '../hacknet-policy.js';
const node={level:100,ram:64,cores:8,ramUsed:0};
test('payoff uses the live fleet multiplier and the hash price',()=>{
 const base=.001*100*1.07**6*(1+7/5),stats={...node,production:base*3};
 assert.ok(Math.abs(hacknetServerMultiplier([null,{...node,production:0},stats])-3)<1e-9);
 assert.equal(hacknetServerMultiplier([],1.5),1.5);
 const seconds=hacknetServerPayoff('level',1e9,node,3,250000);
 assert.ok(Math.abs(seconds-1e9/(base*3/100*250000))<1e-3);
 assert.ok(Math.abs(hacknetServerPayoff('level',1e9,node,3,125000)-2*seconds)<1e-3);
});
test('purchases without a production gain never pay back',()=>{
 assert.equal(hacknetServerPayoff('cache',1,node),Infinity);
 assert.equal(hacknetServerPayoff('ram',1,{...node,ramUsed:64}),Infinity);
});
test('a $10b core upgrade is refused for a $500b wallet, a quick one is accepted',()=>{
 const eligible=cost=>hacknetTierEligible({cost,payoff:Math.min(hacknetServerPayoff('core',cost,node),Number.MAX_SAFE_INTEGER)},5e11);
 assert.equal(eligible(1e10),false);assert.equal(eligible(1e7),true);
});
