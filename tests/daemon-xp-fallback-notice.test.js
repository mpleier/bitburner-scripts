import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const src = readFileSync(new URL('../daemon.js', import.meta.url), 'utf8');

test('the zero-steal grow/weaken XP fallback is announced once per target', () => {
  // Source: calculateHackingExpGain is (3 + 0.3 * baseDifficulty) * mults for every op, but hack()
  // pays only 25% unless it steals money; grow/weaken always pay full XP (3.2x/4x hack time).
  assert.match(src, /const xpBasicModeLogged = new Set\(\);/);
  assert.match(src, /if\(!xpBasicModeLogged\.has\(server\.name\)\)\{xpBasicModeLogged\.add\(server\.name\);log\(ns,`INFO: Basic XP farm on \$\{server\.name\}: hack\(\) cannot steal money here/);
  // The fallback must still reschedule with the parameter the function actually declares.
  const fallback = src.indexOf('hack() cannot steal money here');
  const call = src.indexOf('return await scheduleHackExpCycle(ns, server, percentOfFreeRamToConsume, verbose, false, allocatedServer, singleServer);', fallback);
  assert.ok(fallback > 0 && call > fallback, 'fallback must delegate to the basic scheduling path');
});
