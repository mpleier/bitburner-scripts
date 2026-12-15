import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {appendGoReplay} from '../go-replay-policy.js';
import {goBoardObservation} from '../go-policy.js';
import bbApi from '../scripts/bb-api-client.cjs';
import {parseGoReplayCorpus,queryGoReplay} from '../scripts/go-replay-source.js';
import progressPanel from '../scripts/progress-panel.cjs';

const scriptPath = (name) => fileURLToPath(new URL(`../scripts/${name}`, import.meta.url));

function listen(handler) {
  return new Promise((resolve) => {
    const server = createServer(handler);
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}
function close(server) {
  return new Promise((resolve) => { server.closeAllConnections?.(); server.close(() => resolve()); });
}
function reply(response, status, body) {
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(JSON.stringify(body));
}
function runNode(args, { env = {}, cwd } = {}) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, args, { cwd, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('close', (status) => resolve({ status, stdout, stderr }));
  });
}
function rpcServer(routes, calls = []) {
  return listen((request, response) => {
    if (request.method === 'GET' && request.url === '/health') return reply(response, 200, { connected: true });
    if (request.method === 'POST' && request.url === '/rpc') {
      let raw = '';
      request.on('data', (chunk) => { raw += chunk; });
      request.on('end', () => {
        const body = JSON.parse(raw);
        calls.push(body);
        const result = routes(body);
        if (result && result.error) return reply(response, result.status || 502, { error: result.error });
        return reply(response, 200, { result });
      });
      return;
    }
    reply(response, 404, { error: 'not found' });
  });
}
function replayFixture() {
  const rows = Array.from({ length: 5 }, () => Array(5).fill('.'));
  rows[0][0] = 'X';
  const board = rows.map((row) => row.join(''));
  const valid = board.map((row) => [...row].map((cell) => cell === '.'));
  valid[4][4] = false;
  const sample = { board, valid, opponent: 'Tetrads', game: { currentPlayer: 'Black' }, observation: goBoardObservation(board, 'Tetrads', []) };
  const reset = { lastNodeReset: 1000, lastAugReset: 2000 };
  return { corpus: appendGoReplay(null, sample, reset, 1000000), reset };
}

test('go replay parser returns ready, waiting and stale states with explicit errors', () => {
  const { corpus, reset } = replayFixture();
  const markers = { nodeReset: reset.lastNodeReset, augReset: reset.lastAugReset };
  const raw = JSON.stringify(corpus);
  assert.deepEqual(parseGoReplayCorpus('', markers, 2000000), { state: 'waiting' });
  assert.deepEqual(parseGoReplayCorpus(raw, markers, 2000000), { state: 'ready', replay: corpus });
  assert.deepEqual(parseGoReplayCorpus(raw, { ...markers, nodeReset: 1 }, 2000000), { state: 'stale' });
  assert.deepEqual(parseGoReplayCorpus(raw, { ...markers, augReset: 1 }, 2000000), { state: 'stale' });
  assert.deepEqual(parseGoReplayCorpus(raw, markers, 1), { state: 'stale' });
  assert.throws(() => parseGoReplayCorpus('x'.repeat(60001), markers), /exceeds limit/);
  assert.throws(() => parseGoReplayCorpus('{}', markers), /Invalid Go replay corpus/);
  assert.throws(() => parseGoReplayCorpus(raw, {}), /nodeReset\/augReset/);
});

test('go replay query reads tasks/go-replay.json and tasks/automation-status.json through /rpc', async () => {
  const { corpus, reset } = replayFixture();
  const calls = [];
  const { server, port } = await rpcServer((body) => {
    assert.equal(body.method, 'getFile');
    if (body.params.filename === 'tasks/go-replay.json') return JSON.stringify(corpus);
    if (body.params.filename === 'tasks/automation-status.json') return JSON.stringify({ nodeReset: reset.lastNodeReset, augReset: reset.lastAugReset });
    return { error: 'unexpected file' };
  }, calls);
  try {
    const client = bbApi.createClient({ env: { BB_CTRL_PORT: String(port) } });
    const result = await queryGoReplay(client, { now: 2000000 });
    assert.equal(result.state, 'ready');
    assert.deepEqual(result.replay, corpus);
    assert.deepEqual(calls.map((call) => call.params.filename), ['tasks/go-replay.json', 'tasks/automation-status.json']);
  } finally {
    await close(server);
  }
});

test('go replay query maps a missing corpus file to waiting and preserves other rpc errors', async () => {
  const { server, port } = await rpcServer((body) => {
    if (body.params.filename === 'tasks/go-replay.json') return { error: 'File does not exist. Filename: tasks/go-replay.json' };
    return { error: 'unexpected' };
  });
  try {
    const client = bbApi.createClient({ env: { BB_CTRL_PORT: String(port) } });
    assert.deepEqual(await queryGoReplay(client), { state: 'waiting' });
  } finally {
    await close(server);
  }
  const failing = await rpcServer(() => ({ error: 'connection dropped' }));
  try {
    const client = bbApi.createClient({ env: { BB_CTRL_PORT: String(failing.port) } });
    await assert.rejects(queryGoReplay(client), /connection dropped/);
  } finally {
    await close(failing.server);
  }
});

