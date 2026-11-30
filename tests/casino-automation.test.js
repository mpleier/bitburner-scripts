import {readFileSync as readCasinoSource} from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {casinoOptionsError,casinoHookArgs,casinoWager,casinoRoundDelta,parseDealerRank,blackjackShouldHit,casinoReactHandler,casinoUiEvent,performCasinoUiAction,stopCasinoCompetitors,stopCasinoFocusCompetitors,casinoStubbornProcesses,casinoRetryPending,casinoControlAllowed,reloadCasinoWindow,launchCasinoHook} from '../casino-policy.js';
test('casino wager is a positive affordable integer and never exceeds the game limit',()=>{
 for(const [wallet,expected] of [[0,0],[.9,0],[1,1],[2,1],[100,90],[1e9,100e6],[NaN,0],[Infinity,0]])assert.equal(casinoWager(wallet),expected);
 assert.ok(casinoOptionsError({'save-sleep-time':-1,'click-sleep-time':5,'find-sleep-time':0}));
});
test('casino accounting uses actual earnings and distinguishes blackjack payout',()=>{
 assert.equal(casinoRoundDelta('win',100,1000,1150),150);
 assert.equal(casinoRoundDelta('win',100,undefined,undefined,true),150);
 assert.equal(casinoRoundDelta('win',100,undefined,undefined),100);
 assert.equal(casinoRoundDelta('lose',100,undefined,undefined),-100);
 assert.equal(casinoRoundDelta('tie',100,undefined,undefined),0);
});
test('dealer ranks are read as complete cards including tens, face cards and aces',()=>{
 for(const [rank,value] of [['10',10],['K',10],['Q',10],['J',10],['A',11],['2',2],['10♠',10]])assert.equal(parseDealerRank(rank),value);
 assert.throws(()=>parseDealerRank('-'));assert.throws(()=>parseDealerRank('Dealer'));
});
test('blackjack decisions handle hard hands, soft hands and basic mode',()=>{
 assert.equal(blackjackShouldHit('Count: 12',4),false);assert.equal(blackjackShouldHit('Count: 12',2),true);
 assert.equal(blackjackShouldHit('Count: 16',6),false);assert.equal(blackjackShouldHit('Count: 16',10),true);
 assert.equal(blackjackShouldHit('Count: 8 or 18',8),false);assert.equal(blackjackShouldHit('Count: 8 or 18',9),true);
 assert.equal(blackjackShouldHit('Count: 9 or 19',11),false);assert.equal(blackjackShouldHit('Count: 7 or 17',6),true);
 assert.equal(blackjackShouldHit('Count: 7 or 17',6,true),false);assert.throws(()=>blackjackShouldHit('Count: ?',6));
});
test('casino handlers use React property names instead of object insertion order',async()=>{
 let clicks=0,text='';const button={irrelevant:1,isConnected:true,__reactProps$random:{onClick:event=>{assert.equal(event.currentTarget,button);assert.equal(event.isTrusted,true);clicks++;},onChange:event=>{text=event.target.value;}}};
 await casinoUiEvent(button,'onClick');await casinoUiEvent(button,'onChange','123');assert.equal(clicks,1);assert.equal(text,'123');
 button.isConnected=false;assert.throws(()=>casinoReactHandler(button,'onClick'));
 assert.throws(()=>casinoReactHandler({disabled:true,__reactProps$x:{onClick(){}}},'onClick'));
});
test('casino supports current element Fiber props and rejects unrelated ancestor handlers',()=>{
 const button={};const handler=()=>{};button.__reactFiber$x={stateNode:button,memoizedProps:{onClick:handler}};
 assert.equal(casinoReactHandler(button,'onClick'),handler);
 button.__reactFiber$x.stateNode={};assert.throws(()=>casinoReactHandler(button,'onClick'));
});
test('casino cleanup preserves its own process, its helper, and Remote API connectivity',()=>{
 const killed=[];const processes=[{pid:1,filename:'casino.js'},{pid:2,filename:'Temp/helper.js'},{pid:3,filename:'remote-api-agent.js'},{pid:4,filename:'daemon.js'},{pid:5,filename:'remote-control/job.js'},{pid:6,filename:'autopilot.js'}];
 const ns={pid:2,ps:()=>processes,kill:pid=>{killed.push(pid);return true;}};
 assert.deepEqual(stopCasinoCompetitors(ns,1),[{pid:4,stopped:true}]);assert.deepEqual(killed,[4]);
 const generated=new Function('ns','pid','return ('+stopCasinoCompetitors.toString()+')(ns,pid)');assert.deepEqual(generated(ns,1),[{pid:4,stopped:true}]);
});
test('casino cleanup spares the supervisor so the fleet is not unsupervised for the whole phase',()=>{
 // bootstrap-start refuses to start anything while casino runs, so a killed supervisor meant no crash recovery and
 // a dashboard that went 394 s stale minutes after an install.
 const killed=[];const processes=[{pid:1,filename:'casino.js'},{pid:2,filename:'reliability-manager.js'},{pid:3,filename:'/reliability-manager.js'},{pid:4,filename:'daemon.js'}];
 const ns={pid:9,ps:()=>processes,kill:pid=>{killed.push(pid);return true;}};
 assert.deepEqual(stopCasinoCompetitors(ns,1),[{pid:4,stopped:true}]);
 assert.deepEqual(killed,[4]);
 const generated=new Function('ns','pid','return ('+stopCasinoCompetitors.toString()+')(ns,pid)');
 killed.length=0;assert.deepEqual(generated(ns,1),[{pid:4,stopped:true}]);
});

