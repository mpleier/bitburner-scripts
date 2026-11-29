import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {sweepExpiredPauses} from '../automation-control.js';

const fake = entries => {
 const files = new Map(entries);
 return {files, ls: (host, prefix) => [...files.keys()].filter(f => f.startsWith(prefix)), read: f => files.get(f) ?? '', rm: f => files.delete(f)};
};
const scope = (nodeReset, augReset) => JSON.stringify({at: 1, nodeReset, augReset});

test('expired scoped pauses are removed; current and bare operator pauses stay', () => {
 const ns = fake([
  ['remote-control/paused/old.js.txt', 'true'], ['remote-control/paused/old.js.scope.json', scope(1, 2)],
  ['remote-control/paused/aug.js.txt', 'true'], ['remote-control/paused/aug.js.scope.json', scope(10, 2)],
  ['remote-control/paused/now.js.txt', 'true'], ['remote-control/paused/now.js.scope.json', scope(10, 20)],
  ['remote-control/paused/bare.js.txt', 'true']]);
 assert.deepEqual(sweepExpiredPauses(ns, {lastNodeReset: 10, lastAugReset: 20}).sort(), ['remote-control/paused/aug.js.txt', 'remote-control/paused/old.js.txt']);
 assert.deepEqual([...ns.files.keys()].sort(), ['remote-control/paused/bare.js.txt', 'remote-control/paused/now.js.scope.json', 'remote-control/paused/now.js.txt']);
});

test('unknown reset information removes nothing', () => {
 const ns = fake([['remote-control/paused/old.js.txt', 'true'], ['remote-control/paused/old.js.scope.json', scope(1, 2)]]);
 assert.deepEqual(sweepExpiredPauses(ns, null), []);
 assert.equal(ns.files.size, 2);
});

test('bootstrap-start sweeps every pass; full-path ram-manager readers also check the basename flag', () => {
 assert.match(readFileSync(new URL('../bootstrap-start.js', import.meta.url), 'utf8'), /const removed=sweepExpiredPauses\(ns\);/);
 assert.match(readFileSync(new URL('../manager-capacity-policy.js', import.meta.url), 'utf8'), /script\.split\('\/'\)\.pop\(\)\+'\.txt'\]\.some/);
 assert.match(readFileSync(new URL('../casino-bootstrap-policy.js', import.meta.url), 'utf8'), /\['Tasks\/ram-manager\.js','ram-manager\.js'\]\.some/);
});
