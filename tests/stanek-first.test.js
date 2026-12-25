import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ensureStanekFirst, stanekFirstState, stanekGiftName} from '../stanek-first-policy.js';

function fixture(owned = [], installed = [], node = 14, sf13 = 1) {
  let accepted = 0;
  const ns = {
    getResetInfo: () => ({currentNode: node, ownedSF: {13: sf13}}),
    singularity: {
      getOwnedAugmentations: all => all ? owned : installed,
    },
    stanek: {acceptGift: () => { accepted++; return true; }},
  };
  return {ns, accepted: () => accepted};
}

test('Stanek is accepted before other augmentations and blocked when they already exist', () => {
  const ready = fixture([], []);
  assert.equal(stanekFirstState(ready.ns).canAccept, true);
  assert.equal(ensureStanekFirst(ready.ns).accepted, true);
  assert.equal(ready.accepted(), 1);

  const blocked = fixture(['The W1ngs of Icarus'], []);
  assert.equal(stanekFirstState(blocked.ns).canAccept, false);
  assert.equal(ensureStanekFirst(blocked.ns).accepted, undefined);
  assert.equal(blocked.accepted(), 0);

  const installed = fixture([stanekGiftName], [stanekGiftName]);
  assert.equal(stanekFirstState(installed.ns).installed, true);
  assert.equal(installed.accepted(), 0);
  assert.equal(fixture([], [], 8).ns && stanekFirstState(fixture([], [], 8).ns).canAccept, false);
});

test('Stanek access follows BitNode 13 as well as SF13 and faction-manager uses active access', () => {
  const bn13 = fixture([], [], 13, 0);
  assert.equal(stanekFirstState(bn13.ns).eligible, true);
  assert.equal(stanekFirstState(bn13.ns).canAccept, true);
  assert.equal(stanekFirstState(fixture([], [], 14, 0).ns).eligible, false);
  const bn8 = stanekFirstState(fixture([], [], 8, 1).ns);
  assert.equal(bn8.eligible, false);
  assert.match(bn8.reason, /BN8/);
  const factionManager = readFileSync(new URL('../faction-manager.js', import.meta.url), 'utf8');
  assert.match(factionManager, /options\.purchase && 13 in effectiveSourceFiles && stanekAccess\(resetInfo\)\.eligible/);
  assert.doesNotMatch(factionManager, /options\.purchase && 13 in ownedSourceFiles/);
});

// A challenge profile as autopilot writes it. The current BitNode started five seconds ago unless `age` says otherwise.
const nodeStart = Date.now() - 5000;
function challengeFixture(profile, {owned = [], installed = [], node = 13, age = 0} = {}) {
  const base = fixture(owned, installed, node);
  base.ns.getResetInfo = () => ({currentNode: node, ownedSF: {13: 3}, lastNodeReset: nodeStart - age});
  base.ns.read = file => file === 'tasks/achievement-profile.json' && profile ? JSON.stringify(profile) : '';
  base.ns.isRunning = () => false;
  return base;
}
const bn13Challenge = {nodeReset: nodeStart, node: 13, id: 'CHALLENGE_BN13', active: true, deniedActions: ['stanek']};

test('Stanek is refused for the whole BN13 challenge run', () => {
  const run = challengeFixture(bn13Challenge), state = ensureStanekFirst(run.ns);
  assert.equal(run.accepted(), 0);
  assert.equal(state.reserved, true);
  assert.equal(state.canAccept, false);
  assert.match(state.reason, /BN13 challenge/);
  assert.equal(ensureStanekFirst(challengeFixture(bn13Challenge, {owned: [stanekGiftName], installed: [stanekGiftName]}).ns).installed, true);
});

test('BN13 waits for this node\'s challenge decision, then accepts Stanek on a normal run', () => {
  const stale = {...bn13Challenge, nodeReset: 4, node: 14, deniedActions: ['go']};
  for (const profile of [stale, null]) {
    const fresh = challengeFixture(profile), waiting = ensureStanekFirst(fresh.ns);
    assert.equal(fresh.accepted(), 0, 'autopilot may still be starting');
    assert.equal(waiting.pending, true);
    // A challenge can only start in a node's first 45 seconds, so nothing is left to wait for.
    assert.equal(ensureStanekFirst(challengeFixture(profile, {age: 60000}).ns).accepted, true);
  }
  const normal = challengeFixture({nodeReset: nodeStart, active: false, deniedActions: []});
  assert.equal(ensureStanekFirst(normal.ns).accepted, true);
  const other = challengeFixture({...bn13Challenge, nodeReset: 4}, {node: 14});
  assert.equal(ensureStanekFirst(other.ns).accepted, true, 'other nodes never wait');
});

// Run the real gate out of each script, so a change to either caller is covered.
function runGate(file, start, end, scope) {
  const source = readFileSync(new URL(file, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const from = source.indexOf(start), to = source.indexOf(end, from);
  assert.ok(from >= 0 && to > from, `${file} gate not found`);
  const logs = [];
  const all = {...scope, ensureStanekFirst, log: (_ns, message) => { logs.push(message); }};
  const result = new Function(...Object.keys(all), source.slice(from, to) + '\nreturn "continued";')(...Object.values(all));
  return {continued: result === 'continued', logs};
}
const ascendGate = ns => runGate('../ascend.js', 'if (13 in dictSourceFiles', '// STEP 4', {ns, dictSourceFiles: {13: 3}, options: {}});
const factionGate = ns => runGate('../faction-manager.js', 'if (options.purchase && 13 in effectiveSourceFiles', 'if (options.purchase && purchaseableAugs)',
  {ns, options: {purchase: true}, effectiveSourceFiles: {13: 3}, stanekAccess: () => ({eligible: true}), resetInfo: {}, ownedAugmentations: [], staneksGift: stanekGiftName, printToTerminal: false});

test('augmentation purchases and installs continue without Stanek during the challenge', () => {
  for (const gate of [ascendGate, factionGate]) {
    const run = gate(challengeFixture(bn13Challenge).ns);
    assert.equal(run.continued, true);
    assert.doesNotMatch(run.logs.join('\n'), /permanently blocked|aborted/);
    const waiting = gate(challengeFixture({...bn13Challenge, nodeReset: 4}).ns);
    assert.equal(waiting.continued, false, 'an undecided run must not install or buy a blocking augmentation');
  }
});
