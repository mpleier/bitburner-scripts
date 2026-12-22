import test from 'node:test';
import assert from 'node:assert/strict';
import {main} from '../install-after-darknet-cache.js';

const receiptFile = 'tasks/dnet-cache-rewards-maze.json', minute = 60_000;

function game() {
  const files = new Map(), launches = [], alive = new Set();
  const reset = {lastNodeReset: 1, lastAugReset: 2};
  files.set(receiptFile, JSON.stringify({host: 'maze', at: 5, modelId: '(The Labyrinth)', nodeReset: 1, augReset: 2, totals: {augmentations: 1}}));
  const ns = {args: [], getResetInfo: () => reset, print() {}, ls: () => [receiptFile], read: file => files.get(file) || '',
    write: (file, text) => { files.set(file, text); }, ps: () => [...alive].map(pid => ({pid, filename: 'ascend.js', args: ['--install-augmentations', true]})),
    run: () => { launches.push(Date.now()); alive.add(launches.length); return launches.length; }, dnet: {}};
  return {ns, reset, launches, alive, files};
}

test('a refused install is requested again with a growing delay', async t => {
  t.mock.timers.enable({apis: ['Date'], now: 1_000_000});
  const {ns, launches, alive, files} = game();
  await main(ns);
  assert.equal(launches.length, 1);
  t.mock.timers.tick(11 * minute);
  await main(ns);
  assert.equal(launches.length, 1, 'the first request is still running');
  alive.clear();
  await main(ns);
  assert.equal(launches.length, 2);
  files.set(receiptFile, files.get(receiptFile).replace('"at":5', '"at":6')); // another cache does not reset the delay
  alive.clear();
  t.mock.timers.tick(11 * minute);
  await main(ns);
  assert.equal(launches.length, 2, 'the second refusal waits twice as long');
  t.mock.timers.tick(10 * minute);
  await main(ns);
  assert.equal(launches.length, 3);
});

test('a completed install is never requested again', async t => {
  t.mock.timers.enable({apis: ['Date'], now: 1_000_000});
  const {ns, reset, launches, alive} = game();
  await main(ns);
  alive.clear(); reset.lastAugReset = 1_000_500;
  t.mock.timers.tick(600 * minute);
  await main(ns);
  assert.equal(launches.length, 1);
});
