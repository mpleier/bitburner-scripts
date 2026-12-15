import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const source = readFileSync(new URL('../autopilot.js', import.meta.url), 'utf8');
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

function installGate(delay) {
  const start = source.indexOf('if(totalCost===0&&pendingAugInclNfCount>0)totalCost=1;');
  const end = source.indexOf('if (reservedPurchase < totalCost) {', start);
  assert.ok(start > 0 && end > start, 'install plan gate block is missing');
  const snippet = source.slice(start, end);
  const writes = [];
  const ns = {
    pid: 42,
    write: async (file, text) => {
      writes.push({file, at: Date.now(), plan: file === 'tasks/augmentation-reset-plan.json' ? JSON.parse(text) : null});
    },
  };
  const run = new AsyncFunction('ns', 'player', 'facman', 'speed', 'shouldDelayInstall', 'resetInfo',
    'totalCost', 'pendingAugInclNfCount', 'reservedPurchase', snippet);
  return run(ns, {}, {}, {}, async () => delay, {lastAugReset: 9}, 5, 0, 0).then(result => ({writes, result}));
}

test('a delayed augmentation install publishes pending:false instead of blocking charisma training', async () => {
  const {writes, result} = await installGate(true);
  assert.equal(result, 0);
  assert.deepEqual(writes.filter(w => w.file === 'tasks/augmentation-reset-plan.json').map(w => w.plan.pending), [false]);
});

test('a non-delayed install still publishes pending:true during its countdown', async () => {
  const {writes} = await installGate(false);
  assert.deepEqual(writes.filter(w => w.file === 'tasks/augmentation-reset-plan.json').map(w => w.plan.pending), [true]);
});