test('remote-control jobs survive cleanup when their filename carries a leading slash',()=>{
 const killed=[];const processes=[{pid:1,filename:'casino.js'},{pid:2,filename:'/remote-control/job.js'},{pid:3,filename:'/remote-control/results/x.js'},{pid:4,filename:'/remote-api-agent.js'},{pid:5,filename:'/daemon.js'}];
 const ns={pid:9,ps:()=>processes,kill:pid=>{killed.push(pid);return true;}};
 assert.deepEqual(stopCasinoCompetitors(ns,1),[{pid:5,stopped:true}]);
 assert.deepEqual(killed,[5]);
});
test('a script that exits between ps and kill does not abort the casino run',()=>{
 const receipt=[{pid:1,stopped:true},{pid:2,stopped:false},{pid:3,stopped:false}];
 const ns={isRunning:pid=>pid===3};
 assert.deepEqual(casinoStubbornProcesses(ns,receipt),[3]);
 assert.deepEqual(casinoStubbornProcesses(ns,[{pid:2,stopped:false}]),[]);
 assert.deepEqual(casinoStubbornProcesses(ns,null),[]);
});
test('casino focus cleanup stops only work and daemon while preserving controllers',()=>{
 const killed=[];const processes=[{pid:1,filename:'casino.js'},{pid:2,filename:'work-for-factions.js'},{pid:3,filename:'daemon.js'},{pid:4,filename:'gangs.js'},{pid:5,filename:'sleeve.js'},{pid:6,filename:'autopilot.js'},{pid:7,filename:'remote-api-agent.js'}];
 const ns={pid:9,ps:()=>processes,kill:pid=>{killed.push(pid);return true;}};
 assert.deepEqual(stopCasinoFocusCompetitors(ns,1),[ {pid:2,script:'work-for-factions.js',stopped:true},{pid:3,script:'daemon.js',stopped:true} ]);
 assert.deepEqual(killed,[2,3]);
});
test('casino failure cooldown expires and does not affect the next augmentation reset',()=>{
 const record={mode:'failed',augReset:1,retryAt:200};
 assert.equal(casinoRetryPending(record,1,100),true);assert.equal(casinoRetryPending(record,1,200),false);assert.equal(casinoRetryPending(record,2,100),false);
});
test('casino integration refreshes controls, bounds retries, confirms travel and preserves remote files',async()=>{
 const source=await readFile(new URL('../casino.js',import.meta.url),'utf8');
 assert.doesNotMatch(source,/Object.keys\(button\)\[1\]|Object.keys\(input\)\[1\]|!ns.getPlayer\(\).city/);
 assert.match(source,/\['no-deleting-remote-files', true\]/);
 assert.match(source,/let midGameRetries = 0;\s*const roundStarted/);
 assert.match(source,/on-completion-script-args.*|unEscapeArrayArgs/);
 assert.match(source,/stopCasinoCompetitors.toString/);
});

