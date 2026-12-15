import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as throughput from '../darknet-throughput-policy.js';

const now=100000000,reset={lastNodeReset:1,lastAugReset:2};
function checkpoint(host,at=now-1000,nodeReset=1,augReset=2){
 const scope=[nodeReset,augReset,host,'dictionary',4,'numeric',''];
 return throughput.packSolverProgress(scope,{feedback:{checkpointAt:at},candidates:{}});
}
const file=host=>'tasks/dnet-solver-'+encodeURIComponent(host)+'.json';

test('stale solver checkpoints are removed for old resets, unseen hosts over an hour, or untimed files',()=>{
 assert.equal(typeof throughput.staleSolverCheckpoint,'function');
 const check=throughput.staleSolverCheckpoint,options={now,reset,liveHosts:['live'],leases:[]};
 assert.equal(check(file('live'),checkpoint('live',now-7200000),options),null);
 assert.deepEqual(check(file('oldreset'),checkpoint('oldreset',now-1000,0,0),options),{host:'oldreset',reason:'reset'});
 assert.deepEqual(check(file('stale'),checkpoint('stale',now-3600001),options),{host:'stale',reason:'stale'});
 assert.equal(check(file('fresh'),checkpoint('fresh',now-3600000),options),null);
 assert.deepEqual(check(file('untimed'),JSON.stringify({version:1,scope:[1,2,'untimed'],state:{}}),options),{host:'untimed',reason:'untracked'});
 assert.equal(check('tasks/dnet-survey-a.json','{}',options),null);
});

test('active maze leases protect solver checkpoints from cleanup',()=>{
 assert.equal(typeof throughput.staleSolverCheckpoint,'function');
 const check=throughput.staleSolverCheckpoint;
 const leases=[{host:'worker',pid:3,maze:'leased',scope:[1,2,'leased'],expiresAt:now+1000}];
 for(const lease of leases){
  const options={now,reset,liveHosts:[],leases:[lease]};
  assert.equal(check(file('leased'),checkpoint('leased',now-7200000,0,0),options),null);
 }
 const expired={now,reset,liveHosts:[],leases:[{...leases[0],expiresAt:now-1}]};
 assert.deepEqual(check(file('leased'),checkpoint('leased',now-7200000),expired),{host:'leased',reason:'stale'});
});

test('the manager prunes solver checkpoints with ns.rm and keeps active leases',()=>{
 const manager=readFileSync(new URL('../darknet-manager.js',import.meta.url),'utf8');
 assert.match(manager,/staleSolverCheckpoint\(file, ns\.read\(file\), \{ now: solverNow, reset: resetInfo, liveHosts, leases, maxAgeMs: 3600000 \}\)/);
 assert.match(manager,/ns\.rm\(file, 'home'\)\) solverPruned\+\+/);
 assert.match(manager,/ns\.ls\('home', 'tasks\/dnet-solver-'\)/);
 assert.match(manager,/import \{coordinateDarknetDevelopment,mazeLeaseFile\} from '\.\/darknet-development-policy\.js';/);
});
