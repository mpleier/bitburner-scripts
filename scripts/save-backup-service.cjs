'use strict';
/** Answers the game's save-backup requests (reset-backup.js): downloads the save through bb-api, stores it, and
 *  pushes the receipt the game waits for. The retired listener did this itself; bb-api does not, so every reset
 *  since the switch went ahead without a backup. Run it beside `bb-api.cjs serve`:
 *    node scripts/save-backup-service.cjs          keep answering requests
 *    node scripts/save-backup-service.cjs --once   take one backup now and exit
 *  Backups go to BB_BACKUP_DIR, else save-backups in the bb-api folder. */
const fs = require('node:fs');
const path = require('node:path');
const { createClient, apiDirectory } = require('./bb-api-client.cjs');

const REQUEST = 'tasks/save-backup-request.json', RECEIPT = 'tasks/save-backup-receipt.json';
const PATTERN = /^bitburner-[A-Za-z0-9_-]+\.json(?:\.gz)?$/;
const MAX_SAVE = 536870912;

function backupDirectory(env = process.env) {
  return path.resolve(env.BB_BACKUP_DIR || path.join(apiDirectory(env), 'save-backups'));
}

/** The game sends a compressed save as one character per byte. */
function saveBytes(result) {
  if (typeof result?.save !== 'string' || !result.save.length || result.save.length > MAX_SAVE || typeof result.binary !== 'boolean')
    throw new Error('Invalid save response');
  if (result.binary) for (let i = 0; i < result.save.length; i++) if (result.save.charCodeAt(i) > 255) throw new Error('Invalid binary save');
  return Buffer.from(result.save, result.binary ? 'latin1' : 'utf8');
}

/** The newest 20, one a day for 7 days, one a week for 8 weeks, and the last 12 BitNode or manual saves. */
function retainedBackups(records, { recent = 20, daily = 7, weekly = 8, checkpoints = 12 } = {}) {
  const sorted = [...records].sort((a, b) => b.at - a.at), keep = new Set(sorted.slice(0, recent).map(r => r.filename));
  const group = (limit, key, rows = sorted) => {
    const seen = new Set();
    for (const r of rows) {
      if (seen.size >= limit) break;
      if (seen.has(key(r))) continue;
      seen.add(key(r));
      keep.add(r.filename);
    }
  };
  group(daily, r => new Date(r.at).toISOString().slice(0, 10));
  group(weekly, r => Math.floor(r.at / (7 * 86400000)));
  group(checkpoints, r => r.filename, sorted.filter(r => r.checkpoint));
  return keep;
}

/** Only removes files this service described in a .meta.json; anything else in the folder is left alone. */
function rotateBackups(directory, policy) {
  const records = [];
  for (const filename of fs.readdirSync(directory)) {
    const target = path.join(directory, filename);
    if (!PATTERN.test(filename) || !fs.lstatSync(target).isFile()) continue;
    try {
      const meta = JSON.parse(fs.readFileSync(target + '.meta.json', 'utf8'));
      if (Number.isFinite(meta?.at) && meta.pinned !== true) records.push({ filename, at: meta.at, checkpoint: meta.checkpoint === true });
    } catch { /* Not described by this service. */ }
  }
  const keep = retainedBackups(records, policy);
  let removed = 0;
  for (const { filename } of records) {
    if (keep.has(filename)) continue;
    fs.unlinkSync(path.join(directory, filename));
    fs.unlinkSync(path.join(directory, filename + '.meta.json'));
    removed++;
  }
  return { kept: records.length - removed, removed };
}

function validRequest(request, now) {
  return /^[A-Za-z0-9_-]{1,80}$/.test(request?.id || '') && Number.isFinite(request.expiresAt) &&
    request.expiresAt > now && request.expiresAt <= now + 60000;
}

function createBackupService({ client, directory, now = () => Date.now() }) {
  let busy = false, lastId = null, unsent = null;

  function store(request, result) {
    const bytes = saveBytes(result);
    fs.mkdirSync(directory, { recursive: true });
    const filename = 'bitburner-' + request.id + (result.binary ? '.json.gz' : '.json'), target = path.join(directory, filename);
    fs.writeFileSync(target, bytes, { flag: 'wx' }); // Never overwrite another backup.
    if (!fs.readFileSync(target).equals(bytes)) throw new Error('Save verification failed');
    const reason = String(request.reason || 'Requested backup');
    fs.writeFileSync(target + '.meta.json', JSON.stringify({ id: request.id, at: now(), reason, node: request.node,
      checkpoint: /bitnode|manual/i.test(reason) }), { flag: 'wx' });
    let rotation;
    try { rotation = rotateBackups(directory); } catch (error) { rotation = { error: String(error) }; }
    return { id: request.id, status: 'saved', bytes: bytes.length, filename, at: now(), rotation };
  }

  /** Answers a new request once. After a dropped connection the next tick repeats the download, while the request is
   *  still valid, or resends the receipt. */
  async function tick() {
    if (busy) return null;
    busy = true;
    try {
      if (!unsent) {
        let request;
        try { request = JSON.parse(await client.getFile(REQUEST)); } catch { return null; }
        if (!validRequest(request, now()) || request.id === lastId) return null;
        let save;
        try { save = await client.rpc('getSaveFile'); } catch { return null; }
        lastId = request.id;
        try { unsent = store(request, save); }
        catch (error) { unsent = { id: request.id, status: 'failed', error: String(error?.message || error), at: now() }; }
      }
      try { await client.rpc('pushFile', { server: 'home', filename: RECEIPT, content: JSON.stringify(unsent) }); }
      catch { return null; }
      const sent = unsent;
      unsent = null;
      return sent;
    } finally { busy = false; }
  }
  const backupNow = async request => store(request, await client.rpc('getSaveFile'));
  return { tick, backupNow };
}

async function main(argv = process.argv.slice(2)) {
  const directory = backupDirectory(), service = createBackupService({ client: createClient(), directory });
  if (argv.includes('--once')) {
    console.log(JSON.stringify(await service.backupNow({ id: Date.now() + '-manual', reason: 'Manual backup' })));
    return;
  }
  console.log(new Date().toISOString(), 'answering save-backup requests; storing in', directory);
  for (;;) {
    const receipt = await service.tick();
    if (receipt) console.log(new Date().toISOString(), JSON.stringify(receipt));
    await new Promise(resolve => setTimeout(resolve, 2000));
  }
}

module.exports = { backupDirectory, saveBytes, retainedBackups, rotateBackups, createBackupService };
if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
