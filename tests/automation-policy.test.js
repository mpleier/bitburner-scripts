import test from 'node:test';
import assert from 'node:assert/strict';
import * as automationPolicy from '../automation-policy.js';
import { optimalBoostTargets, nextSaleMultiplier, chooseRetirement, officeJobCounts, upgradeReturn } from '../automation-policy.js';

const allocateBoostPurchases = (...args) => {
  assert.equal(typeof automationPolicy.allocateBoostPurchases, 'function', 'allocateBoostPurchases must be exported');
  return automationPolicy.allocateBoostPurchases(...args);
};
const boostWarehouseHeadroom = (...args) => {
  assert.equal(typeof automationPolicy.boostWarehouseHeadroom, 'function', 'boostWarehouseHeadroom must be exported');
  return automationPolicy.boostWarehouseHeadroom(...args);
};

test('boost optimization stays within warehouse space and ignores zero-factor materials', () => {
  const materials = [{ name: 'Land', factor: 0.72, size: 0.005 }, { name: 'Hardware', factor: 0.2, size: 0.06 }, { name: 'Unused', factor: 0, size: 0.1 }];
  const targets = optimalBoostTargets(materials, 1000);
  assert.ok(materials.reduce((sum, item) => sum + targets[item.name] * item.size, 0) <= 1000);
  assert.equal(targets.Unused, 0);
  assert.ok(targets.Land > targets.Hardware);
  assert.deepEqual(optimalBoostTargets(materials, 0), { Land: 0, Hardware: 0, Unused: 0 });
});

test('prices fall with backlog, rise with cleared production, and stay bounded', () => {
  assert.ok(nextSaleMultiplier({ productionAmount: 100, actualSellAmount: 40, stored: 3000 }, 10) < 10);
  assert.ok(nextSaleMultiplier({ productionAmount: 100, actualSellAmount: 100, stored: 0 }, 10) > 10);
  assert.equal(nextSaleMultiplier({ productionAmount: 0 }, 10), 10);
  assert.equal(nextSaleMultiplier({ productionAmount: 10, actualSellAmount: 0 }, 1), 1);
});

test('retirement chooses weak completed manager products and protects custom products', () => {
  const products = [
    { name: 'Custom Brand', developmentProgress: 100, effectiveRating: 1 },
    { name: 'Apex Dining 1', developmentProgress: 100, effectiveRating: 10 },
    { name: 'Apex Dining 2', developmentProgress: 70, effectiveRating: 0 },
    { name: 'Apex Dining 3', developmentProgress: 100, effectiveRating: 100 },
  ];
  assert.equal(chooseRetirement(products).name, 'Apex Dining 1');
  assert.equal(chooseRetirement(products.slice(0, 1)), null);
});

test('office staffing assigns every employee exactly once', () => {
  for (const productDivision of [false, true]) for (let employees = 1; employees <= 120; employees++) {
    const counts = officeJobCounts(employees, productDivision);
    assert.equal(counts.reduce((sum, count) => sum + count, 0), employees);
    assert.ok(counts.every(count => Number.isInteger(count) && count >= 0));
  }
});

test('marginal upgrade ranking responds to price and storage pressure', () => {
  assert.ok(upgradeReturn('Smart Factories', 1, 10, false) > upgradeReturn('Smart Factories', 1, 100, false));
  assert.ok(upgradeReturn('Smart Storage', 1, 10, true) > upgradeReturn('Smart Storage', 1, 10, false));
});

const boostMaterials = [
  { name: 'Real Estate', factor: 0.72, size: 0.005, price: 80000 },
  { name: 'Hardware', factor: 0.2, size: 0.06, price: 8000 },
  { name: 'Robots', factor: 0.3, size: 0.5, price: 75000 },
  { name: 'AI Cores', factor: 0.3, size: 0.1, price: 15000 },
];
const boostMarket = (overrides = {}) => ({
  key: 'Agri/Sector-12', space: 1e9, stored: {}, factors: {}, materials: boostMaterials, ...overrides,
});

test('cash-limited boost allocation buys Hardware/AI Cores before Real Estate per marginal formula', () => {
  const budget = 3e6;
  const result = allocateBoostPurchases({ budget, markets: [boostMarket()] });
  const qty = result.allocations['Agri/Sector-12'];
  assert.ok(qty.Hardware > 0);
  assert.ok(qty['AI Cores'] > 0);
  assert.equal(qty['Real Estate'], 0);
  assert.equal(qty.Robots, 0);
  assert.ok(result.cost <= budget + 1e-6);
  const spend = Object.fromEntries(boostMaterials.map(material => [material.name, qty[material.name] * material.price]));
  assert.ok(spend.Hardware + spend['AI Cores'] > 0);
});

