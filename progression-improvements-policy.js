import {summarizeHgwBatches} from './hgw-batch-policy.js';
import {combatAugmentationValue} from './combat-growth-policy.js';
import {augmentationHackingTimeSaved} from './augmentation-hacking-policy.js';

/** Lateness at launch, measured by the workers, is the only evidence a start lead time can remove. */
function measuredStartLag(telemetry,now) {
 const recent=Array.isArray(telemetry?.recent)?telemetry.recent:[],owner=telemetry?.ownerPid;
 const lag=recent.filter(e=>e&&Number.isFinite(e.startLateMs)&&e.startLateMs>0&&Number.isFinite(e.at)&&e.at<=now&&now-e.at<=120000&&(!Number.isSafeInteger(owner)||owner<=0||e.owner===owner));
 // One late spawn is noise; three independent late starts in the two-minute window are a lead-time defect.
 return lag.length>=3?{samples:lag.length,maxMs:Math.max(...lag.map(e=>e.startLateMs))}:{samples:lag.length,maxMs:0};
}

/** Decisions driven by recent evidence; no native mutations. */
export function adaptiveHgwTiming(previous,telemetry,{now=Date.now(),baseCycleMs=4000,baseQueueMs=100,targetCount=2}={}) {
 const base=Number.isFinite(baseCycleMs)&&baseCycleMs>0?baseCycleMs:4000;
 const counts=telemetry?.counts,operations=counts?.operations,late=counts?.deadlineOverruns;
 // Overruns the worker already proved unavoidable (RAM-starved legs) are not pacing evidence: lengthening the
 // cycle cannot schedule a batch the fleet has no free RAM for, and pacing to them pinned the multiplier at its
 // 4x cap (32 s cycles) with zero clean windows. Tracked per window so escalation can require preventable ones.
 const unavoidable=counts?.unavoidableOverruns;
 const valid=telemetry&&!telemetry.blocked&&Number.isFinite(telemetry.at)&&telemetry.at<=now&&now-telemetry.at<=15000&&Number.isSafeInteger(operations)&&Number.isSafeInteger(late)&&operations>=0&&late>=0&&late<=operations;
 const same=!!previous&&previous.augReset===telemetry?.augReset&&previous?.nodeReset===telemetry?.nodeReset&&previous.baseCycleMs===base&&previous.at<=now;
 const spacingCounts=Number.isSafeInteger(counts?.spacingSamples)&&Number.isSafeInteger(counts?.spacingRisks)&&counts.spacingSamples>=0&&counts.spacingRisks>=0&&counts.spacingRisks<=counts.spacingSamples;
 let state=same?{...previous}:{augReset:telemetry?.augReset,nodeReset:telemetry?.nodeReset,baseCycleMs:base,multiplier:1,cleanWindows:0,windowAt:now,operations:operations||0,late:late||0,unavoidable:Number.isSafeInteger(unavoidable)&&unavoidable>=0?unavoidable:0,changedAt:0};
 if(!Number.isSafeInteger(state.unavoidable))state.unavoidable=Number.isSafeInteger(unavoidable)&&unavoidable>=0?unavoidable:0;
 if (!Number.isSafeInteger(state.spacingSamples)) state.spacingSamples = spacingCounts ? counts.spacingSamples : 0;
 if (!Number.isSafeInteger(state.spacingRisks)) state.spacingRisks = spacingCounts ? counts.spacingRisks : 0;
 // Keep safety backoff across hot reloads, but never combine clean windows from different owners.
 if(valid&&Number.isSafeInteger(telemetry.ownerPid)&&telemetry.ownerPid>0){
  if(Number.isSafeInteger(state.ownerPid)&&state.ownerPid!==telemetry.ownerPid){state.windowAt=now;state.operations=operations;state.late=late;state.unavoidable=Number.isSafeInteger(unavoidable)&&unavoidable>=0?unavoidable:0;state.spacingSamples=counts.spacingSamples||0;state.spacingRisks=counts.spacingRisks||0;state.cleanWindows=0;state.recoveryEvidence=null;}
  state.ownerPid=telemetry.ownerPid;
 }
 if(valid&&now-state.windowAt>=30000){
  const n=operations-state.operations,rawBad=late-state.late;
  const samples=spacingCounts?counts.spacingSamples-state.spacingSamples:0;
  const risks=spacingCounts?counts.spacingRisks-state.spacingRisks:0;
  const spacingComplete=n>0&&samples===n&&risks>=0&&risks<=n;
  const bad=spacingComplete?risks:rawBad;
  const owner=telemetry.ownerPid,prefix=[telemetry.nodeReset,telemetry.augReset,owner].join(':')+':';
  const ordered=Number.isSafeInteger(owner)&&owner>0?summarizeHgwBatches(telemetry.recent,owner,now).filter(b=>b.state==='ordered'&&b.steps.every(s=>s.firstAt>state.windowAt)&&b.batchId.startsWith(prefix)&&['hack','grow','weaken'].every(tool=>b.steps.some(s=>s.tool===tool))):[];
  const provenClean=spacingComplete&&bad===0&&ordered.length>=3;
  if(n<0||rawBad<0||bad<0){state.windowAt=now;state.operations=operations;state.late=late;state.unavoidable=Number.isSafeInteger(unavoidable)&&unavoidable>=0?unavoidable:0;state.spacingSamples=counts?.spacingSamples||0;state.spacingRisks=counts?.spacingRisks||0;}
  // Three confirmed spacing risks are actionable even when slow operations keep traffic sparse.
  else if(n>=20||n>=8&&now-state.windowAt>=120000||spacingComplete&&n>=3&&risks===n||n>=12&&provenClean){
   const lowTraffic=n<20;
   state.completionsPerSecond=n/Math.max(1,(now-state.windowAt)/1000);
   state.lateFraction=rawBad/n;state.riskFraction=bad/n;state.evidenceMode=spacingComplete?'half-leg-spacing':'deadline-fallback';state.windowOperations=n;
   const unavoidableDelta=Number.isSafeInteger(unavoidable)&&unavoidable>=0?Math.max(0,unavoidable-(Number.isSafeInteger(state.unavoidable)?state.unavoidable:0)):0;
   const preventable=Math.max(0,rawBad-unavoidableDelta);
   // RAM-starved overruns dominate this counter (854 of 1014 live); pacing cannot schedule them, so escalating
   // would only stretch the cycle. Require at least a third of the window's overruns to be preventable.
   const actionable=rawBad<=0||preventable/Math.max(1,rawBad)>=0.33;
   if(bad>=3&&bad/n>=.05&&actionable){state.cleanWindows=0;if(now-state.changedAt>=60000){
    state.multiplier=Math.min(4,state.multiplier*1.5);
    // Recent measured delays can exceed the fixed multiplier's safety margin.
    // Require three independent risky completions in this window; lifetime maxima are not evidence.
    const risky=(Array.isArray(telemetry.recent)?telemetry.recent:[]).filter(e=>
     (owner===undefined||e.owner===owner)&&Number.isFinite(e.at)&&e.at>state.windowAt&&e.at<=now&&now-e.at<=120000&&
     Number.isFinite(e.lateMs)&&e.lateMs>0&&Number.isFinite(e.legSpacingMs)&&e.legSpacingMs>0&&
     Number.isFinite(e.toleranceMs)&&e.toleranceMs>=0&&!e.error&&e.lateMs>Math.max(e.toleranceMs,e.legSpacingMs/2));
    const distinct=new Map(risky.map(e=>[JSON.stringify([e.pid,e.tool,e.target,e.at,e.deadline]),e]));
    if(spacingComplete&&distinct.size>=3)state.latencyFloorMs=Math.max(state.latencyFloorMs||0,
     Math.min(base*8,Math.ceil(Math.max(...[...distinct.values()].map(e=>e.lateMs))*4)));
    state.changedAt=now;
   }}
   else if(bad>=3&&bad/n>=.05){
    state.cleanWindows=0;
    // Pacing cannot schedule a leg the fleet cannot start in time, so a cycle stretched by
    // unavoidable overruns buys nothing and costs throughput. When the window's overruns are not
    // actionable (almost all unavoidable) recover one bounded step after five minutes of holding,
    // instead of pinning the stretched cycle forever.
    if(!actionable&&now-state.changedAt>=300000){
     state.multiplier=Math.max(1,state.multiplier/1.25);
     // The learned latency floor is the binding term once the multiplier reaches 1: recover it too, or
     // the cycle stays stretched by a floor that only reflected the same unavoidable overruns.
     if(Number.isFinite(state.latencyFloorMs)&&state.latencyFloorMs>0)state.latencyFloorMs=state.latencyFloorMs/1.25;
     if(state.latencyFloorMs<=base)state.latencyFloorMs=0;
     state.changedAt=now;state.recoveredNow=true;
    }
   } // unavoidable: hold the current cycle instead of escalating
   else if(bad/n<=.05){
    const fastRecovery=provenClean;
    const decay=fastRecovery?1.5:1.25;
    state.recoveryEvidence={batches:ordered.length,decay};
    state.cleanWindows++;if(state.cleanWindows>=(lowTraffic?2:3)&&now-state.changedAt>=120000){state.multiplier=Math.max(1,state.multiplier/decay);state.latencyFloorMs=(state.latencyFloorMs||0)/decay;if(fastRecovery){const recent=telemetry.recent.filter(e=>e.owner===owner&&e.at>state.windowAt&&e.at<=now&&Number.isFinite(e.lateMs)&&e.lateMs>=0);state.latencyFloorMs=Math.max(state.latencyFloorMs,Math.min(base*16,Math.ceil(Math.max(0,...recent.map(e=>e.lateMs))*8)));}if(state.latencyFloorMs<=base)state.latencyFloorMs=0;state.changedAt=now;state.cleanWindows=0;}}
   else state.cleanWindows=0;
   state.windowAt=now;state.operations=operations;state.late=late;state.unavoidable=Number.isSafeInteger(unavoidable)&&unavoidable>=0?unavoidable:(state.unavoidable||0);state.spacingSamples=counts?.spacingSamples||0;state.spacingRisks=counts?.spacingRisks||0;
  }
 }
 state.at=now;state.cycleMs=Math.ceil(Math.max(base*state.multiplier,Math.min(base*16,state.latencyFloorMs||0)));
 // The first cycle of every batch starts at now+queueMs, so the lead time — not the cycle — decides whether the
 // fleet can launch its legs on time. Live evidence: 1,126 of 1,180 lateness events were late at launch
 // (unavoidableMs tracking startLateMs) while queueMs sat at a fixed 1 s that nothing measured. Only the drain
 // after an idle gap waits on it, so a horizontally-quantised lead time costs no steady-state throughput.
 const baselineQueue=Math.max(baseQueueMs,Math.ceil(baseQueueMs*state.multiplier)),queueCap=Math.max(baselineQueue,Math.ceil(base*2));
 const startLag=measuredStartLag(telemetry,now),lagging=startLag.samples>=3&&startLag.maxMs>0;
 const held=previous&&same&&Number.isFinite(previous.queueMs)?Math.min(queueCap,Math.max(baselineQueue,previous.queueMs)):baselineQueue;
 if(lagging)state.startLagAt=now;
 else if(same&&Number.isFinite(previous.startLagAt)&&previous.startLagAt>=0&&previous.startLagAt<=now)state.startLagAt=previous.startLagAt;
 else delete state.startLagAt;
 const recentLag=Number.isFinite(state.startLagAt)&&now-state.startLagAt<=300000;
 // One-second steps keep the pacing signature stable for the income and hash-price measurements, and a raised
 // lead time holds for five minutes after the last late launch so a single quiet window cannot flip it back and
 // forth. It only falls once the lag has been gone long enough to be a real improvement.
 state.queueMs=lagging?Math.max(held,Math.min(queueCap,Math.ceil(startLag.maxMs*1.25/1000)*1000)):recentLag?Math.max(baselineQueue,held):baselineQueue;
 state.startLagMs=startLag.maxMs;state.startLagSamples=startLag.samples;
 state.queueReason=state.queueMs>baselineQueue?'Start lead time covers the measured launch lag':'Baseline start lead time';
 state.targetCap=Math.max(1,Math.round(Math.max(1,targetCount)/(state.cycleMs/base)));
 state.reason=!valid?'Timing evidence unavailable; retaining the current pacing':state.recoveredNow&&state.cycleMs>base?'Recovering cycle: overruns are unavoidable, not schedule-driven':state.cycleMs>base?'Back off after sustained late completions; recover gradually after clean windows':'Normal pacing';
 return state;
}

