import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spendingPlan} from '../spending-policy.js';

const base={money:94e9,reserve:1e9,homeRam:128,node:1,ownerPid:3,reset:1,epoch:1000};
const signals=extra=>({bottleneck:'reputation',essentialHomeRam:{target:512},bootstrapRam:256,fullHomeRam:{complete:true,target:2048},activeCategories:{graft:true,soa:true,sleeves:true,sleeveExpansion:false,gang:true,corporation:true,shares:true,...extra}});

test('share buybacks get their own allowance instead of the corporation\'s', () => {
 const p=spendingPlan({...base,signals:signals({})});
 assert.ok(p.allowances.shares>1e9,'a real buyback budget');
 assert.ok(p.allowances.shares>p.allowances.corporation);
 assert.equal(spendingPlan({...base,signals:signals({corporation:false,shares:false})}).allowances.shares,0);
});
test('a home that may not grow gets no allowance and no RAM shifts', () => {
 const open=spendingPlan({...base,signals:signals({})}),blocked=spendingPlan({...base,signals:signals({home:false})});
 assert.ok(open.allowances.home>40e9,'without the block half of all cash went to home');
 assert.equal(blocked.allowances.home,0);
 assert.ok(blocked.allowances.shares>open.allowances.shares);
 assert.ok(!blocked.reasons.some(r=>/home RAM|manager RAM|capacity target/i.test(r)),blocked.reasons.join('; '));
});
test('autopilot marks a denied home and the corporation manager claims the shares allowance', () => {
 const a=readFileSync(new URL('../autopilot.js',import.meta.url),'utf8'),c=readFileSync(new URL('../corporation-manager.js',import.meta.url),'utf8');
 assert.match(a,/signals\.activeCategories\.shares=signals\.activeCategories\.corporation;signals\.activeCategories\.home=achievementActionAllowed\(ns,'homeRam'\)&&!resetInfo\.bitNodeOptions\?\.restrictHomePCUpgrade;/);
 assert.match(c,/claimSpending\(ns,'shares',buyback\*info\.sharePrice\*1\.25\)/);
});
