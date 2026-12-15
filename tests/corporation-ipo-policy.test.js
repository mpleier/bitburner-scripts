import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as lifecycle from '../corporation-lifecycle.js';

const manager = readFileSync(new URL('../corporation-manager.js',import.meta.url),'utf8');

test('IPO valuation comparison mirrors the game private and public cycle formulas', () => {
 assert.equal(typeof lifecycle.ipoValuationComparison,'function');
 // Profit-making private corporation: 10b + 0 + 315k*1m = 325b; public = 85k*1m = 85b.
 const low=lifecycle.ipoValuationComparison({public:false,funds:0,revenue:1e6,expenses:0,dividendRate:0});
 assert.equal(low.privateValuation,325e9);
 assert.equal(low.publicValuation,85e9);
 assert.equal(low.ratio,85e9/325e9);
 assert.equal(low.materiallyReduced,true);
 // Office/warehouse factor applies to both: (1.1)^(1/12) = 1.0079741404289038.
 const sites=12,factor=Math.pow(1.0079741404289038,sites);
 const scaled=lifecycle.ipoValuationComparison({public:false,funds:3e9,revenue:1e6,expenses:0,dividendRate:.2},{officesAndWarehouses:sites});
 assert.ok(Math.abs(scaled.privateValuation-Math.floor((10e9+1e9+315e9)*factor/1e6)*1e6)<1e-3);
 assert.equal(scaled.publicValuation,(3e9+85e9*.8)*factor);
 // A large cash balance makes public valuation exceed private: not materially reduced.
 const noCut=lifecycle.ipoValuationComparison({public:false,funds:10e10,revenue:0,expenses:0,dividendRate:0});
 assert.equal(noCut.privateValuation,Math.floor((10e9+10e10/3)/1e6)*1e6);
 assert.equal(noCut.publicValuation,10e10);
 assert.equal(noCut.materiallyReduced,false);
 // Negative/unknown state fails closed.
 assert.equal(lifecycle.ipoValuationComparison(null).materiallyReduced,true);
 assert.equal(lifecycle.ipoValuationComparison({funds:NaN}).materiallyReduced,true);
});

test('IPO tranche respects the planned fraction, ownership floor and post-IPO price formula', () => {
 assert.equal(typeof lifecycle.ipoShareTranche,'function');
 const full={public:false,numShares:1e9,totalShares:1e9,valuation:100e9};
 assert.equal(lifecycle.ipoShareTranche(full),100e6);
 const priceAt=n=>100e9*(.5+Math.sqrt((1e9-n)/1e9))/1e9;
 const crushed=lifecycle.ipoShareTranche(full,{fraction:.8,minOwnership:.1});
 assert.ok(crushed>0&&crushed<800e6);
 assert.ok(priceAt(crushed)/priceAt(0)>=.95);
 assert.ok(lifecycle.ipoShareTranche({...full,numShares:550e6},{fraction:.5,minOwnership:.5})<=50e6);
 assert.equal(lifecycle.ipoShareTranche({...full,numShares:500e6},{fraction:.5,minOwnership:.5}),0);
 assert.equal(lifecycle.ipoShareTranche({...full,public:true}),0);
 assert.equal(lifecycle.ipoShareTranche({...full,valuation:0}),0);
 assert.equal(lifecycle.ipoShareTranche(full,{fraction:2}),0);
});

test('share buyback value compares extra dividends or restored ownership with the 1.1x cost', () => {
 assert.equal(typeof lifecycle.shareBuybackValue,'function');
 const base={public:true,sharePrice:100,numShares:600e6,totalShares:1e9,issuedShares:100e6,revenue:0,expenses:0,dividendRate:0};
 const idle=lifecycle.shareBuybackValue(base,1e6,{horizonSeconds:30*24*3600});
 assert.equal(idle.worthwhile,false);
 assert.equal(idle.cost,1.1*100*1e6);
 const profitable={...base,revenue:1e9,dividendRate:.05};
 assert.equal(lifecycle.shareBuybackValue(profitable,1e6,{horizonSeconds:10}).worthwhile,false);
 assert.equal(lifecycle.shareBuybackValue(profitable,1e6,{horizonSeconds:30*24*3600}).worthwhile,true);
 const belowFloor={...base,numShares:400e6};
 const restoring=lifecycle.shareBuybackValue(belowFloor,10e6);
 assert.equal(restoring.restoring,true);
 assert.equal(restoring.worthwhile,true);
 assert.equal(lifecycle.shareBuybackValue(base,0).worthwhile,false);
 assert.equal(lifecycle.shareBuybackValue({...base,public:false},1e6).worthwhile,false);
 assert.equal(lifecycle.shareBuybackValue(base,NaN).worthwhile,false);
});

test('manager wires the IPO options, valuation check, tranche and gated share decisions', () => {
 assert.match(manager,/\['ipo-shares-fraction', 0\.1\]/);
 assert.match(manager,/\['ipo-valuation-check', true\]/);
 assert.match(manager,/ipoValuationComparison\(info,/);
 assert.match(manager,/ipoShareTranche\(info, \{ fraction: ipoSharesFraction, minOwnership \}\)/);
 assert.match(manager,/c\.goPublic\(tranche\)/);
 assert.match(manager,/const issueMinOwnership=Math\.max\(Number\(options\['issue-min-ownership'\]\),minOwnership\)/);
 assert.match(manager,/gap:capexGap\.gap,label:capexGap\.label/);
 assert.match(manager,/shareBuybackValue\(info, count, buybackOptions\)/);
});