/** Preserve measured backoff through hot reloads; never resurrect another reset's counters. */
export function restoreHgwTiming(saved, telemetry, now = Date.now()) {
 if (!saved || saved.augReset !== telemetry?.augReset || saved.nodeReset !== telemetry?.nodeReset ||
     !Number.isFinite(saved.at) || saved.at > now || now - saved.at > 120000 ||
     !Number.isFinite(saved.multiplier) || saved.multiplier < 1 || saved.multiplier > 4 ||
     !Number.isFinite(saved.baseCycleMs) || saved.baseCycleMs <= 0 ||
     (saved.latencyFloorMs!==undefined&&(!Number.isFinite(saved.latencyFloorMs)||saved.latencyFloorMs<0||saved.latencyFloorMs>saved.baseCycleMs*16)) ||
     (saved.queueMs!==undefined&&(!Number.isFinite(saved.queueMs)||saved.queueMs<0||saved.queueMs>saved.baseCycleMs*2)) ||
     (saved.startLagAt!==undefined&&(!Number.isFinite(saved.startLagAt)||saved.startLagAt<0||saved.startLagAt>now)) ||
     !Number.isFinite(saved.windowAt) || saved.windowAt > now || saved.windowAt < 0 ||
     !Number.isFinite(saved.changedAt) || saved.changedAt > now || saved.changedAt < 0 ||
     !Number.isSafeInteger(saved.cleanWindows) || saved.cleanWindows < 0 || saved.cleanWindows > 3 ||
     !Number.isSafeInteger(saved.operations) || saved.operations < 0 || saved.operations > telemetry?.counts?.operations ||
     !Number.isSafeInteger(saved.late) || saved.late < 0 || saved.late > saved.operations || saved.late > telemetry?.counts?.deadlineOverruns) return null;
 return { ...saved, ...(Number.isFinite(saved.latencyFloorMs) ? { latencyFloorMs: Math.min(saved.latencyFloorMs, saved.baseCycleMs * 8) } : {}) };
}

