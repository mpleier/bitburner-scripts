import test from 'node:test';
import assert from 'node:assert/strict';
import { expandSleeves } from '../sleeve-expansion.js';

function memoryCost(memory, amount = 1) {
  let total = 0;
  for (let i = 0; i < amount; i++) total += 1e12 * Math.pow(1.02, memory - 1 + i);
  return total;
}
function fixture(memories, money) {
  const sleeves = memories.map(memory => ({ memory }));
  const calls = [];
  return {
    sleeves, calls,
    ns: {
      getResetInfo: () => ({ currentNode: 10, ownedSF: { 10: 0 } }),
      read: () => '', getPlayer: () => ({ money }),
      sleeve: {
        getNumSleeves: () => sleeves.length,
        getSleeve: i => sleeves[i],
        getSleeveCost: () => Infinity,
        purchaseSleeve: () => {},
        getMemoryUpgradeCost: (i, amount) => { calls.push([i, amount, sleeves[i].memory]); return memoryCost(sleeves[i].memory, amount); },
        upgradeMemory: (i, amount) => { sleeves[i].memory += amount; money -= memoryCost(sleeves[i].memory - amount, amount); },
      },
    },
    money: () => money,
  };
}

test('BN10 sleeve memory buys one globally cheapest marginal step at a time', () => {
  const budget = memoryCost(25) + memoryCost(26) + memoryCost(27);
  const f = fixture([25, 90], budget);
  const result = expandSleeves(f.ns, 1);
  assert.equal(result.upgraded, 3);
  assert.equal(f.sleeves[0].memory, 28);
  assert.equal(f.sleeves[1].memory, 90);
  assert.ok(Math.abs(result.remaining) < 1);
  assert.ok(f.calls.every(([, amount]) => amount === 1));
});

test('BN10 sleeve memory skips levels below 25 because max(25, memory) is the reset sync', () => {
  const low = fixture([24], 1e30);
  const skipped = expandSleeves(low.ns, 1);
  assert.equal(skipped.upgraded, 0);
  assert.equal(low.sleeves[0].memory, 24);
  assert.equal(skipped.nextMemoryCost, null);
  const atFloor = fixture([25], memoryCost(25));
  const upgraded = expandSleeves(atFloor.ns, 1);
  assert.equal(upgraded.upgraded, 1);
  assert.equal(atFloor.sleeves[0].memory, 26);
});
