import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../autopilot.js',import.meta.url),'utf8');
function build(){
 const start=source.indexOf('function gangIncomeCasinoSkip('),end=source.indexOf('    function casinoTargetReached(',start);
 assert.ok(start>0&&end>start,'gangIncomeCasinoSkip is missing');
 const fn=Function('options','resetInfo','finalCasinoEarnPending',
  `const gangEquipmentCashTarget=()=>null;${source.slice(start,end)};return gangIncomeCasinoSkip;`);
 return fn({'casino-gang-income-minutes':15},{lastNodeReset:0,lastAugReset:0},()=>false);
}
test('gang casino skip treats gang moneyGainRate as per-cycle and converts to dollars per second',()=>{
 const skip=build();
 const gang={moneyGainRate:100000};
 const ns={gang:{inGang:()=>true,getGangInformation:()=>gang},read:()=>''};
 // $200m needed: 2000s at the raw per-cycle rate (not skipped), 400s at $500k/s (skipped within 15m).
 assert.equal(skip(ns,{money:1e10-2e8}),true);
 assert.equal(skip(ns,{money:1e10-5e8}),false);
});
