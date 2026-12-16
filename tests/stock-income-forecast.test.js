import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {progressionSpeed,stabilizeAugmentationIncome} from '../progression-speed-policy.js';

const fields=['hacking','hacknet','gang','sleeves','work','crime','corporation','bladeburner'];
const sources=(extra={})=>({...Object.fromEntries(fields.map(key=>[key,0])),stock:0,...extra});
const start=100000;
const stock=(seconds,realizedProfit,extra={})=>({at:start+seconds*1000,pid:7,nodeReset:1,augReset:1,realizedProfit,...extra});
function step(seconds,counters,previous,{worth=1000,augReset=1,income,stockStatus}={}){
 const at=start+seconds*1000;
 const value=income===undefined?{at,sources:counters,...(stockStatus?{stock:stockStatus}:{})}:income;
 const snapshot={at,augReset,worth,income:value,ready:[],targets:[],reputation:{A:1000},resetEconomics:{known:true,replacementCost:0}};
 return progressionSpeed({snapshot,previous,now:at,augReset,homeRam:128});
}

test('realized stock profit is included in recurring cash and faction-work forecasts',()=>{
 let p=step(0,sources(),null,{stockStatus:stock(0,0)}).observation;
 p=step(31,sources({hacking:310}),p,{stockStatus:stock(31,31*500000),worth:1e12}).observation;
 p=step(62,sources({hacking:620}),p,{stockStatus:stock(62,62*500000),worth:2e12}).observation;
 assert.equal(p.cashRate,500010);
 assert.equal(p.cashRateDuringFactionWork,500010);
 assert.ok(p.cashObservation.samples.every(sample=>sample.rate===500010&&sample.factionRate===500010));
});

test('raw stock source swings still cannot inflate forecasts without realized profit evidence',()=>{
 let p=step(0,sources(),null).observation;
 for(const seconds of [31,62]){
  const counters=sources({hacking:seconds*10,stock:seconds*1e9});
  p=step(seconds,counters,p,{worth:1e12+seconds*1e10}).observation;
 }
 assert.equal(p.cashRate,10);
});

test('stock losses clamp at zero and never reduce other recurring income',()=>{
 let p=step(0,sources(),null,{stockStatus:stock(0,0)}).observation;
 p=step(31,sources({hacking:310}),p,{stockStatus:stock(31,31*500000)}).observation;
 p=step(62,sources({hacking:620}),p,{stockStatus:stock(62,0)}).observation;
 assert.equal(p.cashRate,10);
 assert.equal(p.cashObservation.samples.at(-1).rate,10);
});

test('stock controller restarts, stale files and other resets do not carry profit deltas',()=>{
 let p=step(0,sources(),null,{stockStatus:stock(0,0)}).observation;
 p=step(31,sources({hacking:310}),p,{stockStatus:stock(31,31*500000,{pid:8})}).observation;
 assert.equal(p.cashObservation.samples.at(-1).rate,10);
 let stale=step(0,sources(),null,{stockStatus:stock(0,0)}).observation;
 stale=step(31,sources({hacking:310}),stale,{stockStatus:stock(-31,31*500000)}).observation;
 assert.equal(stale.cashObservation.samples.at(-1).rate,10);
 const wrongReset=step(31,sources({hacking:310}),step(0,sources(),null,{stockStatus:stock(0,0)}).observation,
  {stockStatus:stock(31,31*500000,{augReset:2})}).observation;
 assert.equal(wrongReset.cashObservation.samples.at(-1).rate,10);
 assert.equal(stabilizeAugmentationIncome({snapshot:{at:200000,income:null},augReset:1}).rate,0);
});

test('faction manager publishes realized stock profit from stock status into income observations',()=>{
 const producer=readFileSync(new URL('../faction-manager.js',import.meta.url),'utf8');
 assert.ok(producer.includes("tasks/stock-status.json"));
 assert.ok(producer.includes('stock.realizedProfit'));
 assert.ok(producer.includes('income={...income,stock:'));
 const stockmaster=readFileSync(new URL('../stockmaster.js',import.meta.url),'utf8');
 assert.ok(stockmaster.includes('realizedProfit:totalProfit'));
});