test('benchmark-go-replay CLI fetches the live corpus through bb-api and saves it', async () => {
  const { corpus, reset } = replayFixture();
  const calls = [];
  const { server, port } = await rpcServer((body) => {
    if (body.method === 'getFile' && body.params.filename === 'tasks/go-replay.json') return JSON.stringify(corpus);
    if (body.method === 'getFile' && body.params.filename === 'tasks/automation-status.json') return JSON.stringify({ nodeReset: reset.lastNodeReset, augReset: reset.lastAugReset });
    return { error: 'unexpected request' };
  }, calls);
  const directory = mkdtempSync(join(tmpdir(), 'go-replay-bridge-'));
  try {
    const saved = join(directory, 'saved.json');
    const run = await runNode([scriptPath('benchmark-go-replay.js'), '--save', saved], { env: { BB_CTRL_PORT: String(port) }, cwd: directory });
    assert.equal(run.status, 0, run.stderr);
    const report = JSON.parse(run.stdout);
    assert.equal(report.samples, 1);
    assert.equal(report.cases[0].identical, true);
    assert.deepEqual(JSON.parse(readFileSync(saved, 'utf8')), corpus);
    assert.deepEqual(calls.map((call) => call.params.filename), ['tasks/go-replay.json', 'tasks/automation-status.json']);
  } finally {
    await close(server);
    rmSync(directory, { recursive: true, force: true });
  }
});

test('check-native uses bb-api getFileNames/calculateRam and reports missing scripts', async () => {
  const calls = [];
  const { server, port } = await rpcServer((body) => {
    if (body.method === 'getFileNames') return ['daemon.js', 'helpers.js'];
    if (body.method === 'calculateRam') return body.params.filename === 'daemon.js' ? 69.2 : 1;
    return { error: 'unexpected method' };
  }, calls);
  try {
    const run = await runNode([scriptPath('check-native.js'), 'daemon.js'], { env: { BB_CTRL_PORT: String(port) } });
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /Native RAM preflight passed for 1 managed entrypoints/);
    assert.deepEqual(calls.map((call) => call.method), ['getFileNames', 'calculateRam']);
    const missing = await runNode([scriptPath('check-native.js'), 'stats.js'], { env: { BB_CTRL_PORT: String(port) } });
    assert.equal(missing.status, 1);
    assert.match(missing.stderr, /stats\.js: missing/);
    const invalid = await runNode([scriptPath('check-native.js'), 'not-managed.js'], { env: { BB_CTRL_PORT: String(port) } });
    assert.equal(invalid.status, 1);
    assert.match(invalid.stderr, /Choose managed entrypoints/);
  } finally {
    await close(server);
  }
});

test('check-native restores Source-File budget checks from /Temp/ns-getResetInfo.txt and fails clearly when missing or unparsable', async () => {
  const calls = [];
  let resetPayload = '';
  const { server, port } = await rpcServer((body) => {
    if (body.method === 'getFileNames') return ['host-manager.js'];
    if (body.method === 'calculateRam') return 6.25;
    if (body.method === 'getFile' && body.params.filename === '/Temp/ns-getResetInfo.txt') return resetPayload;
    return { error: 'unexpected request' };
  }, calls);
  try {
    const validPayloads = [
      JSON.stringify({ currentNode: 8, ownedSF: [[4, 3]] }),
      JSON.stringify({ currentNode: 8, ownedSF: { 4: 3 } }),
      JSON.stringify({ currentNode: 8, ownedSF: { $type: 'Map', $value: [[4, 3]] }, bitNodeOptions: { sourceFileOverrides: { $type: 'Map', $value: [] } } }),
      JSON.stringify({ currentNode: 4, ownedSF: {}, bitNodeOptions: { sourceFileOverrides: { 4: 3 } } }),
    ];
    for (const payload of validPayloads) {
      resetPayload = payload;
      const before = calls.length;
      const run = await runNode([scriptPath('check-native.js'), 'host-manager.js'], { env: { BB_CTRL_PORT: String(port) } });
      assert.equal(run.status, 0, run.stderr);
      assert.match(run.stdout, /host-manager\.js: parent \+ worker .* GB \(ready\)/);
      assert.ok(calls.slice(before).some((call) => call.method === 'getFile' && call.params.filename === '/Temp/ns-getResetInfo.txt'));
    }
    resetPayload = { error: 'File does not exist. Filename: /Temp/ns-getResetInfo.txt', status: 502 };
    const missing = await runNode([scriptPath('check-native.js'), 'host-manager.js'], { env: { BB_CTRL_PORT: String(port) } });
    assert.equal(missing.status, 1);
    assert.match(missing.stderr, /Cannot verify active Source File levels/);
    assert.match(missing.stderr, /ns-getResetInfo\.txt/);
    resetPayload = 'not json';
    const malformed = await runNode([scriptPath('check-native.js'), 'host-manager.js'], { env: { BB_CTRL_PORT: String(port) } });
    assert.equal(malformed.status, 1);
    assert.match(malformed.stderr, /Cannot verify active Source File levels/);
  } finally {
    await close(server);
  }
});

