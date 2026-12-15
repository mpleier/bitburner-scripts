'use strict';

const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_CTRL_PORT = 12526;
const DEFAULT_API_DIR = 'C:/Users/mplei/workspace/bitburner-review/bb-api';

function ctrlPort(env = process.env) {
  const raw = env.BB_CTRL_PORT;
  if (raw === undefined || raw === null || raw === '') return DEFAULT_CTRL_PORT;
  const port = Number(raw);
  return Number.isInteger(port) && port > 0 && port <= 65535 ? port : DEFAULT_CTRL_PORT;
}

function apiDirectory(env = process.env) {
  return env.BB_API_DIR || DEFAULT_API_DIR;
}

function startCommand(env = process.env) {
  const directory = String(apiDirectory(env)).replace(/[\\/]+$/, '');
  return `node ${directory}/bb-api.cjs serve`;
}

function startHint(env = process.env) {
  return `start: ${startCommand(env)}`;
}

function baseUrl(env = process.env) {
  return `http://127.0.0.1:${ctrlPort(env)}`;
}

class BbApiError extends Error {
  constructor(message, { status, code, method } = {}) {
    super(message);
    this.name = 'BbApiError';
    this.status = status;
    this.code = code;
    this.method = method;
  }
}

function isMissingFileError(error) {
  return /does not exist|file not found|no such file/i.test(String(error?.message || error));
}

function createClient(options = {}) {
  const env = options.env || process.env;
  const base = String(options.baseUrl || baseUrl(env)).replace(/\/$/, '');
  const timeoutMs = options.timeoutMs || 30000;
  const fetchImpl = options.fetch || globalThis.fetch;
  const apiDir = options.apiDir || apiDirectory(env);

  async function requestJson(url, init = {}) {
    let response;
    try {
      response = await fetchImpl(url, { ...init, signal: init.signal || AbortSignal.timeout(timeoutMs) });
    } catch (error) {
      const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError';
      const message = timedOut
        ? `bb-api request timed out at ${base}; ${startHint(env)}`
        : `bb-api is not running at ${base}; ${startHint(env)}`;
      throw new BbApiError(message, { code: timedOut ? 'timeout' : 'unreachable' });
    }
    const text = await response.text();
    let body = null;
    try { body = text ? JSON.parse(text) : null; } catch { body = null; }
    if (!response.ok) {
      const detail = body?.error || text || `HTTP ${response.status}`;
      throw new BbApiError(`bb-api request failed (${response.status}): ${detail}`, { status: response.status, method: init.rpcMethod });
    }
    if (!body || typeof body !== 'object') {
      throw new BbApiError(`Invalid JSON response from bb-api at ${base}`);
    }
    return body;
  }

  async function health() {
    const body = await requestJson(`${base}/health`);
    return { ...body, connected: body.connected === true };
  }

  async function assertReady() {
    const result = await health();
    if (!result.connected) {
      throw new BbApiError(`bb-api is not connected to the game at ${base}; ${startHint(env)}`, { code: 'disconnected' });
    }
    return result;
  }

  async function rpc(method, params = {}) {
    const body = await requestJson(`${base}/rpc`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ method, params }),
      rpcMethod: method,
    });
    if (body.error) throw new BbApiError(`bb-api rpc ${method} failed: ${body.error}`, { method });
    return body.result;
  }

  async function getFile(filename, server = 'home') {
    return rpc('getFile', { filename, server });
  }

  async function readJsonFile(filename, server = 'home') {
    const raw = await getFile(filename, server);
    if (typeof raw !== 'string') throw new BbApiError(`bb-api returned no content for ${filename}`);
    try { return JSON.parse(raw); }
    catch { throw new BbApiError(`Invalid JSON in ${filename}`); }
  }

  async function getFileNames(server = 'home') {
    return rpc('getFileNames', { server });
  }

  function readStatusMirror() {
    try {
      const data = JSON.parse(fs.readFileSync(path.join(apiDir, 'status.json'), 'utf8'));
      return data && typeof data === 'object' ? data : null;
    } catch {
      return null;
    }
  }

  async function statusSnapshot() {
    const raw = await getFile('/api/status.txt', 'home');
    if (typeof raw !== 'string' || !raw.trim()) {
      const mirror = readStatusMirror();
      if (mirror?.snapshot && typeof mirror.snapshot === 'object') return mirror.snapshot;
      throw new BbApiError('no /api/status.txt yet; run api-status.js in-game on home');
    }
    try { return JSON.parse(raw); }
    catch { throw new BbApiError('Invalid JSON in /api/status.txt'); }
  }

  return {
    env,
    baseUrl: base,
    apiDir,
    timeoutMs,
    startHint: startHint(env),
    health,
    assertReady,
    rpc,
    getFile,
    readJsonFile,
    getFileNames,
    readStatusMirror,
    statusSnapshot,
  };
}

module.exports = {
  DEFAULT_CTRL_PORT,
  DEFAULT_API_DIR,
  ctrlPort,
  apiDirectory,
  baseUrl,
  startCommand,
  startHint,
  BbApiError,
  createClient,
  isMissingFileError,
};