/** A queued augmentation alone is not a scheduled reset. */
export function graftResetBlocked(plan,reset,processes,now=Date.now()) {
 return !!(plan?.pending&&Number.isFinite(plan.expiresAt)&&plan.expiresAt>now&&plan.expiresAt<=now+180000&&
  (plan.augReset===undefined||plan.augReset===reset.lastAugReset)&&
  processes.some(p=>p.pid===plan.ownerPid&&String(p.filename||'').replace(/^\//,'')==='autopilot.js'));
}

/** Exclude archived corporation data without deleting useful history. */
export function currentCorporationStatus(record,reset,processes,now=Date.now()) {
 if(!record||!Number.isFinite(record.at)||record.at>=now||now-record.at>120000||record.at<Math.max(reset.lastNodeReset||0,reset.lastAugReset||0))return null;
 if(record.nodeReset!==undefined&&record.nodeReset!==reset.lastNodeReset||record.augReset!==undefined&&record.augReset!==reset.lastAugReset)return null;
 return processes.some(p=>p.pid===record.pid&&String(p.filename||'').replace(/^\//,'')==='corporation-manager.js')?record:null;
}

/** A gang is destroyed by Bitnode completion; reject status files left over from another generation. */
export function currentGangStatus(record,reset,processes,now=Date.now()) {
 if(!record||record.nodeReset!==reset.lastNodeReset||record.augReset!==reset.lastAugReset||!Number.isFinite(record.at)||record.at>=now||now-record.at>120000||record.at<Math.max(reset.lastNodeReset||0,reset.lastAugReset||0))return null;
 return processes.some(p=>p.pid===record.pid&&String(p.filename||'').replace(/^\//,'')==='gangs.js')?record:null;
}

/** Reserve a reachable, useful augmentation bill; far-away targets do not freeze spending. */
export function augmentationSavingsTarget(snapshot,reset,money,route,now=Date.now(),economics=null) {
 if(!snapshot||snapshot.augReset!==reset.lastAugReset||!Number.isFinite(snapshot.at)||snapshot.at>now||now-snapshot.at>300000||!(money>0))return null;
 const useful=stats=>route==='bladeburner'?['strength','defense','dexterity','agility','strength_exp','defense_exp','dexterity_exp','agility_exp','bladeburner_success_chance','bladeburner_max_stamina','bladeburner_stamina_gain'].some(k=>Number(stats?.[k])>=1.05):
  ['hacking','hacking_exp','hacking_speed','faction_rep'].some(k=>Number(stats?.[k])>=1.05);
 const candidates=(snapshot.targets||[]).filter(t=>Number.isFinite(t.directCost)&&t.directCost>money*.25&&t.directCost<=money*3&&
  t.factions?.some(f=>Number(snapshot.reputation?.[f])>=t.rep)&&
  (['The Red Pill',"The Blade's Simulacrum"].includes(t.name)||useful(t.stats)));
 const milestones=['The Red Pill',"The Blade's Simulacrum"];
 const measured=economics&&[economics.cashRate,economics.recoveryMs,economics.rebuildMs].every(Number.isFinite)&&economics.cashRate>0&&economics.recoveryMs>=0&&economics.rebuildMs>=0;
 const channels=route==='bladeburner'?{strength:.15,defense:.15,dexterity:.15,agility:.15,strength_exp:.08,defense_exp:.08,dexterity_exp:.08,agility_exp:.08,bladeburner_success_chance:.4,bladeburner_max_stamina:.12,bladeburner_stamina_gain:.12}:{hacking:.35,hacking_exp:.15,hacking_speed:.2,hacking_money:.15,faction_rep:.15};
 const ranked=candidates.map(t=>{
  let logGain=0;for(const [key,weight]of Object.entries(channels)){const v=t.stats?.[key]??1;if(!Number.isFinite(v)||v<=0)return null;logGain+=weight*Math.log(v);}
  const local=route==='bladeburner'?combatAugmentationValue(t.stats,economics?.combat):null;
  const hackingSaved=route!=='bladeburner'?augmentationHackingTimeSaved(t.stats,snapshot.hackingRequirement||snapshot.hackingContext):null;
  const hackingGain=hackingSaved&&hackingSaved.beforeMs>0?Math.min(1,Math.max(0,hackingSaved.timeSavedMs/hackingSaved.beforeMs)):0;
  const gain=Math.max(0,Math.min(2,Math.expm1(Math.min(2,local??logGain))*.5),hackingGain);
  const waitMs=measured?Math.max(0,t.directCost-money)/economics.cashRate*1000:null;
  const delayMs=measured?waitMs+economics.recoveryMs+economics.rebuildMs:null;
  const milestone=milestones.includes(t.name);
  if(measured&&!milestone&&gain<=0)return null;
  if(!milestone&&measured&&Number.isFinite(economics.remainingMs)&&economics.remainingMs>=0&&delayMs>=economics.remainingMs)return null;
  return {name:t.name,cost:t.directCost,milestone,gain,waitMs,recoveryMs:measured?economics.recoveryMs:null,rebuildMs:measured?economics.rebuildMs:null,
   score:measured?gain/Math.max(60000,delayMs)*3600000:null};
 }).filter(Boolean).sort((a,b)=>Number(b.milestone)-Number(a.milestone)||(measured?b.score-a.score:0)||a.cost-b.cost||a.name.localeCompare(b.name));
 const best=ranked[0];if(!best)return null;
 if(!measured)return {name:best.name,cost:best.cost};
 return {...best,source:'growth-ranked',basis:'Estimated route gain per hour including cash wait and install recovery'};
}

/** Shared hash reserve, recalculated immediately before every native purchase. */
export function routeHashBudget(action,{route,priorityActive=false,priorityActions=null,costs={},hashes=0,capacity=0,overflowBuffer=1,rankSpGain=0}={}) {
 if(!(hashes>0))return 0;
 if(route?.selected!=='bladeburner'||!priorityActive)return hashes;
 const rank='Exchange for Bladeburner Rank',sp='Exchange for Bladeburner SP';
 const need=route.development?.nextBlackOp;
 const preferred=need&&need.rankGap<=0?(rankSpGain>0&&costs[rank]/rankSpGain<=costs[sp]/10?rank:sp):costs[sp]>0&&costs[rank]>0&&costs[sp]*2<costs[rank]?sp:rank;
 const selected=Array.isArray(priorityActions)&&!priorityActions.includes(preferred)?priorityActions.find(name=>[rank,sp].includes(name)):preferred;
 const cost=costs[selected];if(!Number.isFinite(cost)||cost<=0)return hashes;
 if(action===selected)return hashes;
 // If the priority cannot fit in capacity yet, permit only imminent overflow; capacity management can expand it.
 const hold=Math.min(cost,Math.max(0,capacity-Math.max(1,overflowBuffer)));
 return Math.max(0,hashes-hold);
}
