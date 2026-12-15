import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {growthShareIssue,shareBuyback} from '../corporation-lifecycle.js';

// BN14 at the end of private funding: public, 10% owned, 1b total shares.
const info={public:true,issueNewSharesCooldown:0,numShares:100e6,totalShares:1e9,issuedShares:900e6,sharePrice:43};

test('growth issues take the largest allowed block above the ownership floor', () => {
 assert.equal(growthShareIssue(info),200e6); // 20% cap; ownership 10% -> 8.3%
 assert.equal(growthShareIssue(info,{minOwnership:0.09}),110e6); // floor binds: 100e6/0.09 - 1e9 = 111.1e6 -> 110e6
 assert.equal(growthShareIssue(info,{minOwnership:0.1}),0);
 assert.equal(growthShareIssue({...info,issueNewSharesCooldown:5}),0);
 assert.equal(growthShareIssue({...info,public:false}),0);
 assert.equal(growthShareIssue(info,{growth:false}),0);
});

test('growth issues size to the named capex gap, capped by game limit and ownership floor', () => {
 const priced={...info,sharePrice:100,valuation:50e9,numShares:600e6};
 const gap=(n)=>n*(100+50e9*(.5+Math.sqrt(600e6/(1e9+n)))/1e9)/2;
 assert.equal(growthShareIssue(priced,{gap:gap(20e6),label:'Expand Agri to Aevum'}),20e6);
 assert.equal(growthShareIssue(priced,{gap:1,label:'Expand Agri to Aevum'}),10e6);
 assert.equal(growthShareIssue(priced,{gap:500e9,label:'Expand Agri to Aevum'}),200e6);
 assert.equal(growthShareIssue(priced,{gap:1,label:''}),0);
 assert.equal(growthShareIssue(priced,{gap:0,label:'Expand Agri to Aevum'}),0);
 assert.equal(growthShareIssue({...priced,issueNewSharesCooldown:5},{gap:1,label:'Expand Agri to Aevum'}),0);
 assert.equal(growthShareIssue({...priced,public:false},{gap:1,label:'Expand Agri to Aevum'}),0);
 assert.equal(growthShareIssue(priced,{gap:1,label:'Expand Agri to Aevum',growth:false}),0);
 assert.equal(growthShareIssue(info,{minOwnership:0.09,gap:1e12,label:'Expand Agri to Aevum'}),110e6);
 assert.equal(growthShareIssue(info,{minOwnership:0.1,gap:1e12,label:'Expand Agri to Aevum'}),0);
});

test('buybacks restore ownership from spare cash, bounded per pass', () => {
 assert.equal(shareBuyback(info,101e9,0,0.5),10e6); // 5% of $100b spare would be 2.9b shares; 1% of all shares caps it
 assert.equal(shareBuyback(info,1e9,0,0.5),0);
});

test('the manager issues for growth and no longer blocks buybacks under development speed', () => {
 const s=readFileSync(new URL('../corporation-manager.js',import.meta.url),'utf8');
 assert.match(s,/const issueMinOwnership=Math\.max\(Number\(options\['issue-min-ownership'\]\),minOwnership\);/);
 assert.match(s,/growthShareIssue\(info,\{minOwnership:issueMinOwnership,growth:/);
 assert.match(s,/c\.issueNewShares\(growthIssue\)/);
 assert.doesNotMatch(s,/const buyback = options\['development-speed'\]/);
});

test('the manager issues only for a named capex gap and gates buybacks by value', () => {
 const s=readFileSync(new URL('../corporation-manager.js',import.meta.url),'utf8');
 assert.match(s,/const issueMinOwnership=Math\.max\(Number\(options\['issue-min-ownership'\]\),minOwnership\)/);
 assert.match(s,/growthShareIssue\(info,\{minOwnership:issueMinOwnership/);
 assert.match(s,/gap:capexGap\.gap,label:capexGap\.label/);
 assert.match(s,/c\.issueNewShares\(growthIssue\)/);
 assert.match(s,/shareBuybackValue\(info, count, buybackOptions\)/);
 assert.doesNotMatch(s,/const buyback = options\['development-speed'\]/);
});
