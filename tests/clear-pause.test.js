import test from 'node:test';
import assert from 'node:assert/strict';
import {main} from '../clear-pause.js';

test('clear-pause removes basename and full-path flags and their scopes', async () => {
 const files = new Map(['remote-control/paused/ram-manager.js.txt', 'remote-control/paused/ram-manager.js.scope.json',
  'remote-control/paused/Tasks/ram-manager.js.txt', 'remote-control/paused/Tasks/ram-manager.js.scope.json'].map(f => [f, 'x']));
 await main({args: ['Tasks/ram-manager.js'], rm: f => files.delete(f), fileExists: f => files.has(f), write: async () => {}, tprint() {}, getResetInfo: () => ({})});
 assert.deepEqual([...files.keys()], []);
});
