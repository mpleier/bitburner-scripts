# Connecting to Bitburner Remote API (bb-api)

The local API tool is at `C:/Users/mplei/workspace/bitburner-review/bb-api`.
The local listener is the WebSocket **server** and the game connects out to it.
The old listener in `C:/Users/mplei/Documents/Codex/bitburner-remote-api` (`listener.cjs`/`control.cjs`) is retired.

## 1. Start the listener

```
cd C:/Users/mplei/workspace/bitburner-review/bb-api
node bb-api.cjs serve
```

- Game WebSocket: `127.0.0.1:12525` (override with env `BB_PORT`).
- HTTP control port: `127.0.0.1:12526` (override with env `BB_CTRL_PORT`); `GET /health` returns `{"connected":...}` and `POST /rpc {method, params}` is used by the CLI.
- Save backups before resets need a second process: `node scripts/save-backup-service.cjs` from this repository. bb-api does not answer them itself.
- Only one process can hold the ports. If `ws` is missing, run `npm install` in the bb-api folder.

## 2. Game settings

In Bitburner go to Options -> Remote API:

- Hostname: `127.0.0.1` (`localhost` also works)
- Port: `12525`
- Use wss: `off`
- Click Connect (the game owns reconnection).

On every connect bb-api uploads `api-status.js` to `home`; it does not start it.

## 3. Verify the connection

In the game console on `home` run `api-status.js` once:

```
run api-status.js
```

It writes a snapshot to `/api/status.txt` every 5 s. Check it from the CLI:

```
node bb-api.cjs status          # formatted summary
node bb-api.cjs status --json   # raw snapshot
node bb-api.cjs call getAllServers
```

`serve` also mirrors the snapshot to `status.json` in the bb-api folder every 10 s as
`{mirroredAt, connected, snapshot, error}`. State file, game, and `api-status.js` are all required
for `status` to work.

## 4. Push files

bb-api does **not** watch this repository; files are pushed explicitly:

```
node bb-api.cjs push daemon.js            # default server: home
node bb-api.cjs push somefile.js server1  # target another server
```

`push` uploads under `path.basename`, so `node bb-api.cjs push Tasks/x.js` lands as `x.js` in the
target server's root. To keep a subfolder path (for example `Tasks/x.js`), call `pushFile` directly
with an explicit filename and JSON-escaped content, or queue a `pushFile` request:

```
node bb-api.cjs call pushFile '{"filename":"Tasks/x.js","content":"...","server":"home"}'
```

## 5. Query the game

```
node bb-api.cjs call <method> [json-params]
node bb-api.cjs call getFile '{"filename":"/api/status.txt","server":"home"}'
node bb-api.cjs call getFileNames '{"server":"home"}'
```

Raw methods pass through to the game Remote API: `getFile`, `getFileNames`, `getAllFiles`,
`getAllServers`, `calculateRam`, `getDefinitionFile`, `getFileMetadata`, `pushFile`.

The queue mailbox is also available: drop `queue/<name>.json` containing
`{"method":"getFile","params":{...}}`. `serve` polls every 2 s and writes `results/<name>.json`
as `{at, request, result, error}`, then removes the request. Queueing accepts only `getFile`,
`getFileNames`, `getAllFiles`, `getAllServers`, `calculateRam`, `getDefinitionFile`,
`getFileMetadata`, `pushFile` and `agent` (with `params.ops`).

## 6. Run and kill scripts (agent)

The agent channel needs `api-status.js` running in-game on `home` (see step 3). It polls
`/api/cmd.txt` every 1 s and writes `/api/cmd-result.txt`; the CLI waits up to 20 s.

```
node bb-api.cjs agent ps [host]
node bb-api.cjs agent run <script> [args...]
node bb-api.cjs agent kill <pid>
node bb-api.cjs agent '[{"op":"kill","pid":123},{"op":"run","script":"daemon.js"}]'
```

Supported ops are `ps` (`host`), `kill` (`pid`, or `script`/`host`/`args`), `killall-script`
(`script`, `host`) and `run` (`script`, `args`, `threads`; numeric CLI args become numbers).
`run` cannot start a second copy of `api-status.js`.

The old allowlisted `control.cjs` commands (`automation.status`, `automation.preflight`, remote
`start`/`stop` etc.) have no bb-api equivalent and are unavailable.

## 7. Local dev scripts

The local Node dev scripts talk to bb-api's HTTP control port directly (no `control.cjs`):

- `scripts/bb-api-client.cjs`: shared helper; base URL from `BB_CTRL_PORT` (default `12526`),
  optional `BB_API_DIR` for reading the mirrored `status.json` (defaults to the bb-api folder above).
- `scripts/progress-panel.cjs`: reads `/api/status.txt`, `tasks/automation-status.json`,
  `tasks/intelligence-progress.json`, `tasks/dashboard.json` and `tasks/dashboard-summary.json`
  through `/rpc getFile`. `ownedAugs` and live preview fields not present in those files are shown
  as unavailable / degraded; `--offline` still re-renders the last snapshot.
- `scripts/benchmark-go-replay.js`: without `--input`, reads `tasks/go-replay.json` and compares
  its reset markers with `tasks/automation-status.json`. `--input` stays fully offline.
- `scripts/check-native.js`: uses `/rpc getFileNames` and `calculateRam` for script presence/RAM
  checks, and reads `/Temp/ns-getResetInfo.txt` via `/rpc getFile` for the active Source File level
  used by the worker RAM budget check. If that file is missing or unparsable the budget check
  reports that it cannot verify and fails.

When bb-api is not running or not connected, these scripts fail fast with
`start: node <bb-api path> serve` (prefer the paths from section 1).

## Troubleshooting

- **Port in use:** `netstat -ano | findstr 12525` (also check 12526). Only one `serve` can bind them.
- **Game shows Reconnecting:** is `node bb-api.cjs serve` running? Check host `127.0.0.1`, port
  `12525`, wss off.
- **agent not answering:** is `api-status.js` running in-game on `home`? Run `run api-status.js`.
- **`no /api/status.txt yet`:** `api-status.js` has not run in-game.
- **`listener not running` / `game not connected`:** start `serve` and confirm the game connects.
