import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {growthShareIssue} from '../corporation-lifecycle.js';

test('growth issues never take ownership below the stricter configured floor', () => {
  const info = {public: true, issueNewSharesCooldown: 0, numShares: 550e6, totalShares: 1e9, sharePrice: 10};
  assert.equal(growthShareIssue(info, {minOwnership: 0.05}), 200e6);
  const issue = growthShareIssue(info, {minOwnership: Math.max(0.05, 0.5)});
  assert.equal(issue, 100e6);
  assert.ok(info.numShares / (info.totalShares + issue) >= 0.5);
  const atFloor = {public: true, issueNewSharesCooldown: 0, numShares: 500e6, totalShares: 1e9, sharePrice: 10};
  assert.equal(growthShareIssue(atFloor, {minOwnership: Math.max(0.05, 0.5)}), 0);
  assert.equal(growthShareIssue(info, {minOwnership: Math.max(0.05, 0.05)}), 200e6);
});

test('the manager combines the issue and ownership floors', () => {
  const source = readFileSync(new URL('../corporation-manager.js', import.meta.url), 'utf8');
  assert.match(source, /const issueMinOwnership=Math\.max\(Number\(options\['issue-min-ownership'\]\),minOwnership\);/);
  assert.match(source, /growthShareIssue\(info,\{minOwnership:issueMinOwnership,growth:/);
});