test('casino completion hooks preserve typed arguments and reject invalid forwarded values',()=>{
 assert.deepEqual(casinoHookArgs(['["--x",42,true]']),['--x',42,true]);
 assert.deepEqual(casinoHookArgs(['"--x"',42,false]),['--x',42,false]);
 assert.throws(()=>casinoHookArgs([null]));assert.throws(()=>casinoHookArgs(['[invalid]']));
});


test('casino control guards reject paused scripts, dead parents, and a different active transition',()=>{
 const ns={read:()=>'',isRunning:()=>true};assert.equal(casinoControlAllowed(ns,1),true);
 assert.equal(casinoControlAllowed({...ns,isRunning:()=>false},1),false);
 assert.equal(casinoControlAllowed({...ns,read:()=> 'true'},1),false);
 assert.equal(casinoControlAllowed({...ns,read:f=>f.includes('transition')?JSON.stringify({ownerPid:2,expiresAt:Date.now()+10000}):''},1),false);
});

test('failed casino reloads stop at the attempt limit and restore the unload handler',async()=>{
 let calls=0;const previous=()=>true,win={onbeforeunload:previous,location:{reload(){calls++;}}};
 await assert.rejects(()=>reloadCasinoWindow({sleep:async()=>{},print:()=>{}},win,0,()=>true,2),/after 2 attempts/);
 assert.equal(calls,2);assert.equal(win.onbeforeunload,previous);
});

test('casino reload cancellation prevents another refresh and restores the unload handler',async()=>{
 let checks=0,calls=0;const previous=()=>true,win={onbeforeunload:previous,location:{reload(){calls++;}}};
 await assert.rejects(()=>reloadCasinoWindow({sleep:async()=>{},print:()=>{}},win,0,()=>++checks<3),/control lost/);
 assert.equal(calls,1);assert.equal(win.onbeforeunload,previous);
});

test('completion hooks can release casino RAM through spawn without duplicate launches',()=>{
 const calls=[],ns={ps:()=>[],run:()=>0,getHostname:()=> 'home',getScriptName:()=> 'casino.js',getScriptRam:s=>s==='casino.js'?4:6,getServerMaxRam:()=>8,getServerUsedRam:()=>6,spawn:(s,o,...args)=>calls.push({s,o,args})};
 assert.equal(launchCasinoHook(ns,'autopilot.js',['--x',true]),'spawned');assert.deepEqual(calls[0],{s:'autopilot.js',o:{threads:1,spawnDelay:1},args:['--x',true]});
 assert.equal(launchCasinoHook({...ns,ps:()=>[{filename:'autopilot.js'}]},'autopilot.js',[]),'already-running');
 assert.equal(launchCasinoHook({...ns,getScriptRam:s=>s==='casino.js'?4:20},'missing.js',[]),'failed');
});

