import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as workerDeps from '../worker-dependency-policy.js';
import {apiReferences, estimateRam} from '../scripts/audit-core.js';

const surface = JSON.parse(readFileSync(new URL('../scripts/api-surface.json', import.meta.url), 'utf8'));
const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const scripts = {hack: 'Remote/hack-target.js', grow: 'Remote/grow-target.js', weak: 'Remote/weak-target.js'};

function staticWorkerRam(worker) {
  const refs = new Set();
  for (const file of [worker, ...workerDeps.relativeWorkerDependencies(worker, read)])
    for (const ref of apiReferences(file, read(file)).references) refs.add(ref);
  return estimateRam(refs, surface, 3).ram;
}

test('HGW worker RAM fallbacks match computed static RAM including imported modules', () => {
  const computed = Object.fromEntries(Object.entries(scripts).map(([key, file]) => [key, staticWorkerRam(file)]));
  assert.deepEqual(computed, {hack: 1.85, grow: 1.9, weak: 1.9});
  const fallbacks = workerDeps.WORKER_RAM_FALLBACKS;
  for (const key of Object.keys(computed)) assert.equal(fallbacks?.[key], computed[key], key);
});

test('hackingWorkerRam prefers ns.getScriptRam and falls back to the pinned constants', () => {
  const get = workerDeps.hackingWorkerRam ?? (() => ({}));
  assert.deepEqual(get({getScriptRam: file => file.endsWith('/hack-target.js') ? 2.1 : file.endsWith('/grow-target.js') ? 2.2 : 2.3}),
    {hack: 2.1, grow: 2.2, weak: 2.3});
  assert.deepEqual(get({getScriptRam: () => 0}), {hack: 1.85, grow: 1.9, weak: 1.9});
  assert.deepEqual(get({getScriptRam: () => { throw Error('missing'); }}), {hack: 1.85, grow: 1.9, weak: 1.9});
  assert.deepEqual(get({}), {hack: 1.85, grow: 1.9, weak: 1.9});
});

test('analyze-hack derives worker RAM from the game instead of stale hard-coded values', () => {
  const src = read('analyze-hack.js');
  assert.match(src, /hackingWorkerRam\(ns\)/);
  assert.doesNotMatch(src, /1\.75|1\.7/);
});

test('hash-spending-policy server boost batch RAM uses live script RAM with pinned fallbacks', () => {
  const src = read('hash-spending-policy.js');
  assert.match(src, /ns\.getScriptRam\(file\)/);
  for (const [file, expected] of [['/Remote/hack-target.js', 1.85], ['/Remote/grow-target.js', 1.9], ['/Remote/weak-target.js', 1.9]])
    assert.ok(src.includes(`workerRam('${file}',${expected})`), file);
  assert.doesNotMatch(src, /batchRam=hack\*1\.7\+\(grow\+weak1\+weak2\)\*1\.75/);
});

test('daemon advanced XP recovery RAM uses the live tool cost', () => {
  const daemon = read('daemon.js');
  assert.doesNotMatch(daemon, /1\.75 \/ expTool\.cost/);
  assert.match(daemon, /recoveryTool\.cost \/ expTool\.cost/);
});
