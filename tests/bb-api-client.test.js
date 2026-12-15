import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import bbApi from '../scripts/bb-api-client.cjs';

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

test('client reads health, rpc results and the optional status.json mirror from BB_CTRL_PORT/BB_API_DIR', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'bb-api-client-'));
  writeFileSync(join(directory, 'status.json'), JSON.stringify({ mirroredAt: 123, connected: true, snapshot: { at: 1 }, error: null }));
  const calls = [];
  const { server, port } = await listen((request, response) => {
    if (request.method === 'GET' && request.url === '/health') return reply(response, 200, { connected: true });
    if (request.method === 'POST' && request.url === '/rpc') {
      let raw = '';
      request.on('data', (chunk) => { raw += chunk; });
      request.on('end', () => {
        const body = JSON.parse(raw);
        calls.push(body);
        if (body.method === 'getFile') {
          if (body.params.filename === '/api/status.txt') return reply(response, 200, { result: JSON.stringify({ at: 5, player: { money: 10 } }) });
          return reply(response, 200, { result: JSON.stringify({ ok: true }) });
        }
        if (body.method === 'getFileNames') return reply(response, 200, { result: ['a.js', 'b.js'] });
        if (body.method === 'calculateRam') return reply(response, 200, { result: 4.5 });
        return reply(response, 200, { result: null });
      });
      return;
    }
    reply(response, 404, { error: 'not found' });
  });
  try {
    const client = bbApi.createClient({ env: { BB_CTRL_PORT: String(port), BB_API_DIR: directory } });
    assert.equal(client.baseUrl, `http://127.0.0.1:${port}`);
    assert.equal(client.health instanceof Function, true);
    assert.deepEqual(await client.assertReady(), { connected: true });
    assert.equal(await client.rpc('calculateRam', { filename: 'a.js', server: 'home' }), 4.5);
    assert.deepEqual(await client.getFileNames('home'), ['a.js', 'b.js']);
    assert.deepEqual(await client.readJsonFile('tasks/x.json', 'home'), { ok: true });
    assert.deepEqual(await client.statusSnapshot(), { at: 5, player: { money: 10 } });
    assert.deepEqual(client.readStatusMirror(), { mirroredAt: 123, connected: true, snapshot: { at: 1 }, error: null });
    assert.deepEqual(calls.map((call) => call.method), ['calculateRam', 'getFileNames', 'getFile', 'getFile']);
  } finally {
    await close(server);
    rmSync(directory, { recursive: true, force: true });
  }
});

test('client fails fast with a start hint when bb-api is disconnected or not running', async () => {
  const disconnected = await listen((request, response) => reply(response, 200, { connected: false }));
  try {
    const client = bbApi.createClient({ env: { BB_CTRL_PORT: String(disconnected.port) } });
    await assert.rejects(client.assertReady(), /not connected to the game/);
    await assert.rejects(client.assertReady(), /start: node .*bb-api\.cjs serve/);
  } finally {
    await close(disconnected.server);
  }
  const stopped = await listen((request, response) => reply(response, 200, { connected: true }));
  const port = stopped.port;
  await close(stopped.server);
  const client = bbApi.createClient({ env: { BB_CTRL_PORT: String(port), BB_API_DIR: 'C:/tmp/bb-api-test' }, timeoutMs: 2000 });
  await assert.rejects(client.health(), /is not running/);
  await assert.rejects(client.health(), /start: node C:\/tmp\/bb-api-test\/bb-api\.cjs serve/);
});

test('client preserves bb-api rpc errors and classifies missing files', async () => {
  const { server, port } = await listen((request, response) => {
    if (request.method === 'GET') return reply(response, 200, { connected: true });
    return reply(response, 502, { error: 'File does not exist. Filename: tasks/missing.json' });
  });
  try {
    const client = bbApi.createClient({ env: { BB_CTRL_PORT: String(port) } });
    await assert.rejects(client.getFile('tasks/missing.json'), (error) => {
      assert.equal(error.name, 'BbApiError');
      assert.equal(error.status, 502);
      assert.match(error.message, /File does not exist/);
      assert.equal(bbApi.isMissingFileError(error), true);
      return true;
    });
    assert.equal(bbApi.isMissingFileError(Error('other failure')), false);
  } finally {
    await close(server);
  }
});

test('client helpers default to port 12526 and the documented bb-api directory', () => {
  assert.equal(bbApi.ctrlPort({}), 12526);
  assert.equal(bbApi.ctrlPort({ BB_CTRL_PORT: 'bad' }), 12526);
  assert.equal(bbApi.ctrlPort({ BB_CTRL_PORT: '13000' }), 13000);
  assert.equal(bbApi.startHint({}), 'start: node C:/Users/mplei/workspace/bitburner-review/bb-api/bb-api.cjs serve');
  assert.equal(bbApi.startHint({ BB_API_DIR: 'C:/tools/bb-api/' }), 'start: node C:/tools/bb-api/bb-api.cjs serve');
});
