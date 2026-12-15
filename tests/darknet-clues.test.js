import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

async function loadClues() {
  try { return await import('../darknet-clues.js'); }
  catch { return null; }
}
const source = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');

test('parsers match the exact clue templates written by the game', async () => {
  const clues = await loadClues();
  assert.ok(clues, 'darknet-clues.js must export the pure clue parser');

  // effects.ts:149-156 (15 entries joined with ", ").
  const dictionary = ['123456', 'password', '12345678', 'qwerty', '123456789', '12345', '1234', '111111', '1234567', 'dragon', '123123', 'baseball', 'abc123', 'football', 'monkey'];
  const common = clues.parseClueText(`Some common passwords include ${dictionary.join(', ')}`);
  assert.deepEqual(common.common, dictionary);

  // effects.ts:168 (neighbouring server password without a name).
  assert.deepEqual(clues.parseClueText('Remember this password: hunter2').unnamed, ['hunter2']);

  // effects.ts:179 (named nearby server password).
  assert.deepEqual(clues.parseClueText('Server: omega-node Password: "s3cret"').named, [{host: 'omega-node', password: 's3cret'}]);

  // effects.ts:199 (named 2-char hint).
  assert.deepEqual(clues.parseClueText('The password for omega-node contains a and Z').hints, [{host: 'omega-node', chars: ['a', 'Z']}]);

  // packetSniffing.ts:167,215 (named password from a connection log).
  assert.deepEqual(clues.parseClueText('Connecting to linked-node:pw42 ...').named, [{host: 'linked-node', password: 'pw42'}]);

  // packetSniffing.ts:191,52 (unnamed password).
  assert.deepEqual(clues.parseClueText('--pw99--').unnamed, ['pw99']);

  // packetSniffing.ts:211 (current server passcode; named when the log host is known).
  assert.deepEqual(clues.parseClueText('Logging in with passcode: abc ...', {host: 'target'}).named, [{host: 'target', password: 'abc'}]);
  assert.deepEqual(clues.parseClueText('Logging in with passcode: abc ...').unnamed, ['abc']);

  // packetSniffing.ts:66-73 (generic 2-char log hints).
  for (const text of [
    "There's definitely a x and a Y...",
    'I can see a x and a Y.',
    'I must use x & Y!',
    'Did it have a x and a Y?',
    'Note to self: x and Y are important.',
    'I think x with Y is key.',
    "I need to remember x 'n Y.",
    'Theres a x, and maybe a Y...',
  ]) assert.deepEqual(clues.parseClueText(text, {host: 'target'}).hints, [{host: 'target', chars: ['x', 'Y']}], text);
  assert.deepEqual(clues.parseClueText('The password for omega-node contains 7 and 9').hints, [{host: 'omega-node', chars: ['7', '9']}]);
  assert.deepEqual(clues.parseClueText("There's definitely nothing in that password...").hints, []);

  // Heartbleed returns JSON strings and plain objects as well as raw text.
  assert.deepEqual(clues.parseLogClues([
    JSON.stringify({message: 'Connecting to linked-node:pw42 ...'}),
    {message: 'Logging in with passcode: abc ...'},
  ], {host: 'target'}).named, [
    {host: 'linked-node', password: 'pw42'},
    {host: 'target', password: 'abc'},
  ]);
});

test('unnamed/common clues match locked neighbours and 2-char hints filter candidates', async () => {
  const clues = await loadClues();
  assert.ok(clues, 'darknet-clues.js must export the pure clue parser');
  const parsed = clues.mergeClues(clues.emptyClues(), {
    unnamed: ['cat', 'abcd', '123'],
    common: ['dog', 'cart', 'bird'],
    hints: [{host: 'target', chars: ['c', 't']}],
  });
  const details = {passwordLength: 3, passwordFormat: 'alphabetic'};
  assert.deepEqual(clues.clueCandidatePasswords(parsed, details, 'target'), ['cat']);
  assert.deepEqual(clues.clueCandidatePasswords(parsed, {...details, passwordFormat: 'numeric'}, 'target'), []);
  assert.deepEqual(clues.filterClueCandidates(['cat', 'dog', 'cart', 'ab'], parsed, 'target'), ['cat', 'cart']);
  assert.deepEqual(clues.filterClueCandidates(['dog', 'ab'], parsed, 'other'), ['dog', 'ab']);
  assert.equal(clues.matchesCharHint('aa', ['a', 'a']), true);
  assert.equal(clues.matchesCharHint('a', ['a', 'a']), false);
});

