import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stanekLayoutFocus,stanekRelayoutWorthwhile} from '../stanek-policy.js';
import {optimizeLayout,layoutScore} from '../stanek-optimizer.js';

// Live BN14 6x6 grid definitions and the placed hacking layout (2026-12-02).
const {defs,active}=JSON.parse(readFileSync(new URL('./fixtures/stanek-bn14.json',import.meta.url),'utf8'));
const placed=active.map(f=>({id:f.id,x:f.x,y:f.y,rotation:f.r}));

test('Stanek focus follows the route and the gang still being earned', () => {
 assert.equal(stanekLayoutFocus({route:'bladeburner',sf2:true,inGang:false,karma:-3251}),'combat-crime');
 assert.equal(stanekLayoutFocus({route:'bladeburner',sf2:true,inGang:true,karma:-60000}),'combat');
 assert.equal(stanekLayoutFocus({route:'hacking',sf2:true,inGang:false,karma:-60000}),'combat');
 assert.equal(stanekLayoutFocus({route:'hacking',sf2:true,inGang:true}),'hacking');
 assert.equal(stanekLayoutFocus({route:'hacking',sf2:true,inGang:false,karma:-100,gangType:'hacking'}),'hacking');
 assert.equal(stanekLayoutFocus({}),'hacking');
});

test('BN14 combat layout places all four combat fragments and beats the placed hacking layout', async () => {
 const r=await optimizeLayout(defs,6,6,14,async()=>{},40,'combat');
 for(const id of [10,12,14,16])assert.ok(r.fragments.some(f=>f.id===id),'fragment '+id);
 assert.equal(r.focus,'combat');
 const current=layoutScore(placed,defs,6,6,14,'combat');
 assert.ok(r.score>=current*1.25,r.score+' vs '+current);
 // The hacking focus is unchanged.
 const h=await optimizeLayout(defs,6,6,14,async()=>{},40);
 assert.ok(!h.fragments.some(f=>[10,12].includes(f.id)));
});

test('re-lay only an uncharged grid, and only for a clear gain', () => {
 const fresh=[{id:0,numCharge:0},{id:103,numCharge:0}],charged=[{id:0,numCharge:120}];
 assert.equal(stanekRelayoutWorthwhile(fresh,{currentScore:17,candidateScore:59}),true);
 assert.equal(stanekRelayoutWorthwhile(charged,{currentScore:17,candidateScore:59}),false);
 assert.equal(stanekRelayoutWorthwhile(fresh,{currentScore:50,candidateScore:59}),false);
 assert.equal(stanekRelayoutWorthwhile([],{currentScore:0,candidateScore:59}),false);
});

test('stanek.js hands an uncharged grid to the layout helper, which scores by focus', () => {
 const s=readFileSync(new URL('../stanek.js',import.meta.url),'utf8');
 assert.match(s,/initialFragments\.length == 0 \|\| initialFragments\.every\(f => f\.id >= 100 \|\| !\(f\.numCharge > 0\)\)/);
 const c=readFileSync(new URL('../stanek.js.create.js',import.meta.url),'utf8');
 assert.match(c,/optimizeLayout\(definitions,width,height,bitnodeN,\(\)=>ns\.sleep\(0\),40,focus\)/);
 assert.match(c,/stanekRelayoutWorthwhile\(placed,/);
});
