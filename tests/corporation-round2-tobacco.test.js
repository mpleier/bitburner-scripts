import test from 'node:test';
import assert from 'node:assert/strict';
import {investmentDecision} from '../corporation-lifecycle.js';

// Live BN14, 2026-12-03: Agri in 6 cities, $0.47b funds, ~$0.5m/s profit, round 2 offers $49.26b for 35%.
const info={public:false,funds:0.47e9,revenue:0.756e6,expenses:0.264e6,numShares:900e6,totalShares:1e9};
const offer={round:2,funds:49.26e9,shares:350e6};
const now=10*3600000,history={round:2,since:now-31*60000,peak:49.5e9,growthAnchor:49.26e9,lastGrowthAt:now-5*60000};
const opts={now,reserve:0.05e9,cycleSeconds:10,stageReady:false};

test('BN14 round 2 is released for Tobacco after the 30-minute wait', () => {
 const d=investmentDecision(info,offer,history,.1,{...opts,stageCapital:29e9,stageDivision:'Tobacco'});
 assert.equal(d.stageFunded,true);
 assert.equal(d.accept,true);
 assert.equal(d.reason,'Expansion capital blocked after bounded funding wait');
});

test('priced as Chemical, the same offer waits for the 2-hour fallback', () => {
 const d=investmentDecision(info,offer,history,.1,{...opts,stageCapital:79e9,stageDivision:'Chemical'});
 assert.equal(d.accept,false);
 assert.equal(d.reason,'Waiting for the offer to fund the missing stage division');
});
