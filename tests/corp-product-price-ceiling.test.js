import test from 'node:test';
import assert from 'node:assert/strict';
import {productPriceStep} from '../corporation-policy.js';

// BN9 2026-12-20: three Tobacco products sold out every cycle (stored 0, sold == produced) at MP*1.002 for hours.
// One early blocked reading had set a ceiling near 1; the geometric refinement only approached it, so it never lifted.
const clearing={productionAmount:3.58,actualSellAmount:3.58,stored:0,effectiveRating:27};
test('a product that keeps selling out lifts a stale price ceiling',()=>{
 let state={multiplier:1.002,low:1,high:1.004,rating:27};
 for(let i=0;i<30;i++)state=productPriceStep(clearing,state,10);
 assert.ok(state.multiplier>10,'multiplier '+state.multiplier);
});
test('a ceiling the market really enforces is kept',()=>{
 // Demand absorbs everything up to 5x; above that, sales fall short and stock builds.
 const at=m=>m<=5?clearing:{...clearing,actualSellAmount:1,stored:100};
 let state={multiplier:1,rating:27};const seen=[];
 for(let i=0;i<60;i++){state=productPriceStep(at(state.multiplier),state,10);seen.push(state.multiplier);}
 const tail=seen.slice(-20);
 assert.ok(tail.every(m=>m<=10.5),'stays near the boundary: '+tail.map(m=>m.toFixed(2)));
 assert.ok(tail.filter(m=>m<=5).length>=10,'mostly sells out: '+tail.map(m=>m.toFixed(2)));
 assert.ok(Math.max(...tail.filter(m=>m<=5))>4,'converges close to 5: '+tail.map(m=>m.toFixed(2)));
});
