import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {recordPhishingAttempt} from '../darknet-throughput-policy.js';
import {stormBlockerDetails} from '../darknet-storm-policy.js';

const ctx={host:'darkweb',pid:1,threads:3,reset:{lastNodeReset:1,lastAugReset:2},started:1000,at:2000};

test('phishing separates action success from real payout and records codes and rewards',()=>{
 const money=recordPhishingAttempt(null,{success:true,code:200,message:'Phishing attack succeeded! $1.5b retrieved. (Gained 250 cha xp)'},ctx);
 assert.equal(money.attempts,1);assert.equal(money.successes,1);assert.equal(money.paid,1);
 assert.equal(money.money,1.5e9);assert.equal(money.cache,0);assert.equal(money.charismaXp,250);
 assert.deepEqual(money.codes,{'200':1});assert.deepEqual(money.failures,{});
 const cache=recordPhishingAttempt(null,{success:true,code:200,message:'Phishing attack succeeded! Found a cache file. (Gained 10 cha xp)'},ctx);
 assert.equal(cache.paid,1);assert.equal(cache.cache,1);assert.equal(cache.money,0);assert.equal(cache.charismaXp,10);
 // BN8 DarknetMoneyMultiplier is 0: the native result can succeed with a $0 payout.
 const zero=recordPhishingAttempt(null,{success:true,code:200,message:'Phishing attack succeeded! $0.00 retrieved. (Gained 10 cha xp)'},ctx);
 assert.equal(zero.successes,1);assert.equal(zero.paid,0);assert.equal(zero.money,0);
 const failed=recordPhishingAttempt(null,{success:false,code:455,message:'There were no takers on that phishing attempt. (Gained 2.5 cha xp)'},ctx);
 assert.equal(failed.successes,0);assert.equal(failed.paid,0);assert.deepEqual(failed.codes,{'455':1});assert.deepEqual(failed.failures,{'455':1});
 assert.equal(failed.charismaXp,2.5);
 const native=recordPhishingAttempt(null,{success:true,code:200,money:42,karmaLoss:-2,charismaExp:7},ctx);
 assert.equal(native.paid,1);assert.equal(native.money,42);assert.equal(native.karma,2);assert.equal(native.charismaXp,7);
});

test('phishing telemetry accumulates per code and resets on reset or worker change',()=>{
 const a=recordPhishingAttempt(null,{success:true,code:200,message:'Phishing attack succeeded! $1b retrieved. (Gained 10 cha xp)'},ctx);
 const b=recordPhishingAttempt(a,{success:false,code:455,message:'There were no takers.'},{...ctx,started:2000,at:3500});
 const c=recordPhishingAttempt(b,null,{...ctx,started:3500,at:4000});
 assert.equal(c.attempts,3);assert.equal(c.successes,1);assert.equal(c.paid,1);assert.equal(c.money,1e9);
 assert.deepEqual(c.codes,{'200':1,'455':1,exception:1});assert.deepEqual(c.failures,{'455':1,exception:1});
 assert.equal(recordPhishingAttempt(c,{success:true}, {...ctx,pid:2,at:5000}).attempts,1);
 assert.equal(recordPhishingAttempt(c,{success:true}, {...ctx,reset:{lastNodeReset:3,lastAugReset:4},at:5000}).attempts,1);
});

test('loot is visible in survey workReasons and storm blocker explanations',()=>{
 const node=readFileSync(new URL('../darknet-node.js',import.meta.url),'utf8');
 assert.match(node,/\[cacheFile,stasisFile,migrateFile,ramRecoveryFile,navigatorFile,lootFile\]\.includes\(p\.filename\)/);
 assert.match(node,/p\.filename===lootFile\?'loot':'migration'/);
 const details=stormBlockerDetails('target',{at:1000,live:true,busy:true,workReasons:['loot'],blockedRam:0,caches:0,contracts:0,neighbours:[]},2000);
 assert.deepEqual(details.reasons,['loot']);
});
