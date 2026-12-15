import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {productInvestment} from '../corporation-lifecycle.js';

test('product investment is capped by marginal value with floor and budget ceiling', () => {
  assert.equal(productInvestment(3e12, 5e9, Infinity, 0), 10e6);
  assert.equal(productInvestment(3e12, 5e9, Infinity, 1e9), 10e6);
  const mid = productInvestment(3e12, 5e9, 1e12, 1e12);
  assert.ok(mid > 10e6 && mid < 2.5e11);
  const high = productInvestment(3e12, 5e9, 1e12, 1e15);
  assert.equal(high, 2.5e11);
  assert.equal(productInvestment(3e12, 5e9, 40e9, 1e15), 10e9);
  assert.ok(2 * productInvestment(2e12, 0, Infinity, 1e15) <= 2e12);
  assert.equal(productInvestment(3e12, 5e9, Infinity, NaN), 0);
  assert.equal(productInvestment(3e12, 5e9, Infinity, -1), 0);
  assert.equal(productInvestment(20e6, 0, Infinity, 1e15), 0);
});

test('the manager passes division product revenue and keeps equal design and marketing', () => {
  const source = readFileSync(new URL('../corporation-manager.js', import.meta.url), 'utf8');
  assert.match(source, /productInvestment\(funds\(\),reserve,growthBank,Number\(d\.lastCycleRevenue\)\|\|0\)/);
  assert.match(source, /c\.makeProduct\(division,city,name,investment,investment\)/);
});
