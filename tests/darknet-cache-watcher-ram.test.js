import test from 'node:test';
import assert from 'node:assert/strict';

test('the cache watcher is kept when phishing already runs, regardless of free RAM', async () => {
 const mod=await import('../darknet-node.js');
 assert.equal(typeof mod.cacheWatcherFits,'function');
 assert.equal(mod.cacheWatcherFits({lootRam:3.95,freeRam:0.5,watcherRam:5.2,lootRunning:true}),true);
 assert.equal(mod.cacheWatcherFits({lootRam:3.95,freeRam:8.45,watcherRam:5.2,lootRunning:false}),false);
 assert.equal(mod.cacheWatcherFits({lootRam:3.95,freeRam:9.5,watcherRam:5.2,lootRunning:false}),true);
});