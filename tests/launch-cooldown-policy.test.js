import test from 'node:test';
import assert from 'node:assert/strict';
import {launchCooldown,recordLaunch,launchCooldownKey,benignExitNote,recordedArgs,singleInstanceScripts,benignExitReasons} from '../launch-cooldown-policy.js';

const base={reset:7,signature:'sig',pid:900,startedAt:1000,strikes:0,retryAt:0,at:1000};
const call=(previous,extra={})=>launchCooldown(previous,{now:2000,reset:7,signature:'sig',...extra});

test('a script that stood down on purpose is not struck',()=>{
 const state=call(base,{benign:true,reason:'superseded-owner'});
 assert.equal(state.strikes,0);
 assert.equal(state.benign,true);
 assert.equal(state.reason,'superseded-owner');
 assert.equal(state.retryAt,2000+30000);
 assert.equal(state.pid,0);
 assert.equal(Boolean(state.retryAt>Date.now()),false,'the quiet retry must be in the past for a stale clock, not a long hold');
});

test('a stand-down clears strikes accumulated by earlier crashes',()=>{
 const state=call({...base,strikes:4,retryAt:0},{benign:true,reason:'duplicate-instance'});
 assert.equal(state.strikes,0);
 assert.equal(state.retryAt,32000);
});

test('crashes back off only after the second short-lived exit',()=>{
 const first=call(base);
 assert.equal(first.strikes,1);
 assert.equal(first.retryAt,0,'one short-lived exit relaunches immediately');
 const second=call({...base,strikes:1,startedAt:1500});
 assert.equal(second.strikes,2);
 assert.equal(second.retryAt,2000+30000);
 const third=call({...base,strikes:2,startedAt:1500});
 assert.equal(third.strikes,3);
 assert.equal(third.retryAt,2000+60000);
});

test('the crash backoff is capped',()=>{
 const state=call({...base,strikes:20,startedAt:1999});
 assert.equal(state.retryAt,2000+300000);
});

test('a run that stays up past the stability window resets the strikes',()=>{
 const state=launchCooldown({...base,strikes:3,startedAt:0},{now:70000,reset:7,signature:'sig',alive:true});
 assert.equal(state.strikes,0);
 assert.equal(state.retryAt,0);
});

test('an augmentation reset wipes the launch history',()=>{
 const state=launchCooldown({...base,strikes:3,reset:1},{now:2000,reset:7,signature:'sig'});
 assert.equal(state.strikes,0);
 assert.equal(state.pid,0);
 assert.equal(state.retryAt,0);
});

test('recordLaunch records the pid and start time and leaves args to the supervisor',()=>{
 const started=recordLaunch({...base,strikes:0},4242,5000);
 assert.equal(started.pid,4242);
 assert.equal(started.startedAt,5000);
 assert.equal(started.at,5000);
 assert.equal('args' in started,false,'the supervisor attaches the argument list it launched with');
 const failed=recordLaunch({...base,strikes:1},0,5000);
 assert.equal(failed.pid,0);
 assert.equal(failed.retryAt,35000);
 const live=recordLaunch({...base,strikes:2},4243,5000);
 assert.equal(live.strikes,2,'an attempt that did start keeps the strikes the crash classification counted');
});

test('an exit note is only trusted for the attempt just watched',()=>{
 const note={at:5000,pid:900,reason:'superseded-owner'};
 assert.deepEqual(benignExitNote(note,{pid:900,startedAt:1000}),{reason:'superseded-owner',at:5000,pid:900});
 assert.equal(benignExitNote(note,{pid:901,startedAt:1000}),null,'another copy\'s note must not excuse this exit');
 assert.equal(benignExitNote(note,{pid:900,startedAt:6000}),null,'a note written before the launch started is stale');
 assert.equal(benignExitNote({...note,reason:'exception'},{pid:900}),null);
 assert.equal(benignExitNote(null,{pid:900}),null);
 assert.deepEqual(benignExitNote(note,{}),{reason:'superseded-owner',at:5000,pid:900},'no fence available: accept by reason');
 for (const reason of ['duplicate-instance','superseded-owner','paused','invalid-options-or-help']) assert.ok(benignExitReasons.has(reason));
});

test('a cloud-run-launched worker\'s note is accepted despite the runner pid launch history holds',()=>{
 const note={at:5000,pid:800,reason:'paused',args:['--x']};
 assert.deepEqual(benignExitNote(note,{pid:900,startedAt:1000,cloudRun:true}),{reason:'paused',at:5000,pid:800});
 assert.equal(benignExitNote(note,{pid:900,startedAt:1000}),null,'without the cloud-run marker a different pid is another copy');
 assert.equal(benignExitNote(note,{pid:900,startedAt:6000,cloudRun:true}),null,'a note written before the launch started is stale');
});

test('a bare relaunch inherits the recorded arguments of the current reset',()=>{
 const history=new Map();
 history.set('a',{script:'spend-hacknet-hashes.js',args:['--spend-on-server','phantasy'],at:1000});
 history.set('b',{script:'spend-hacknet-hashes.js',args:['--spend-on-server','n00dles'],at:3000,startedAt:3000});
 assert.deepEqual(recordedArgs(history,'spend-hacknet-hashes.js',0),['--spend-on-server','n00dles'],'most recent launch wins');
 assert.deepEqual(recordedArgs(history,'/tasks/spend-hacknet-hashes.js',0),['--spend-on-server','n00dles'],'the path form resolves to the same script');
 assert.equal(recordedArgs(history,'spend-hacknet-hashes.js',3500),null,'arguments from before the reset are not reused');
 assert.equal(recordedArgs(history,'work-for-factions.js',0),null);
 assert.equal(recordedArgs(new Map([['c',{script:'spend-hacknet-hashes.js',args:[],at:4000}]]),'spend-hacknet-hashes.js',0),null,'an empty launch is not a policy to restore');
 assert.equal(recordedArgs(undefined,'spend-hacknet-hashes.js'),null);
});

test('the scripts that arbitrate ownership themselves are registered',()=>{
 assert.ok(singleInstanceScripts.has('work-for-factions.js'));
 assert.ok(singleInstanceScripts.has('spend-hacknet-hashes.js'));
 assert.equal(singleInstanceScripts.has('daemon.js'),false);
 assert.equal(launchCooldownKey('/spend-hacknet-hashes.js',[]),'spend-hacknet-hashes.js []');
 assert.equal(launchCooldownKey('/spend-hacknet-hashes.js',['--automatic']),'spend-hacknet-hashes.js ["--automatic"]');
});
