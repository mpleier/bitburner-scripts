import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {defaultProductLifetimeSeconds,expectedProductRevenue,productInvestment,productLifetimeSeconds} from '../corporation-lifecycle.js';

test('expected product revenue uses one product lifetime from division revenue', () => {
  assert.equal(defaultProductLifetimeSeconds, 14400);
  assert.equal(expectedProductRevenue({divisionRevenue: 1e9, cycleSeconds: 10, products: 1}), 1.44e12);
  assert.equal(expectedProductRevenue({divisionRevenue: 1e9, cycleSeconds: 10, products: 3}), 480e9);
  assert.equal(productLifetimeSeconds({p: {startedAt: 0, finishedAt: 3600000, developmentMs: 3600000}}), 3600);
  assert.equal(expectedProductRevenue({divisionRevenue: 1e9, cycleSeconds: 10, products: 1, history: {p: {startedAt: 0, finishedAt: 3600000, developmentMs: 3600000}}}), 360e9);
  assert.equal(expectedProductRevenue({divisionRevenue: NaN, cycleSeconds: 10}), 0);
});

test('product investment is capped by marginal value with floor and budget ceiling', () => {
  // Lifetime revenue R=1.44e12: M(I)=1+I^0.1/100, marginal R*0.002*M(I)*I^-0.9=2 gives I=16,759,824,779.58 per side.
  assert.equal(productInvestment(3e12, 5e9, Infinity, 0), 10e6);
  assert.equal(productInvestment(3e12, 5e9, Infinity, 1e9), 10e6);
  const lifetime = productInvestment(3e12, 5e9, 3e12, 1.44e12);
  assert.ok(Math.abs(lifetime - 16759824779.584793) < 1);
  assert.ok(2 * lifetime <= 2 * 1.44e12);
  const high = productInvestment(3e12, 5e9, 1e12, 1e15);
  assert.equal(high, 2.5e11);
  assert.equal(productInvestment(3e12, 5e9, 40e9, 1e15), 10e9);
  assert.ok(2 * productInvestment(2e12, 0, Infinity, 1e15) <= 2e12);
  assert.equal(productInvestment(3e12, 5e9, Infinity, NaN), 0);
  assert.equal(productInvestment(3e12, 5e9, Infinity, -1), 0);
  assert.equal(productInvestment(20e6, 0, Infinity, 1e15), 0);
});

test('the manager passes expected lifetime revenue and keeps equal design and marketing', () => {
  const source = readFileSync(new URL('../corporation-manager.js', import.meta.url), 'utf8');
  assert.match(source, /expectedProductRevenue\(\{divisionRevenue:d\.lastCycleRevenue,cycleSeconds,products:\(d\.products\|\|\[\]\)\.length,history\}\)/);
  assert.match(source, /productInvestment\(funds\(\),reserve,growthBank,expectedRevenue\)/);
  assert.match(source, /c\.makeProduct\(division,city,name,investment,investment\)/);
});
