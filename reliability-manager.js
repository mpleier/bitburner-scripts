import {gangAggressionGuardSource} from './gang-aggression-policy.js';
import {sampleDarknetObservations} from './darknet-observation-policy.js';
import {readHgwTimeline} from './hgw-timeline-policy.js';
import {guardGangWarfare} from './gang-safety-policy.js';
import {readHackingProcessBudget} from './hacking-process-policy.js';
import {readBackgroundHealth} from './background-job-policy.js';
import {currentCloudPurchase} from './cloud-status-policy.js';
import {collectControllerDiagnostics} from './diagnostic-cadence-policy.js';
import {upgradeRemoteWorker} from './remote-worker-policy.js';
import {commandPolicyVersion} from './remote-api-command.js';
import {boundedDiagnostics,freshValue} from './diagnostics-policy.js';
import {darknetRefreshEvidence} from './darknet-refresh-policy.js';
import {darknetCapabilityContext} from './darknet-observation-policy.js';
import {hackingDrainActive} from './hacking-drain-policy.js';
import {collectHashSpendingStatus,readHashPurchaseMonitor} from './hash-spending-policy.js';
import {homeRamReserve,reclaimHomeRam} from './home-ram-policy.js';
import {staleOwnerFiles,staleResultFiles,staleReceipts,staleDarknetState} from './leak-cleanup-policy.js';
import {supervisorHandoffStatus,controllerReloadBlocked,automationReloadReady,maintenanceReloadJobs,maintenanceLease,supervisorUpdatePlan,handoffSupervisor,registerAutomation,automationHeartbeat,watchedScripts,statusFiles,runtimeHash,scriptSignature,recoveryDecision,dashboardRows} from './runtime-policy.js';
import {isScriptPaused} from './automation-control.js';
import {activityRecord} from './activity-coordination.js';
import {getNsDataThroughFile} from './helpers.js';
import {autopilotSourceFiles} from './autopilot-policy.js';
// Updates use a debounced self-handoff so the supervisor can adopt synchronized dependencies.
export async function main(ns){
 ns.disableLog('ALL');if([...ns.ps('home'),...(()=>{try{ns.disableLog?.('scan');return ns.scan('home').filter(h=>h.startsWith('cloud-run')).flatMap(h=>ns.ps(h));}catch{return [];}})()].some(p=>p.filename===ns.getScriptName()&&p.pid!==ns.pid))return;
 registerAutomation(ns);
 const launchedSignature=scriptSignature(ns,ns.getScriptName());
 const reset=ns.getResetInfo(),access=autopilotSourceFiles(reset),seen=new Map(),failures=new Map(),pending=new Map();
 let nextDarknetObservation=0,leakPruneAt=0;
 let maintenanceStartedAt=0,maintenanceWarnAt=0; // Continuous demand age, so a re-arming queue cannot hold the lease
 let fileAudit=null,diagnosticState=null,gangOwnerKey=null,gangObservedAt=Date.now(),gangSafety=null;
 const read=file=>{try{return JSON.parse(ns.read(file));}catch{return null;}};
 ns.atExit(()=>{try{if(read('tasks/automation-maintenance.json')?.ownerPid===ns.pid)ns.rm('tasks/automation-maintenance.json');}catch{}});
 while(!isScriptPaused(ns,ns.getScriptName())){
  try{
   automationHeartbeat(ns);
   reclaimHomeRam(ns,0,homeRamReserve(ns));
   const now=Date.now(),processes=[...ns.ps('home'),...(()=>{try{ns.disableLog?.('scan');return ns.scan('home').filter(h=>h.startsWith('cloud-run')).flatMap(h=>ns.ps(h));}catch{return [];}})()],sourceCache=new Map(),statusCache=new Map();
   if(now>=nextDarknetObservation){
    nextDarknetObservation=now+30000;
    try{await sampleDarknetObservations(ns,getNsDataThroughFile);}catch(error){ns.print('Dark Net observation deferred: '+String(error));}
   }
   const gangKey=processes.filter(p=>p.filename.replace(/^\//,'')==='gangs.js').map(p=>p.pid).sort().join(',');
   if(gangKey!==gangOwnerKey){gangOwnerKey=gangKey;gangObservedAt=now;}
   if(access[2]||reset.currentNode===2)try{
    const conditionalGuard=read('tasks/gang-warfare-lease.json')?.conditionalAggression===true;
    try{
     gangSafety=await getNsDataThroughFile(ns,`(${guardGangWarfare.toString()})(ns,ns.args[0],Date.now(),(${conditionalGuard?gangAggressionGuardSource():'null'}))`,'/Temp/gang-warfare-guard.txt',[gangObservedAt]);
     await ns.write('tasks/gang-aggression-guard.json',JSON.stringify({schemaVersion:1,available:conditionalGuard,ownerPid:ns.pid,at:Date.now(),nodeReset:reset.lastNodeReset,augReset:reset.lastAugReset}),'w');
    }catch(error){
     if(!conditionalGuard)throw error;
     await ns.write('tasks/gang-aggression-guard.json',JSON.stringify({schemaVersion:1,available:false,ownerPid:ns.pid,at:Date.now(),nodeReset:reset.lastNodeReset,augReset:reset.lastAugReset}),'w');
     gangSafety=await getNsDataThroughFile(ns,`(${guardGangWarfare.toString()})(ns,ns.args[0])`,'/Temp/gang-warfare-guard.txt',[gangObservedAt]);
    }
   }catch(error){gangSafety={state:'unavailable',error:String(error)};}
   const readStatus=file=>{if(!file)return null;if(!statusCache.has(file))statusCache.set(file,read(file));return statusCache.get(file);};
   const livePids=new Set(processes.map(p=>p.pid));for(const pid of seen.keys())if(!livePids.has(pid))seen.delete(pid);for(const [key,history]of failures)if(now-history.at>15*60000)failures.delete(key);
   const drainStatus=read('tasks/hgw-drain-status.json'),drainProtected=hackingDrainActive(drainStatus,reset,processes,now);
   let globalProtection=!!activityRecord(ns)||processes.some(p=>['casino.js','ascend.js'].includes(p.filename));
   const transition=read('tasks/progression-transition.json');globalProtection ||= transition?.expiresAt>now&&ns.isRunning(transition.ownerPid);
   let protectedWork=globalProtection,protectionKnown=true;
   if(access[4])try{const black=access[7]||access[6];protectedWork ||= await getNsDataThroughFile(ns,'["GRAFTING","CREATE_PROGRAM"].includes(ns.singularity.getCurrentWork()?.type)'+(black?' || (ns.bladeburner.inBladeburner()&&/black/i.test(ns.bladeburner.getCurrentAction()?.type||""))':''),'/Temp/reliability-protection.txt');}catch{protectedWork=true;protectionKnown=false;}
   const selfCandidate=supervisorUpdatePlan({previous:read('tasks/reliability-self-update.json'),launchedSignature,
    currentSignature:scriptSignature(ns,ns.getScriptName(),sourceCache),reset,now,protectedWork:globalProtection||!protectionKnown,pendingRestores:[...pending.values()].some(job=>job.stopped),paused:isScriptPaused(ns,ns.getScriptName())});
   const selfUpdate=supervisorHandoffStatus(ns,selfCandidate,{reserve:homeRamReserve(ns),blocked:!!activityRecord(ns)||isScriptPaused(ns,ns.getScriptName())});
   ns.write('tasks/reliability-self-update.json',JSON.stringify({...selfUpdate,pid:ns.pid}),'w');
   if(handoffSupervisor(ns,selfUpdate,{reserve:homeRamReserve(ns),blocked:!!activityRecord(ns)||isScriptPaused(ns,ns.getScriptName())}))return;
   const workerUpgrade=upgradeRemoteWorker(ns,{policy:commandPolicyVersion,signature:scriptSignature(ns,'remote-api-agent.js',sourceCache),reset,now,reserve:homeRamReserve(ns),blocked:globalProtection||!protectionKnown});
   const reloadBlocked=script=>controllerReloadBlocked(script,{protectedWork,globalProtection:globalProtection||!protectionKnown,drainProtected});
   const signatures=new Map(),rows=[];
   for(const p of processes.filter(p=>watchedScripts.includes(p.filename.replace(/^\//,'')))){
    const script=p.filename.replace(/^\//,'');if(!seen.has(p.pid)){let observed=now;if(script==='stats.js')try{observed=now-Math.max(0,ns.getRunningScript(p.pid)?.onlineRunningTime||0)*1000;}catch{}seen.set(p.pid,observed);}
    if(!signatures.has(script))signatures.set(script,scriptSignature(ns,p.filename,sourceCache));
    const key=script+JSON.stringify(p.args)+':'+signatures.get(script),history=failures.get(key)||{count:0,at:now};if(now-history.at>15*60000){history.count=0;history.at=now;}
    const status=readStatus(statusFiles[script]||(script==='stats.js'?'tasks/overview-status.json':null));
    const decision=recoveryDecision({record:read('tasks/runtime/'+p.pid+'.json'),signature:signatures.get(script),observedAt:seen.get(p.pid),now,paused:isScriptPaused(ns,p.filename),protectedWork:reloadBlocked(script),attempts:history.count,statusAt:(status?.pid===p.pid||status?.ownerPid===p.pid)?status.at:null,script,pid:p.pid});
    rows.push({script,pid:p.pid,decision});
    if(['reload','restart-stalled','deferred-protected-work'].includes(decision))pending.set(p.pid,{...p,key,signature:signatures.get(script),history});
    if(['paused','healthy','starting','busy-native','recovery-limit'].includes(decision))pending.delete(p.pid);
   }
   for(const [pid,job]of pending){if(!processes.some(p=>p.pid===pid)&&!job.stopped)pending.delete(pid);}
   const orderedPending=[...pending].sort((a,b)=>Number(b[1].filename==='infiltration-manager.js')-Number(a[1].filename==='infiltration-manager.js'));
   // Advertise only the controller this pass can actually restart, not every
   // queued update. Consumers can then distinguish unrelated maintenance.
   const nextReload=orderedPending.find(([,job])=>!reloadBlocked(job.filename)&&
    (!drainProtected||job.filename.replace(/^\//,'')!=='daemon.js')&&
    !(job.stopped&&[...ns.ps('home'),...(()=>{try{ns.disableLog?.('scan');return ns.scan('home').filter(h=>h.startsWith('cloud-run')).flatMap(h=>ns.ps(h));}catch{return [];}})()].some(p=>p.filename===job.filename&&(job.filename!=='spend-hacknet-hashes.js'||JSON.stringify(p.args)===JSON.stringify(job.args))))&&
    !(activityRecord(ns)&&job.filename!=='stats.js')&&!isScriptPaused(ns,job.filename)&&automationReloadReady(ns,job,homeRamReserve(ns)))?.[1];
   const workPending=maintenanceReloadJobs(ns,nextReload?[nextReload]:[],homeRamReserve(ns),protectedWork);
   const maintenance=maintenanceLease({ownerPid:ns.pid,scripts:workPending.map(p=>p.filename),startedAt:maintenanceStartedAt,now});
   maintenanceStartedAt=maintenance.startedAt;
   if(maintenance.lease)ns.write('tasks/automation-maintenance.json',JSON.stringify(maintenance.lease),'w');else ns.rm('tasks/automation-maintenance.json');
   if(maintenance.suppressed&&now-maintenanceWarnAt>=60000){maintenanceWarnAt=now;ns.print(`WARN: reload queue demanded maintenance for ${Math.round((now-maintenanceStartedAt)/1000)}s without draining (${workPending.map(p=>p.filename).join(', ')}); withholding the lease so dependent controllers can run.`);}
   for(const [pid,job]of orderedPending){
    if(reloadBlocked(job.filename))continue;
    if(drainProtected&&job.filename.replace(/^\//,'')==='daemon.js')continue;
    if(job.stopped&&[...ns.ps('home'),...(()=>{try{ns.disableLog?.('scan');return ns.scan('home').filter(h=>h.startsWith('cloud-run')).flatMap(h=>ns.ps(h));}catch{return [];}})()].some(p=>p.filename===job.filename&&(job.filename!=='spend-hacknet-hashes.js'||JSON.stringify(p.args)===JSON.stringify(job.args)))){pending.delete(pid);continue;}
    if(activityRecord(ns)&&job.filename!=='stats.js')break;
    if(isScriptPaused(ns,job.filename)){pending.delete(pid);continue;}
    if(!automationReloadReady(ns,job,homeRamReserve(ns)))continue;
    if(!job.stopped&&!ns.kill(pid))continue;job.stopped=true;
    const replacement=ns.run(job.filename,job.threads,...job.args);job.history.count++;failures.set(job.key,job.history);
    if(replacement){pending.delete(pid);ns.print('Activated '+job.filename+' (pid '+replacement+').');}else if(job.history.count>=3){pending.delete(pid);ns.print('Could not restore '+job.filename+'; recovery limit reached.');}
    break; // One restart per pass leaves room for startup and priority work.
   }
   // Retain bounded native logs for API diagnostics, including caught errors hidden by health summaries.
   diagnosticState=collectControllerDiagnostics(ns,[...ns.ps('home'),...(()=>{try{ns.disableLog?.('scan');return ns.scan('home').filter(h=>h.startsWith('cloud-run')).flatMap(h=>ns.ps(h));}catch{return [];}})()].filter(p=>watchedScripts.includes(p.filename.replace(/^\//,''))||['remote-api-agent.js','stats.js','reliability-manager.js'].includes(p.filename.replace(/^\//,''))),diagnosticState,now);
   const logs=diagnosticState.logs;
   // Compare script contents without returning source code or runtime data over the status channel.
   if(!fileAudit||now-fileAudit.at>=60000){
    const names=ns.ls('home');
    const files=names.filter(name=>/\.(js|ns|script)$/.test(name)||name==='darknet-candidates.txt').filter(name=>!name.split('/').some(part=>['Temp','temp','tasks','remote-control','node_modules'].includes(part))).map(filename=>{const content=ns.read(filename);return {filename,length:content.length,hash:runtimeHash(content)};});
    fileAudit={at:now,host:'home',files,allNames:names};
   }
   // Per-PID state files outlive the short-lived workers that write them. Left alone they
   // accumulate in the save, and every save re-serializes the whole save, which shows up as
   // multi-second game-loop stalls. Prune only files whose PID is gone, in bounded batches.
   if(now-leakPruneAt>=300000){
    leakPruneAt=now;
    try{
     const names=ns.ls('home'),live=new Set(processes.map(p=>p.pid));let pruned=0;
     for(const name of staleOwnerFiles(names,live,50))if(ns.rm(name,'home'))pruned++;
     const results=names.filter(name=>name.startsWith('remote-control/results/')).map(name=>{let mtime;try{mtime=ns.getFileMetadata(name)?.mtime;}catch{}return{name,mtime};});
     for(const name of staleResultFiles(results,now,{keepMs:600000,max:25}))if(ns.rm(name,'home'))pruned++;
     // Temp query receipts are read by a live caller immediately after their writer exits, so
     // liveness pruning (staleOwnerFiles) would delete them mid-read. Reclaim them by age only.
     const receipts=names.filter(name=>/^Temp\/.*\.result-\d+\.txt$/.test(name)).slice(0,200).map(name=>{let mtime;try{mtime=ns.getFileMetadata(name)?.mtime;}catch{}return{name,mtime};});
     for(const name of staleReceipts(receipts,now,{keepMs:600000,max:25}))if(ns.rm(name,'home'))pruned++;
     // Dark Net per-host state (surveys, solver reports, cache receipts) belongs to servers that stop
     // existing after a storm or a reset, but each one is still serialized into every save. The old
     // numeric-suffix rule matched 1 of 10,429 files, so age is the only usable signal here.
     const dnet=names.filter(name=>name.startsWith('tasks/dnet-')).slice(0,2500).map(name=>{let mtime;try{mtime=ns.getFileMetadata(name)?.mtime;}catch{}return{name,mtime};});
     for(const name of staleDarknetState(dnet,now,{keepMs:21600000,max:400}))if(ns.rm(name,'home'))pruned++;
     if(pruned)ns.print('Pruned '+pruned+' leaked state files.');
    }catch(error){ns.print('Leak prune deferred: '+String(error));}
   }
   const dashboard={darknetRewards:(r=>r&&{totals:r.totals,omitted:r.omitted,pulls:r.pulls,shapes:r.shapes,coverage:r.coverage})(read('tasks/dnet-cache-rewards-summary.json')),darknetRefresh:(r=>r&&{at:r.at,active:!!r.active,samples:r.samples?.length,last:r.samples?.at(-1)})(read('tasks/dnet-refresh-observations.json')),workForFactionsExit:freshValue(read('tasks/work-for-factions-exit.json'),reset,3600000),darknetRefreshEvidence:(v=>{if(!v||!Array.isArray(v.samples))return null;const e=darknetRefreshEvidence(v,{reset:reset.lastNodeReset,augReset:reset.lastAugReset,context:darknetCapabilityContext(reset,ns.getPlayer())},now);return {at:now,ready:e.ready===true,reason:e.reason??null,samples:e.samples??0,horizonSamples:e.horizonSamples??0,suspended:e.suspended===true};})(freshValue(read('tasks/dnet-refresh-observations.json'),reset,3600000)),gangSafety,hackingProcesses:readHackingProcessBudget(ns,now),backgroundJobs:readBackgroundHealth(ns,now),cloud:currentCloudPurchase(read('tasks/cloud-purchase-status.json'),reset,now),diagnostics:{at:now,detailAt:diagnosticState.detailAt,nextDetailAt:diagnosticState.detailAt+60000,trackedProcesses:diagnosticState.trackedProcesses,omittedProcesses:diagnosticState.omittedProcesses,warnings:diagnosticState.warnings},workerUpgrade,hackingDrain:freshValue(drainStatus,reset,300000),drainProtected,supervisorUpdate:selfUpdate,homeRamReclaim:(r=>r?.at<=now&&now-r.at<30000&&livePids.has(r.ownerPid)?r:null)(read('tasks/home-ram-reclaim.json')),hashSpending:collectHashSpendingStatus(ns,now),hashPurchases:readHashPurchaseMonitor(ns,now),hgw:freshValue(read('tasks/hgw-misfires.json'),reset,300000),nodeRoute:freshValue(read('tasks/node-route-plan.json'),reset,3600000),overview:freshValue(read('tasks/overview-status.json'),reset,3600000),at:now,ownerPid:ns.pid,node:reset.currentNode,recovery:rows,pending:[...pending.values()].map(p=>p.filename),managers:dashboardRows([...ns.ps('home'),...(()=>{try{ns.disableLog?.('scan');return ns.scan('home').filter(h=>h.startsWith('cloud-run')).flatMap(h=>ns.ps(h));}catch{return [];}})()],readStatus,now),achievements:readStatus('tasks/achievement-status.json')&&{known:readStatus('tasks/achievement-status.json').known,unlocked:readStatus('tasks/achievement-status.json').unlocked?.length},contracts:{...read('tasks/contracts-status.json'),results:(r=>Number.isFinite(r?.at)&&r.at>=reset.lastAugReset&&r.at<=now?r:null)(read('tasks/contracts-results.json'))},validation:read('tasks/contract-validation.json'),speed:freshValue(read('tasks/progression-speed.json'),reset,3600000),budgets:(b=>b&&{...b,at:b.at??b.epoch??null})(freshValue(read('tasks/spending-plan.json'),reset)),backup:read('tasks/reset-backup-status.json')};
   dashboard.hgwTimeline=readHgwTimeline(ns,reset,now);
   ns.rm('tasks/reliability-error.json');
   if(diagnosticState.detailDue)ns.write('tasks/dashboard.json',JSON.stringify(dashboard),'w');
   const summary=boundedDiagnostics({hgwTimeline:dashboard.hgwTimeline,...dashboard,logs:undefined,fileAudit:undefined},false,30000);
   Object.assign(summary,{schemaVersion:1,at:now,ownerPid:ns.pid,nodeReset:reset.lastNodeReset,augReset:reset.lastAugReset});
   ns.write('tasks/dashboard-summary.json',JSON.stringify(summary),'w');
  }catch(error){ns.write('tasks/reliability-error.json',JSON.stringify({at:Date.now(),error:String(error)}),'w');}
  await ns.sleep(10000);
 }
}
