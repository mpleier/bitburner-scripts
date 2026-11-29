import test from 'node:test';
import assert from 'node:assert/strict';
import {renderCommandJob} from '../remote-api-command.js';

// automation.status showed a 10-day-old bladeburnerRisk block from a previous BitNode as if it were live (and on
// 2026-11-13 a phantom 8-member gangGrowth block). Blocks stamped with another BitNode's nodeReset are now marked.
async function status(files, resetInfo) {
 const request = {id: 'automation-status', method: 'automation.status', args: [], expiresAt: Date.now() + 60000};
 const worker = await import('data:text/javascript;base64,' + Buffer.from(renderCommandJob(request)).toString('base64') + '#' + Math.random());
 const writes = [];
 const ns = {pid: 1, args: ['[]', 'result.json', request.id], write: async (_f, data) => writes.push(JSON.parse(data)), read: f => files[f] ?? '',
  ls: () => [], ps: () => [], isRunning: () => false, ...(resetInfo ? {getResetInfo: () => resetInfo} : {})};
 await worker.main(ns);
 const last = writes.at(-1); assert.equal(last.state, 'completed', JSON.stringify(last).slice(0, 300)); return last.result;
}

test('a block from a previous BitNode is replaced by a stale marker; current ones pass through', async () => {
 const files = {
  'tasks/bladeburner-risk.json': JSON.stringify({at: 1794000000000, nodeReset: 111, augReset: 112, chance: .4}),
  'tasks/gang-growth.json': JSON.stringify({at: 1795930514965, nodeReset: 222, augReset: 223, powerPriority: true}),
  'tasks/casino-status.json': JSON.stringify({at: 5, mode: 'playing'})};
 const r = await status(files, {lastNodeReset: 222, lastAugReset: 223});
 assert.deepEqual(r.bladeburnerRisk, {stale: 'previous BitNode', at: 1794000000000, nodeReset: 111});
 assert.equal(r.gangGrowth.powerPriority, true);
 assert.equal(r.casino.mode, 'playing', 'blocks without a nodeReset stamp are unchanged');
});

test('without reset info nothing is marked', async () => {
 const r = await status({'tasks/bladeburner-risk.json': JSON.stringify({at: 1, nodeReset: 111, chance: .4})}, null);
 assert.equal(r.bladeburnerRisk.chance, .4);
});