test('casino integration cancels lookup retries, bounds modal dismissal and checks actual completion earnings',async()=>{
 const source=await readFile(new URL('../casino.js',import.meta.url),'utf8');
 assert.match(source,/while \(attempts\+\+ < maxRetries\) \{\s*assertControl/);
 assert.match(source,/closed\+\+>=8/);assert.match(source,/settleUntil=Date.now\(\)\+750/);assert.match(source,/casinoEarnings\(\)>1e10 \|\| await checkForKickedOut|casinoEarnings\(\) >= 1e10/);
 assert.match(source,/e\?\.name==='CasinoControlLost'\|\|!expectFailure/);
});


test('casino reacquires a stale control before dispatch and waits for disabled buttons',async()=>{
 let clicks=0,lookups=0,waits=0;
 const fresh={isConnected:true,__reactProps$x:{onClick(){clicks++;}}};
 const stale={isConnected:false};
 const disabled={disabled:true};
 await performCasinoUiAction(()=>[stale,disabled,fresh][lookups++],'onClick',undefined,
  {assertControl(){},wait:async()=>{waits++;}});
 assert.equal(lookups,3);assert.equal(waits,2);assert.equal(clicks,1);
});

test('casino accepts an optional modal that disappears before dismissal',async()=>{
 let waits=0;
 assert.equal(await performCasinoUiAction(()=>null,'onClick',undefined,
  {assertControl(){},wait:async()=>{waits++;},optional:true}),false);
 assert.equal(waits,0);
});

test('casino never retries an event after dispatch even if the handler throws',async()=>{
 let clicks=0;
 const element={__reactProps$x:{onClick(){clicks++;const error=new Error('render failed');error.name='CasinoUiUnavailable';throw error;}}};
 await assert.rejects(()=>performCasinoUiAction(()=>element,'onClick',undefined,
  {assertControl(){},wait:async()=>{throw new Error('must not retry');}}),/render failed/);
 assert.equal(clicks,1);
});

test('casino unavailable controls have a bounded retry limit and typed failure',async()=>{
 let lookups=0,waits=0;
 await assert.rejects(()=>performCasinoUiAction(()=>{lookups++;return null;},'onClick',undefined,
  {assertControl(){},wait:async()=>{waits++;}}),{name:'CasinoUiUnavailable'});
 assert.equal(lookups,5);assert.equal(waits,4);
});

test('casino cancellation interrupts UI recovery before another lookup or click',async()=>{
 let allowed=true,lookups=0;
 await assert.rejects(()=>performCasinoUiAction(()=>{lookups++;return null;},'onClick',undefined,
  {assertControl(){if(!allowed){const error=new Error('paused');error.name='CasinoControlLost';throw error;}},wait:async()=>{allowed=false;}}),{name:'CasinoControlLost'});
 assert.equal(lookups,1);
});

test('casino startup handles unavailable UI without a runtime modal and records the reason',async()=>{
 const source=await readFile(new URL('../casino.js',import.meta.url),'utf8');
 assert.match(source,/await click\(closeModal, true\)/);
 assert.match(source,/elementPaths\.set\(element, xpath\)/);
 assert.match(source,/xpath \? internalFind\(xpath\) : button/);
 assert.match(source,/catch\(error\)\{if\(error\?\.name==='CasinoUiUnavailable'\)/);
 assert.match(source,/failureReason\?\{reason:failureReason\}/);
});
test('the casino leaves darknet-manager running so darknet income continues', () => {
 const killed = [];
 const ns = {pid: 2, ps: () => [{pid: 3, filename: 'darknet-manager.js'}, {pid: 4, filename: 'gangs.js'}, {pid: 5, filename: '/darknet-manager.js'}], kill: pid => (killed.push(pid), true)};
 assert.deepEqual(stopCasinoCompetitors(ns, 1), [{pid: 4, stopped: true}]);
 const generated = new Function('ns', 'pid', 'return (' + stopCasinoCompetitors.toString() + ')(ns,pid)');
 killed.length = 0; generated(ns, 1); assert.deepEqual(killed, [4]);
});
test('casino defaults reload after a short drawdown instead of riding out 30 lost bets', () => {
 const s = readCasinoSource(new URL('../casino.js', import.meta.url), 'utf8');
 assert.match(s, /\['save-every-wins', 2\]/);
 assert.match(s, /\['reload-loss-bets', 3\]/);
});
