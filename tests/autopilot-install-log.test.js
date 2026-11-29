import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

// log.autopilot.txt recorded only "Invoking ascend.js ..." and repeated it every ~2s while the transition waited
// (3,720 lines for 718 installs). The line now comes once, after the guards, and says why the install happened.
const source = readFileSync(new URL('../autopilot.js', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const start = source.indexOf('async function maybeInstallAugmentations('), body = source.slice(start, source.indexOf('\n    /** Logic to detect if we are close to a milestone', start));

test('the install line is persisted only after the in-progress and transition guards', () => {
 const logged = body.indexOf('persist_log(ns, log(ns, resetLog, true');
 assert.ok(logged > 0);
 assert.ok(body.indexOf("'An augmentation installation is already in progress") < logged);
 assert.ok(body.indexOf("await beginTransition(ns, 'augmentation installation', true)) return;") < logged);
 assert.ok(logged < body.indexOf("launchScriptHelper(ns, 'ascend.js'"), 'still logged before ascend.js runs');
});

test('the install line records queue, decision, economics and payback', () => {
 const line = body.slice(body.indexOf('const resetLog ='), body.indexOf('persist_log(ns, log(ns, resetLog'));
 for (const part of ['facman.awaiting_install_count_ex_nf', 'facman.affordable_count_ex_nf', "String(resetStatus).split('\\n')[0]",
  'economicsDecision.reason', 'speed?.gain', 'speed?.paybackMs', "soft reset"])
  assert.ok(line.includes(part), 'missing ' + part);
});
