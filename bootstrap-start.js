import {reclaimStartupHelpers,supervisorDeferred} from './core-startup-policy.js';
import {isScriptPaused,sweepExpiredPauses} from './automation-control.js';
import {activityBusy} from './activity-coordination.js';
import {maintenanceRequested} from './runtime-policy.js';
import {achievementActionAllowed} from './achievement-policy.js';
import {claimSpending} from './spending-policy.js';
/** Persistent post-reset recovery. Never yield the controller's place to optional helpers.
 * The Remote API agent is the control channel every other recovery decision is observed through, and nothing else
 * restores it: autopilot is the only other launcher, so a reset that takes both down leaves the bridge reporting
 * `connected: true, workerOnline: false` for as long as nobody notices. Ensure it before the protected-activity
 * guard — a casino or install phase should not be able to hide the agent's absence either. */
export function ensureRemoteWorker(ns,processes,result) {
 const name='remote-api-agent.js';
 const running=processes.find(p=>p.filename.replace(/^\//,'')===name);
 if(running){result.agent={script:name,pid:running.pid,state:'running'};return;}
 if(isScriptPaused(ns,name)){result.agent={script:name,state:'paused'};return;}
 const required=ns.getScriptRam(name,'home');
 if(!(required>0)||!Number.isFinite(required)){result.agent={script:name,state:'missing-or-uncompiled'};return;}
 reclaimStartupHelpers(ns,required+16);
 const free=ns.getServerMaxRam('home')-ns.getServerUsedRam('home');
 if(required+16>free){result.agent={script:name,state:'waiting-for-ram',required,free};return;}
 const pid=ns.run(name,1,'--protocol-version',2);
 result.agent={script:name,pid,state:pid?'starting':'retrying'};
}
/** The supervisor is what restarts everything else, and casino.js now spares it, so a running casino must not leave
 * the fleet unsupervised for the whole phase — that cost fourteen managers waiting, no crash recovery and a dashboard
 * 394 s stale three minutes after an install. ascend.js stays a hard stop: it kills everything but the Remote API
 * agent, so a supervisor started during it would simply die. */
export function ensureSupervisor(ns,processes,result) {
 const name='reliability-manager.js';
 const running=processes.find(p=>p.filename.replace(/^\//,'')===name);
 if(running){result.supervisor={script:name,pid:running.pid,state:'running'};return;}
 if(isScriptPaused(ns,name)){result.supervisor={script:name,state:'paused'};return;}
 if(supervisorDeferred(ns.getServerMaxRam('home'))){result.supervisor={script:name,state:'deferred'};return;}
 const required=ns.getScriptRam(name,'home');
 if(!(required>0)||!Number.isFinite(required)){result.supervisor={script:name,state:'missing-or-uncompiled'};return;}
 reclaimStartupHelpers(ns,required+16);
 const free=ns.getServerMaxRam('home')-ns.getServerUsedRam('home');
 if(required+16>free){result.supervisor={script:name,state:'waiting-for-ram',required,free};return;}
 const pid=ns.run(name,1);
 result.supervisor={script:name,pid,state:pid?'starting':'retrying'};
}
export async function startupControllerTick(ns) {
 const processes=[...ns.ps('home'),...(()=>{try{ns.disableLog?.('scan');return ns.scan('home').filter(h=>h.startsWith('cloud-run')).flatMap(h=>ns.ps(h));}catch{return [];}})()],reset=ns.getResetInfo();
 let transition;try{transition=JSON.parse(ns.read('tasks/progression-transition.json'));}catch{}
 const result={at:Date.now(),ownerPid:ns.pid,nodeReset:reset.lastNodeReset,augReset:reset.lastAugReset,controllers:[]};
 ensureRemoteWorker(ns,processes,result);
 ensureBn9FreeServerReset(ns,reset,processes,result);
 const bare=p=>p.filename.replace(/^\//,''),casino=processes.some(p=>bare(p)==='casino.js'),ascend=processes.some(p=>bare(p)==='ascend.js');
 if(casino&&!ascend)ensureSupervisor(ns,processes,result);
 if(maintenanceRequested(ns)||activityBusy(ns)||transition?.expiresAt>Date.now()&&ns.isRunning(transition.ownerPid)||casino||ascend)
  return {...result,state:'protected-activity'};
 for(const script of ['autopilot.js','reliability-manager.js']){
  const running=[...ns.ps('home'),...(()=>{try{ns.disableLog?.('scan');return ns.scan('home').filter(h=>h.startsWith('cloud-run')).flatMap(h=>ns.ps(h));}catch{return [];}})()].find(p=>p.filename.replace(/^\//,'')===script);
  if(running){result.controllers.push({script,pid:running.pid,state:'running'});continue;}
  if(isScriptPaused(ns,script)){result.controllers.push({script,state:'paused'});continue;}
  if(script==='reliability-manager.js'&&supervisorDeferred(ns.getServerMaxRam('home'))){result.controllers.push({script,state:'deferred'});continue;}
  const required=ns.getScriptRam(script,'home');
  if(Number.isFinite(required)&&required>0)reclaimStartupHelpers(ns,required+16);
  const free=ns.getServerMaxRam('home')-ns.getServerUsedRam('home');
  if(!(required>0)||!Number.isFinite(required)){result.controllers.push({script,state:'missing-or-uncompiled'});break;}
  // Keep room for the small native workers used during controller initialization.
  if(required+16>free){result.controllers.push({script,state:'waiting-for-ram',required,free});break;}
  const pid=ns.run(script,1);
  result.controllers.push({script,pid,state:pid?'starting':'retrying'});
  // Observe the next native process list on the next pass; a PID alone is not readiness.
  break;
 }
 const state=result.controllers.length===2&&result.controllers.every(c=>['running','paused','deferred'].includes(c.state))?'monitoring':'recovering';
 if(state==='monitoring')ensureStatusAgent(ns,processes,result);
 return {...result,state};
}
/** SF9.3 grants a hacknet server at BitNode start that is lost at the first augmentation reset. Under CHALLENGE_BN9 its
 * overflow (including while the game is closed) becomes Hacknet income and fails the challenge (2026-12-16/17), so soft
 * reset once, before any install, to drop it. The worker checks for the server itself; this only decides when to ask. */
export const bn9ResetWorker='Tasks/bn9-free-server-reset.js';
export function ensureBn9FreeServerReset(ns,reset,processes,result) {
 if(reset?.currentNode!==9||reset.lastAugReset!==reset.lastNodeReset)return;
 let profile;try{profile=JSON.parse(ns.read('tasks/achievement-profile.json'));}catch{}
 if(!(profile?.active===true&&profile.id==='CHALLENGE_BN9'&&profile.nodeReset===reset.lastNodeReset))return;
 if(processes.some(p=>p.filename.replace(/^\//,'')===bn9ResetWorker)){result.bn9Reset={state:'running'};return;}
 const pid=ns.run(bn9ResetWorker,1);
 result.bn9Reset={state:pid?'starting':'retrying',pid};
}
/** bb-api status/command agent: ascend.js kills every script but the Remote API agent, so the feed died at each
 * install (2026-12-08/09). Relaunch it once the controllers are up, never at their expense. */
export function ensureStatusAgent(ns,processes,result) {
 const name='api-status.js';
 if(processes.some(p=>p.filename.replace(/^\//,'')===name)){result.statusAgent={script:name,state:'running'};return;}
 if(isScriptPaused(ns,name)){result.statusAgent={script:name,state:'paused'};return;}
 const required=ns.getScriptRam(name,'home');
 if(!(required>0)||!Number.isFinite(required)){result.statusAgent={script:name,state:'missing-or-uncompiled'};return;}
 const free=ns.getServerMaxRam('home')-ns.getServerUsedRam('home');
 if(required+16>free){result.statusAgent={script:name,state:'waiting-for-ram',required,free};return;}
 const pid=ns.run(name,1);
 result.statusAgent={script:name,pid,state:pid?'starting':'retrying'};
}
export async function main(ns) {
 ns.disableLog('ALL');
 if([...ns.ps('home'),...(()=>{try{ns.disableLog?.('scan');return ns.scan('home').filter(h=>h.startsWith('cloud-run')).flatMap(h=>ns.ps(h));}catch{return [];}})()].some(p=>p.filename.replace(/^\//,'')==='bootstrap-start.js'&&p.pid!==ns.pid))return;
 while(!isScriptPaused(ns,'bootstrap-start.js')){
  try{
   try{const removed=sweepExpiredPauses(ns);if(removed.length)ns.print('Cleared expired pause flags: '+removed.join(', '));}catch{/* Never block recovery. */}
   const status=await startupControllerTick(ns);
   await ns.write('tasks/bootstrap-start.json',JSON.stringify(status),'w');
   const running=[...ns.ps('home'),...(()=>{try{ns.disableLog?.('scan');return ns.scan('home').filter(h=>h.startsWith('cloud-run')).flatMap(h=>ns.ps(h));}catch{return [];}})()];
   const reset=ns.getResetInfo();
   // Home RAM upgrades must continue even while an activity holds the player: buying RAM never
   // interrupts work, and the daemon (the other buyer) cannot start without the RAM in the first
   // place. Leaving this inside the protected-activity guard stranded nodes at 128 GB.
   try{
    if(!isScriptPaused(ns,'Tasks/ram-manager.js')&&!reset.bitNodeOptions?.restrictHomePCUpgrade&&achievementActionAllowed(ns,'homeRam')){
     const cost=ns.singularity.getUpgradeHomeRamCost(),reserve=Math.max(200000,Number(ns.read('reserve.txt'))||0);
     if(Number.isFinite(cost)&&cost>0&&ns.getServerMoneyAvailable('home')>=cost+reserve&&claimSpending(ns,'home',cost))ns.singularity.upgradeHomeRam();
    }
   }catch{/* Singularity may be unavailable. */}
   if(status.state!=='protected-activity'){
    if(!isScriptPaused(ns,'autopilot.js')&&!running.some(p=>p.filename.replace(/^\//,'')==='autopilot.js')){
     if(!isScriptPaused(ns,'daemon.js')&&achievementActionAllowed(ns,'hacking'))try{
      if(!ns.hasRootAccess('n00dles'))ns.nuke('n00dles');
      if(ns.getServerSecurityLevel('n00dles')>ns.getServerMinSecurityLevel('n00dles')+5)await ns.weaken('n00dles');
      else if(ns.getServerMoneyAvailable('n00dles')<ns.getServerMaxMoney('n00dles')*.5)await ns.grow('n00dles');
      else await ns.hack('n00dles');
     }catch{/* Missing target or access: retry controllers after a bounded sleep. */}
    }
   }
  }catch(error){ns.print('Startup recovery: '+String(error));}
  await ns.sleep(5000);
 }
}