test('space-limited boost allocation matches the old factor*space/(factorSum*size) optimum', () => {
  const space = 1000;
  const expected = optimalBoostTargets(boostMaterials.map(({ name, factor, size }) => ({ name, factor, size })), space);
  const result = allocateBoostPurchases({ budget: Infinity, markets: [boostMarket({ space })] });
  const qty = result.allocations['Agri/Sector-12'];
  for (const material of boostMaterials) assert.equal(qty[material.name], expected[material.name]);
  const used = boostMaterials.reduce((sum, material) => sum + qty[material.name] * material.size, 0);
  assert.ok(used <= space + 1e-9);
});

test('multi-city boost allocation uses city production terms', () => {
  const material = [{ name: 'Hardware', factor: 0.2, size: 0.06, price: 100 }];
  const factors = { Hardware: 0.2, 'Real Estate': 0.72 };
  const result = allocateBoostPurchases({
    budget: 10000,
    markets: [
      { key: 'low', space: 1e6, stored: { Hardware: 0 }, factors, materials: material },
      { key: 'high', space: 1e6, stored: { Hardware: 0, 'Real Estate': 1e5 }, factors, materials: material },
    ],
  });
  const low = result.allocations.low.Hardware;
  const high = result.allocations.high.Hardware;
  assert.ok(high > low);
  assert.ok(high > 0);
  assert.ok(result.cost <= 10000 + 1e-6);
});

test('boost allocation never exceeds budget or per-city free space', () => {
  const cases = [
    { budget: 250000, markets: [boostMarket({ space: 1e6 })], spaces: [1e6] },
    { budget: 1e12, markets: [boostMarket({ space: 300 })], spaces: [300] },
    { budget: 5e5, markets: [
      boostMarket({ key: 'a', space: 500, stored: { Hardware: 1000 } }),
      boostMarket({ key: 'b', space: 800, stored: { 'AI Cores': 20 } }),
    ], spaces: [500, 800] },
  ];
  for (const { budget, markets, spaces } of cases) {
    const result = allocateBoostPurchases({ budget, markets });
    assert.ok(result.cost <= budget * (1 + 1e-9));
    markets.forEach((market, index) => {
      const qty = result.allocations[market.key];
      const used = market.materials.reduce((sum, material) => sum + (qty[material.name] || 0) * material.size, 0);
      assert.ok(used <= spaces[index] + 1e-6, `${market.key} used ${used} > ${spaces[index]}`);
    });
  }
});

test('boost warehouse headroom uses dynamic input/output buffers and minimum buffer', () => {
  const idle = boostWarehouseHeadroom({
    warehouse: { size: 1000, sizeUsed: 100 },
    boostMaterials: boostMaterials.slice(0, 1),
  });
  assert.equal(idle.bufferSpace, 100);
  assert.equal(idle.freeSpace, 800);
  assert.equal(idle.hardStop, false);

  const consuming = boostWarehouseHeadroom({
    warehouse: { size: 1000, sizeUsed: 100 },
    industry: { requiredMaterials: { Plants: 1 }, producedMaterials: ['Drugs'] },
    items: {
      Plants: { stored: 0, productionAmount: -200, actualSellAmount: 0 },
      Drugs: { stored: 0, productionAmount: 200, actualSellAmount: 200 },
    },
    materialData: { Plants: { size: 0.05 }, Drugs: { size: 0.02 } },
    cycleSeconds: 10, cycles: 2, minBufferFraction: 0.1,
  });
  assert.equal(consuming.bufferSpace, 200);
  assert.equal(consuming.capacity, 800);
  assert.equal(consuming.freeSpace, 700);

  const producing = boostWarehouseHeadroom({
    warehouse: { size: 1000, sizeUsed: 100 },
    industry: { producedMaterials: ['Drugs'] },
    items: { Drugs: { stored: 0, productionAmount: 300, actualSellAmount: 0 } },
    materialData: { Drugs: { size: 0.02 } },
    cycleSeconds: 10, cycles: 2, minBufferFraction: 0.1,
  });
  assert.equal(producing.bufferSpace, 120);
  assert.equal(producing.freeSpace, 780);

  const guarded = boostWarehouseHeadroom({
    warehouse: { size: 1000, sizeUsed: 950 },
    boostMaterials: boostMaterials.slice(0, 1),
  });
  assert.equal(guarded.hardStop, true);
  assert.equal(guarded.freeSpace, 0);
});
