import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {daedalusEntryEtaMs,planRedPill} from '../red-pill-policy.js';
import {estimateDaemonRoute,nodeRouteSnapshotSource,routeRequiredExperience} from '../node-route-policy.js';

const hour=3600000,augReset=1_000_000;
const training=seconds=>Object.fromEntries(['strength','defense','dexterity','agility'].map(k=>[k,{need:seconds*1000,rate:1000}]));
const snap=(patch={})=>({singularityKnown:true,daedalus:false,hasRedPill:false,queuedRedPill:false,installedAugs:65,daedalusAugsRequired:30,
 hacking:160,combatReady:false,worth:2e9,augReset,at:augReset+20*60000,combatTraining:training(1800),...patch});
const close=(actual,expected,tolerance=1e-9)=>assert.ok(Math.abs(actual-expected)<=Math.max(1,Math.abs(expected))*tolerance,`${actual} != ${expected}`);

test('Daedalus entry takes the faster hacking path at the published XP rate and records it',()=>{
 const mult=10,required=routeRequiredExperience(2500,mult),rate=required/3600;
 const s=snap({hacking:160,exp:0,hackMult:mult});
 const observation={xpModes:{xp:{rate}}};
 close(daedalusEntryEtaMs(s,observation),3600000);
 const published=snap({hacking:160,exp:0,hackMult:mult,hackingXpRate:rate});
 close(daedalusEntryEtaMs(published),3600000);
 const cashRate=(100e9-2e9)/(3*3600);
 const committed=planRedPill(s,{cashRate,xpModes:{xp:{rate}}});
 assert.equal(committed.stage,'commit');
 assert.equal(committed.entryPath,'hacking');
 close(committed.entryEtaMs,3600000);
 assert.match(committed.reason,/Committed to Daedalus: hacking 2500 in ~1\.0h, \$100b in ~3\.0h/);
});

test('combat remains the recorded path when it is faster or hacking rate is unknown',()=>{
 const s=snap({hacking:160,exp:0,hackMult:1});
 close(daedalusEntryEtaMs(s,{xpModes:{xp:{rate:1}}}),4*1800*1000);
 const committed=planRedPill(s,{cashRate:(100e9-2e9)/(3*3600)});
 assert.equal(committed.entryPath,'combat');
 assert.match(committed.reason,/Committed to Daedalus: 1,500 combat in ~2\.0h/);
 assert.equal(daedalusEntryEtaMs(snap({combatReady:true})),0);
 assert.equal(planRedPill(snap({combatReady:true}),{}).stage,'join');
 assert.equal(daedalusEntryEtaMs(snap({combatTraining:undefined})),null);
});

test('planned hacking augmentations lower the post-install required experience and ETA',()=>{
 const currentMult=1,projectedMult=10;
 const requiredCurrent=routeRequiredExperience(2500,currentMult),requiredPost=routeRequiredExperience(2500,projectedMult);
 const rate=requiredCurrent/3600;
 assert.ok(requiredPost<requiredCurrent/1e20,'required experience collapses as the multiplier rises');
 const base=daedalusEntryEtaMs(snap({hacking:100,exp:0,hackMult:currentMult}),{xpModes:{xp:{rate}}});
 close(base,3600000);
 const planned=daedalusEntryEtaMs(snap({hacking:100,exp:0,hackMult:currentMult,plannedAugmentations:[{name:'Hack',stats:{hacking:projectedMult}}]}),
  {xpModes:{xp:{rate}}});
 close(planned,requiredPost/rate*1000);
 assert.ok(planned<base);
 const direct=daedalusEntryEtaMs(snap({hacking:100,exp:0,hackMult:1,postInstallHackMult:projectedMult}),{xpModes:{xp:{rate}}});
 close(direct,requiredPost/rate*1000);
});

test('stale or sampling XP observations cannot create a hacking ETA',()=>{
 const mult=10,required=routeRequiredExperience(2500,mult),rate=required/3600;
 const s=snap({hacking:160,exp:0,hackMult:mult,combatTraining:undefined});
 assert.equal(daedalusEntryEtaMs(s,{xpModes:{xp:{at:s.at-11*60000,rate}}}),null);
 assert.equal(daedalusEntryEtaMs(s,{xpModes:{xp:{at:s.at,rate,sampling:true}}}),null);
 assert.equal(daedalusEntryEtaMs(s,{xpModes:{xp:{at:s.at+1,rate}}}),null);
 close(daedalusEntryEtaMs(s,{xpModes:{xp:{at:s.at,rate}}}),3600000);
 assert.equal(daedalusEntryEtaMs(s),null);
});

test('snapshot source reads overview XP rates and derives the World Daemon target from its difficulty',()=>{
 const now=Date.now();
 const player={exp:{hacking:1234,strength:100,defense:100,dexterity:100,agility:100},
  skills:{hacking:100,strength:80,defense:80,dexterity:80,agility:80},
  mults:{hacking:1,hacking_exp:1,faction_rep:1,strength:1,defense:1,dexterity:1,agility:1},money:0,city:'Aevum',factions:[]};
 const ns={getPlayer:()=>player,getResetInfo:()=>({lastAugReset:1,lastNodeReset:1,currentNode:9,ownedAugs:{}}),
  serverExists:()=>false,ps:()=>[],fileExists:()=>false,getServerMaxRam:()=>0,getServerUsedRam:()=>0,
  read:file=>file==='tasks/overview-status.json'?JSON.stringify({at:now,rates:{xp:4321,sampling:false},hasRedPill:false}):''};
 const s=vm.runInNewContext(nodeRouteSnapshotSource(false,false,{HackingLevelMultiplier:1,WorldDaemonDifficulty:2}),{ns});
 assert.equal(s.hackingXpRate,4321);
 assert.equal(s.wdHack,6000);
 ns.serverExists=()=>true;ns.getServerRequiredHackingLevel=()=>400;
 const native=vm.runInNewContext(nodeRouteSnapshotSource(false,false,{HackingLevelMultiplier:1,WorldDaemonDifficulty:2}),{ns});
 assert.equal(native.wdHack,400);
});

test('route stages and World Daemon estimates use the hacking path and planned multiplier',()=>{
 const mult=10,required=routeRequiredExperience(2500,mult),rate=required/3600;
 const prerequisite=estimateDaemonRoute(snap({hacking:160,exp:0,hackMult:mult}),{xpModes:{xp:{rate}}});
 const stage=prerequisite.stages.find(item=>item.name==='Daedalus entry stats');
 assert.equal(stage.path,'hacking');assert.equal(stage.entryPath,'hacking');
 close(stage.etaMs,3600000);
 const at=1_000_000;
 const s={hasRedPill:true,hacking:100,wdHack:200,hackMult:1,exp:0,at,xpMode:'xp'};
 const observation={xpModes:{xp:{at,rate:100,low:75,high:125}}};
 const current=estimateDaemonRoute(s,observation);
 assert.equal(current.actionable,true);
 close(current.xpGap,routeRequiredExperience(200,1));
 const planned=estimateDaemonRoute({...s,plannedAugmentations:[{stats:{hacking:2}}]},observation);
 assert.equal(planned.xpMultiplier,2);
 close(planned.xpGap,routeRequiredExperience(200,2));
 assert.ok(planned.etaMs<current.etaMs);
});