test('scout and manager import clues, harvest files/logs, save named passwords and deploy the module', async () => {
  const policy = await import('../darknet-crack-policy.js');
  assert.ok(policy.DARKNET_CODE_FILES.includes('darknet-clues.js'));
  const node = source('darknet-node.js'), manager = source('darknet-manager.js');
  for (const file of [node, manager]) {
    assert.match(file, /from '\.\/darknet-clues\.js'/);
    assert.match(file, /clueCandidatePasswords\(clueState/);
    assert.match(file, /filterClueCandidates\(/);
    assert.match(file, /mergeAndSaveClues|harvestNamedClues/);
    assert.match(file, /\.data\.txt/);
  }
  assert.match(node, /harvestClueLogs\(host,result\.logs\)/);
  assert.match(node, /credentials\.save\(row\.host, row\.password\)/);
  assert.match(node, /clues: clueState/);
  assert.match(manager, /parseLogClues\(logs, \{ host \}\)/);
  assert.match(manager, /mergeAndSaveClues\(report\.clues\)/);
});

test('scout harvests a clue file, saves the named password, uses 2-char hints and backs off on 408', async () => {
  const {main: scout} = await import('../darknet-node.js');
  const files = new Map([
    ['secrets.data.txt', 'Server: target Password: "cat"'],
    ['key.data.txt', 'The password for target contains c and t'],
  ]);
  const guesses = [], sleeps = [], messages = [];
  const stop = Error('stop');
  const ns = {
    pid: 7, getHostname: () => 'origin', disableLog() {},
    read: f => files.get(f) || '', write: async (f, v) => files.set(f, v), rm: async f => files.delete(f),
    ls: (_h, p = '') => [...files.keys()].filter(f => f.includes(p)),
    fileExists: f => files.has(f),
    scp: async () => true,
    isRunning: () => true, ps: () => [], hasRootAccess: () => true, serverExists: () => true,
    getServerMaxRam: () => 16, getServerUsedRam: () => 16, getScriptRam: () => 0,
    getPlayer: () => ({skills: {charisma: 10000}}),
    print: s => messages.push(String(s)),
    sleep: async ms => { sleeps.push(ms); if (ms === 15_000) throw stop; },
    dnet: {
      probe: () => ['target'],
      getServerDetails: h => h === 'target'
        ? {modelId: 'unknown', passwordLength: 3, passwordFormat: 'alphabetic', data: '', blockedRam: 0, hasSession: false, requiredCharismaSkill: 0, isStationary: true}
        : {depth: 0, difficulty: 0},
      getStasisLinkedServers: () => [], getStasisLinkLimit: () => 0, getServerRequiredCharismaLevel: () => 0,
      getDarknetInstability: () => ({authenticationTimeoutChance: 0.5, authenticationDurationMultiplier: 1.2}),
      authenticate: async (host, password) => {
        guesses.push([host, password]);
        return guesses.length === 1 ? {success: false, code: 408} : {success: true, code: 200};
      },
    },
  };
  await assert.rejects(scout(ns), error => error === stop);
  assert.equal(messages.some(line => /TypeError|ReferenceError/.test(line)), false, messages.join('\n'));
  assert.ok(guesses.some(([host, password]) => host === 'target' && password === 'cat'), JSON.stringify(guesses));
  assert.ok(sleeps.some(ms => ms > 0 && ms < 15_000), 'instability backoff sleep expected: ' + JSON.stringify(sleeps));
  const survey = JSON.parse(files.get('tasks/dnet-survey-origin.json'));
  assert.ok(survey.clues.named.some(row => row.host === 'target' && row.password === 'cat'));
  const report = JSON.parse(files.get('tasks/credentials-report-origin.json'));
  assert.ok(report.entries.some(([host, password]) => host === 'target' && password === 'cat'));
});

test('scout uses unnamed and common clues only when length, format and 2-char hints match', async () => {
  const {main: scout} = await import('../darknet-node.js');
  const files = new Map([
    ['secrets.data.txt', '--cat--'],
    ['password.data.txt', 'Some common passwords include dog, cart, bird'],
    ['key.data.txt', 'The password for target contains c and t'],
  ]);
  const guesses = [], messages = [], stop = Error('stop');
  const ns = {
    pid: 7, getHostname: () => 'origin', disableLog() {},
    read: f => files.get(f) || '', write: async (f, v) => files.set(f, v), rm: async f => files.delete(f),
    ls: (_h, p = '') => [...files.keys()].filter(f => f.includes(p)),
    fileExists: f => files.has(f), scp: async () => true, isRunning: () => true, ps: () => [],
    hasRootAccess: () => true, serverExists: () => true,
    getServerMaxRam: () => 16, getServerUsedRam: () => 16, getScriptRam: () => 0,
    getPlayer: () => ({skills: {charisma: 10000}}), print: s => messages.push(String(s)),
    sleep: async () => { throw stop; },
    dnet: {
      probe: () => ['target'],
      getServerDetails: h => h === 'target'
        ? {modelId: 'unknown', passwordLength: 3, passwordFormat: 'alphabetic', data: '', blockedRam: 0, hasSession: false, requiredCharismaSkill: 0, isStationary: true}
        : {depth: 0, difficulty: 0},
      getStasisLinkedServers: () => [], getStasisLinkLimit: () => 0, getServerRequiredCharismaLevel: () => 0,
      authenticate: async (host, password) => { guesses.push([host, password]); return {success: true, code: 200}; },
    },
  };
  await assert.rejects(scout(ns), error => error === stop);
  assert.equal(messages.some(line => /TypeError|ReferenceError/.test(line)), false, messages.join('\n'));
  assert.deepEqual(guesses, [['target', 'cat']]);
});
