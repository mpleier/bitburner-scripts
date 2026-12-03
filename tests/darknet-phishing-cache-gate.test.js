import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {phishingCacheHosts,phishingCacheGateWait,PHISH_GATE_PORT,PHISH_CACHE_PORT} from '../darknet-throughput-policy.js';

const now=1e9;
const report=(host,difficulty,extra={})=>({host,difficulty,live:true,at:now-1000,phishing:{version:1,host,at:now-1000,threads:4},...extra});

test('the hardest live phishing hosts are selected for the next phishing cache', () => {
 const reports=[report('a',3),report('b',18),report('c',17),report('d',18,{phishing:{version:1,host:'d',at:now-1000,threads:9}}),
  report('e',12),report('stale',20,{at:now-200000}),report('quiet',19,{phishing:null}),report('dead',19,{live:false})];
 assert.deepEqual(phishingCacheHosts(reports,{now}),['d','b','c']);
});

test('other hosts hold only while their attempt would land in the cache window', () => {
 const gate={version:1,at:now-5000,hosts:['d','b','c']},last=now-180000+3000; // cooldown ends in 3 s
 const base={gate,lastCacheAt:last,now,attemptMs:3400};
 assert.ok(phishingCacheGateWait({...base,self:'a'})>0);
 assert.equal(phishingCacheGateWait({...base,self:'d'}),0);
 assert.equal(phishingCacheGateWait({...base,self:'a',lastCacheAt:now-60000}),0); // well before the cooldown ends
 assert.equal(phishingCacheGateWait({...base,self:'a',lastCacheAt:now-180000-31000}),0); // grace spent
 assert.equal(phishingCacheGateWait({...base,self:'a',lastCacheAt:NaN}),0);
 assert.equal(phishingCacheGateWait({...base,self:'a',gate:{...gate,at:now-200000}}),0);
 assert.ok(phishingCacheGateWait({...base,self:'a'})<=5000);
});

test('loot gates on the ports and records phishing caches; the manager publishes the gate', () => {
 assert.equal(PHISH_GATE_PORT,41);assert.equal(PHISH_CACHE_PORT,42);
 const loot=readFileSync(new URL('../darknet-loot.js',import.meta.url),'utf8');
 assert.match(loot,/lastCacheAt=Number\(ns\.peek\(PHISH_CACHE_PORT\)\);\}catch/);assert.match(loot,/phishingCacheGateWait\(\{self,gate,lastCacheAt,now:Date\.now\(\),attemptMs\}\)/);
 assert.match(loot,/cache file\/i\.test\(String\(result\.message\)\)\) \{ ns\.clearPort\(PHISH_CACHE_PORT\); ns\.writePort\(PHISH_CACHE_PORT/);
 // Surveys carry phishing but not difficulty (BN14: the gate stayed empty); the manager joins heartbeat difficulty.
 const manager=readFileSync(new URL('../darknet-manager.js',import.meta.url),'utf8');
 assert.match(manager,/const difficulty=new Map\(snapshot\.heartbeats\.map\(h=>\[h\.host,h\.difficulty\]\)\)/);
 assert.match(manager,/difficulty:Number\.isFinite\(r\.difficulty\)\?r\.difficulty:difficulty\.get\(r\.host\)/);
 assert.match(manager,/ns\.writePort\(PHISH_GATE_PORT,JSON\.stringify\(\{version:1,at:now,hosts\}\)\)/);
});
