import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stockManipulationDirections} from '../stock-policy.js';

test('held longs only grow and held shorts only hack, even against the forecast', () => {
 const symbols = {longsrv: 'LNG', shortsrv: 'SHT', bull: 'BUL', bear: 'BER'};
 const positions = {
  LNG: {prob: 0.2, sharesLong: 10, sharesShort: 0},
  SHT: {prob: 0.9, sharesLong: 0, sharesShort: 10},
  BUL: {prob: 0.7, sharesLong: 0, sharesShort: 0},
  BER: {prob: 0.3, sharesLong: 0, sharesShort: 0}
 };
 const {grow, hack} = stockManipulationDirections(positions, symbols);
 assert.equal(grow.longsrv, true);
 assert.equal(hack.longsrv, false, 'a long-held symbol must never pass stock manipulation to hack workers');
 assert.equal(grow.shortsrv, false);
 assert.equal(hack.shortsrv, true);
 assert.equal(grow.bull, true);
 assert.equal(hack.bull, false);
 assert.equal(grow.bear, false);
 assert.equal(hack.bear, true);
});

test('daemon uses the stock direction policy for hack/grow worker flags', () => {
 const daemon = readFileSync(new URL('../daemon.js', import.meta.url), 'utf8');
 assert.ok(daemon.includes("import {readStockManipulationSnapshot,stockManipulationDirections} from './stock-policy.js';"));
 assert.ok(daemon.includes('const {grow:newShouldManipulateGrow,hack:newShouldManipulateHack}=stockManipulationDirections(updatedPositions,serverStockSymbols);'));
 assert.ok(daemon.includes('args.push(stockMode && (toolName == "hack" && shouldManipulateHack[target] || toolName == "grow" && shouldManipulateGrow[target]) ? 1 : 0);'));
 assert.ok(daemon.includes('const farmXpArgs = [server.name, scheduleTime, expTime, "FarmXP", ...getFlagsArgs(expTool.shortName, server.name, allowLoop)];'));
});
