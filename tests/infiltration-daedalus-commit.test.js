import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {infiltrationYieldsToRedPill} from '../red-pill-policy.js';

test('infiltration yields while a Daedalus commitment still needs combat training', () => {
 // 2026-11-29: commit stage, 1,491 of 1,500 agility, infiltration held the activity lock continuously.
 assert.equal(infiltrationYieldsToRedPill({active: true, stage: 'commit', entryEtaMs: 6 * 60000}), true);
 assert.equal(infiltrationYieldsToRedPill({active: true, stage: 'commit', entryEtaMs: null}), true, 'unknown training time still needs the slot');
 assert.equal(infiltrationYieldsToRedPill({active: true, stage: 'commit', entryEtaMs: 0}), false, 'stats met: only cash is pending');
});

test('existing holds are unchanged and inactive or other stages never yield', () => {
 for (const stage of ['buy', 'install', 'favor-reset']) assert.equal(infiltrationYieldsToRedPill({active: true, stage}), true);
 for (const stage of ['join', 'prepare', 'reputation', 'fund', 'fund-and-work', 'installed']) assert.equal(infiltrationYieldsToRedPill({active: stage !== 'prepare', stage}), false);
 assert.equal(infiltrationYieldsToRedPill(null), false);
 assert.equal(infiltrationYieldsToRedPill({active: false, stage: 'commit', entryEtaMs: 1}), false);
});

test('infiltration-manager asks the policy before choosing a target', () => {
 const s = readFileSync(new URL('../infiltration-manager.js', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
 const hold = s.indexOf("if(infiltrationYieldsToRedPill(pill)){result.status=pill.stage==='commit'?'waiting-for-daedalus-training':'waiting-for-red-pill';continue;}");
 assert.ok(hold > 0); assert.ok(hold < s.indexOf('target = chooseInfiltration('));
 assert.ok(!s.includes("['buy','install','favor-reset'].includes(pill.stage)"), 'the old inline list is gone');
});
