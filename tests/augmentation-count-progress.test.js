import test from 'node:test';
import assert from 'node:assert/strict';
import {progressionSpeed} from '../progression-speed-policy.js';

const now = 1e7, augReset = 1;
const progress = (installedCount, ready, requiredCount = 30) => progressionSpeed({snapshot: {at: now, augReset, worth: 1e6, installedCount, requiredCount,
 ready: ready.map(name => ({name, stats: {}})), targets: [], reputation: {}}, now, augReset, elapsed: now, homeRam: 1024}).countProgress;
const augs = n => Array.from({length: n}, (_, i) => 'Aug ' + i);

test('a small basket far from the count requirement is not a milestone (BN6: 6 installed, 3 ready)', () => {
 assert.equal(progress(6, augs(3)), false);
 assert.equal(progress(6, [...augs(5), 'NeuroFlux Governor']), false);
});

test('a quarter of the remaining count, or the last few, still counts as progress', () => {
 assert.equal(progress(6, augs(6)), true);
 assert.equal(progress(27, augs(1)), true);
 assert.equal(progress(30, augs(10)), false);
});
