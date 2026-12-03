import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gangCreationResetHold,observeKarmaRate} from '../faction-policy.js';

// Live BN14, 2026-12-03: Speakers for the Dead joined, Karma -10.5k falling ~1.5/s, no gang yet.
const live={sf2:true,node:14,inGang:false,host:'Speakers for the Dead',karma:-10491,karmaRate:1.5};

test('optional installs wait for a gang whose joined host an install would drop', () => {
 const h=gangCreationResetHold(live);
 assert.equal(h.hold,true);
 assert.ok(Math.abs(h.etaMs-(43509/1.5)*1000)<1);
 assert.match(h.reason,/Speakers for the Dead joined/);
 assert.equal(gangCreationResetHold({...live,karma:-60000}).hold,true);
 // Still measuring (e.g. just after an autopilot restart): hold rather than allow a countdown.
 const measuring=gangCreationResetHold({...live,karmaRate:null});
 assert.equal(measuring.hold,true);assert.match(measuring.reason,/measuring Karma/);
});

test("no hold without a joined host, once in a gang, in BN2, without SF2, or when Karma is too far or not progressing", () => {
 assert.equal(gangCreationResetHold({...live,host:null}).hold,false);
 assert.equal(gangCreationResetHold({...live,inGang:true}).hold,false);
 assert.equal(gangCreationResetHold({...live,node:2}).hold,false);
 assert.equal(gangCreationResetHold({...live,sf2:false}).hold,false);
 assert.equal(gangCreationResetHold({...live,karmaRate:0.5}).hold,false); // ~24 h away
 assert.equal(gangCreationResetHold({...live,karmaRate:0}).hold,false);
});

test('Karma rate is measured over at least five minutes of samples', () => {
 let o=observeKarmaRate([],{karma:-1000,now:0});
 assert.equal(o.rate,null);
 o=observeKarmaRate(o.samples,{karma:-1300,now:120000});
 assert.equal(o.rate,null);
 o=observeKarmaRate(o.samples,{karma:-1450,now:300000});
 assert.equal(o.rate,1.5);
 o=observeKarmaRate(o.samples,{karma:-3000,now:20*60000});
 assert.equal(o.samples[0].at,300000);
});

test('autopilot applies the hold before the install economics, exempting only The Red Pill', () => {
 const s=readFileSync(new URL('../autopilot.js',import.meta.url),'utf8');
 const hold=s.indexOf("if(gangHold.hold&&!priorityAugmentationReady(['The Red Pill'],facman))"),economics=s.indexOf('const economicsDecision=augmentationResetDecision(');
 assert.ok(hold>0&&economics>hold);
});
