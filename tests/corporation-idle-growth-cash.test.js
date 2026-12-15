import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {corporationGrowthBudget} from '../corporation-policy.js';
import {executeCorporationGrowth} from '../corporation-policy.js';

test('reported idle cash case funds a cash-affordable rung', () => {
  const reserve = 751.7e6, free = 6.4e9, funds = free + reserve, bank = 1.634e9;
  const info = {funds, revenue: 0, expenses: 0};
  const budget = corporationGrowthBudget(info, reserve, bank, 10, true);
  assert.equal(budget, 4.0483e9);
  const rungCost = bank + 1.98e9;
  assert.ok(rungCost <= budget);
  let purchased = false;
  const result = executeCorporationGrowth([
    {label: 'Grow warehouse', cost: rungCost, score: 1, priority: 0, run: () => { purchased = true; return true; }},
  ], budget, () => funds, () => reserve);
  assert.equal(purchased, true);
  assert.equal(result.decisions[0].state, 'purchased');
});

test('committed milestone cash and no-surplus pacing stay protected', () => {
  const reserve = 751.7e6, free = 6.4e9, funds = free + reserve, bank = 1.634e9;
  const info = {funds, revenue: 0, expenses: 0};
  assert.equal(corporationGrowthBudget(info, reserve, bank, 10, true, 2e9), 2.0483e9);
  assert.equal(corporationGrowthBudget(info, reserve, bank, 10, true, 4.0483e9), 1.634e9);
  assert.equal(corporationGrowthBudget(info, reserve, bank, 10, true, NaN), 0);
  assert.equal(corporationGrowthBudget(info, reserve, -1, 10, true), 0);
});

test('the manager computes and passes committed milestone, hash and financing cash', () => {
  const source = readFileSync(new URL('../corporation-manager.js', import.meta.url), 'utf8');
  assert.match(source, /const committedFunding=Math\.max\(0,/);
  assert.match(source, /growthGoal\?\.protect\?growthGoal\.amount:0/);
  assert.match(source, /hashMilestone\?\.action==='Sell for Corporation Funds'\?hashMilestone\.gap:0/);
  assert.match(source, /financeDecision\?\.capitalBlocked\?financeDecision\.stageCapital:0/);
  assert.match(source, /corporationGrowthBudget\(info,reserve,growthBank,cycleSeconds,options\['development-speed'\],committedFunding\)/);
});
