import {validGoReplay} from '../go-replay-policy.js';
import {isMissingFileError} from './bb-api-client.cjs';

export function parseGoReplayCorpus(raw, reset, now = Date.now()) {
  if (!raw) return { state: 'waiting' };
  if (typeof raw !== 'string') throw Error('Invalid Go replay corpus');
  if (raw.length > 60000) throw Error('Go replay corpus exceeds limit');
  let replay;
  try { replay = JSON.parse(raw); }
  catch { throw Error('Invalid Go replay corpus'); }
  if (!validGoReplay(replay)) throw Error('Invalid Go replay corpus');
  if (!Number.isFinite(reset?.nodeReset) || !Number.isFinite(reset?.augReset)) {
    throw Error('tasks/automation-status.json has no nodeReset/augReset; cannot verify Go replay freshness through bb-api');
  }
  if (replay.nodeReset !== reset.nodeReset || replay.augReset !== reset.augReset || replay.at > now) {
    return { state: 'stale' };
  }
  return { state: 'ready', replay };
}

export async function queryGoReplay(client, { now = Date.now() } = {}) {
  let raw = '';
  try {
    raw = await client.getFile('tasks/go-replay.json', 'home');
  } catch (error) {
    if (!isMissingFileError(error)) throw error;
  }
  if (!raw) return { state: 'waiting' };
  const reset = await client.readJsonFile('tasks/automation-status.json', 'home');
  return parseGoReplayCorpus(raw, reset, now);
}