test('progress-panel collectData maps the status snapshot and tasks files to the old query shape', async () => {
  const calls = [];
  const snapshot = {
    at: 10, bitnode: '8',
    player: { money: 1000, skills: { hacking: 10, strength: 1, defense: 2, dexterity: 3 }, city: 'Aevum', karma: 5 },
    income: { total: 100, hacking: 50, casino: 50 },
    home: { max: 128, used: 64 },
    ps: [{ pid: 1, filename: 'daemon.js', threads: 2 }],
  };
  const files = {
    '/api/status.txt': JSON.stringify(snapshot),
    'tasks/intelligence-progress.json': JSON.stringify({ xp: 1000 }),
    'tasks/automation-status.json': JSON.stringify({
      nodeReset: 111, augReset: 222, bitNodePriority: { currentNode: 8 },
      managers: [{ script: 'autopilot.js', state: 'running' }, { script: 'go.js', state: 'would-start' }],
    }),
    'tasks/dashboard.json': JSON.stringify({
      at: 55,
      hashPurchases: { hashes: 7, purchases: 3 },
      diagnostics: {
        detailAt: 44,
        trackedProcesses: 3,
        logs: [{ script: 'autopilot.js', pid: 9, at: 50, lines: ['Can currently get: 2 of 5 remaining augmentations'] }],
        warnings: [{ script: 'autopilot.js', pid: 9, at: 51, lastSeenAt: 52, confirmedOccurrences: 2, line: 'WARN: x' }],
      },
    }),
  };
  const { server, port } = await rpcServer((body) => {
    if (body.method === 'getFile' && files[body.params.filename] !== undefined) return files[body.params.filename];
    if (body.method === 'getFile' && body.params.filename === 'tasks/dashboard-summary.json') return { error: 'File does not exist. Filename: tasks/dashboard-summary.json' };
    return { error: 'unexpected request' };
  }, calls);
  try {
    const client = bbApi.createClient({ env: { BB_CTRL_PORT: String(port) } });
    const data = await progressPanel.collectData(client);
    assert.equal(data.player.ok, true);
    assert.equal(data.player.value.money, 1000);
    assert.equal(data.player.value.bitNodeN, 8);
    assert.equal(data.player.value.exp.intelligence, 1000);
    assert.equal(data.sources.value.sinceInstall.total, 100);
    assert.deepEqual(data.ps.value, snapshot.ps);
    assert.equal(data.reset.ok, true);
    assert.deepEqual(data.reset.value, { currentNode: 8, lastNodeReset: 111, lastAugReset: 222 });
    assert.deepEqual(data.preview.value, { home: { ram: 128, used: 64, available: 64 }, managers: [{ script: 'autopilot.js', state: 'running' }, { script: 'go.js', state: 'would-start' }] });
    assert.equal(data.hashes.ok, true);
    assert.equal(data.hashes.value.hashes, 7);
    assert.equal(data.hashes.value.purchases, 3);
    assert.equal(data.alog.ok, true);
    assert.equal(data.alog.value.logs.length, 1);
    assert.equal(data.alog.value.warnings[0].occurrences, 2);
    assert.deepEqual(calls.map((call) => call.params.filename), ['/api/status.txt', 'tasks/intelligence-progress.json', 'tasks/automation-status.json', 'tasks/dashboard.json']);
  } finally {
    await close(server);
  }
});

test('progress-panel log parser filters autopilot lines and maps retained warnings', () => {
  const parsed = progressPanel.parseAutomationLogs({
    at: 10,
    diagnostics: {
      logs: [
        { script: 'autopilot.js', pid: 1, at: 1, lines: Array.from({ length: 25 }, (_, i) => 'l' + i) },
        { script: 'daemon.js', pid: 2, at: 2, lines: ['other'] },
      ],
      warnings: [
        { script: 'daemon.js', pid: 2, confirmedOccurrences: 1, line: 'skip' },
        { script: 'autopilot.js', pid: 1, confirmedOccurrences: 3, line: 'keep' },
      ],
    },
  }, 'autopilot.js');
  assert.equal(parsed.logs.length, 1);
  assert.equal(parsed.logs[0].lines.length, 20);
  assert.equal(parsed.logs[0].lines[0], 'l5');
  assert.equal(parsed.warnings.length, 1);
  assert.equal(parsed.warnings[0].occurrences, 3);
});

test('progress-panel fails fast with the bb-api start hint before writing panel files', async () => {
  const stopped = await rpcServer(() => 'unused');
  const port = stopped.port;
  await close(stopped.server);
  const htmlBefore = readFileSync(scriptPath('progress-panel.html'), 'utf8');
  const run = await runNode([scriptPath('progress-panel.cjs')], { env: { BB_CTRL_PORT: String(port), BB_API_DIR: 'C:/tmp/bb-api-test' } });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /is not running/);
  assert.match(run.stderr, /start: node C:\/tmp\/bb-api-test\/bb-api\.cjs serve/);
  assert.equal(readFileSync(scriptPath('progress-panel.html'), 'utf8'), htmlBefore);
});
