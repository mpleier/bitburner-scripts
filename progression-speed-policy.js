import {soaInstallBenefit} from './soa-policy.js';
import {gangAugmentationBundles} from './gang-augmentation-bundle-policy.js';
import {observeFactionRecovery,factionRecoveryDelays} from './faction-recovery-policy.js';
import {augmentationReputationForecast} from './augmentation-reputation-policy.js';
import {incomeRecoveryQuote} from './income-recovery-policy.js';
import {hackingRecoveryQuote} from './hacking-recovery-policy.js';
import {augmentationHackingTimeSaved,basketHackingTimeSaved,normalizeHackingRequirement,hackingExperienceForLevel,hackingInstallValuation} from './augmentation-hacking-policy.js';
/** Conservative estimates for progression; no native actions or promised finish times. */
const minute=60000;
const hour=60*minute;
/** Extend only with a conservative route bound; retain a margin before expected completion. */
export function augmentationPaybackHorizon(remainingMs=null,lowerMs=null) {
 const known=Number.isFinite(remainingMs)&&remainingMs>=0;
 const bounded=known&&Number.isFinite(lowerMs)&&lowerMs>=0&&lowerMs<=remainingMs;
 const limit=bounded?Math.min(12*60*minute,Math.max(4*60*minute,lowerMs*.5)):4*60*minute;
 return known?Math.min(limit,remainingMs*.75):limit;
}

/** Stale, incomplete or cross-reset projections cannot extend an install's payback window. */
export function augmentationRouteForecast(plan,reset,now=Date.now()) {
 const unknown={remainingMs:null,lowerMs:null};
 if(!plan||!reset||!Number.isFinite(now)||!Number.isFinite(plan.at)||plan.at>now||now-plan.at>45000||
  plan.augReset!==reset.lastAugReset||plan.nodeReset!==reset.lastNodeReset)return unknown;
 const route=plan.routes?.[plan.selected];
 if(route?.actionable!==true||!Number.isFinite(route.etaMs)||route.etaMs<0)return unknown;
 return {remainingMs:route.etaMs,lowerMs:Number.isFinite(route.lowerMs)&&route.lowerMs>=0&&route.lowerMs<=route.etaMs?route.lowerMs:null};
}

/** Guard optional installs against an imminent Daedalus/Red Pill stage. The post-install route is
 * recomputed with the basket's hacking multiplier, its cash cost and the stock positions lost at reset. */
export function augmentationInstallRouteGuard({route=null,snapshot={},hackingContext=null,hackingInstall=null,cashRate=0,recoveryMs=0,stockLossMs=0,installCost=0,stockPositionsValue=0}={}){
 const plan=route&&typeof route==='object'?route:null;
 if(plan?.selected&&plan.selected!=='hacking'&&plan?.redPill?.active!==true)
  return {blocked:false,known:false,bindingStage:null,hackingBinding:true,routeEtaMs:null,thresholdMs:null,postRouteEtaMs:null,reason:'Selected route does not use the Red Pill hacking path'};
 const pick=(obj,keys)=>{for(const key of keys){const value=obj?.[key];if(Number.isFinite(value))return value;}return null;};
 let entryEtaMs=null,cashEtaMs=null,repEtaMs=null,cashTarget=null,bindingHint=null,routeEtaHint=null;
 const consume=obj=>{
  if(!obj||typeof obj!=='object')return;
  entryEtaMs??=pick(obj,['entryEtaMs','hackingEtaMs','daedalusEntryEtaMs','entryMs','wdEtaMs']);
  cashEtaMs??=pick(obj,['cashEtaMs','wealthEtaMs','daedalusCashEtaMs','cashMs']);
  repEtaMs??=pick(obj,['repEtaMs','reputationEtaMs','repMs']);
  cashTarget??=pick(obj,['cashTarget','targetCash','daedalusCashTarget','wealthRequirement','daedalusWealthRequirement']);
  routeEtaHint??=pick(obj,['routeEtaMs','etaMs']);
  if(typeof obj.binding==='string')bindingHint=bindingHint??obj.binding;
  if(typeof obj.bindingStage==='string')bindingHint=bindingHint??obj.bindingStage;
 };
 for(const candidate of [plan,plan?.redPill,plan?.plan,snapshot?.route,snapshot?.routePlan,snapshot?.installRoute,snapshot?.redPill])consume(candidate);
 const stages=plan?.routes?.hacking?.stages||snapshot?.route?.routes?.hacking?.stages||snapshot?.routes?.hacking?.stages||[];
 if(Array.isArray(stages))for(const stage of stages){
  if(!stage||typeof stage!=='object')continue;
  const name=String(stage.name||'').toLowerCase();
  if(name.includes('wealth')){
   if(cashEtaMs===null&&Number.isFinite(stage.etaMs))cashEtaMs=stage.etaMs;
   if(cashTarget===null&&Number.isFinite(stage.gapCash)&&Number.isFinite(snapshot?.worth))cashTarget=snapshot.worth+Math.max(0,stage.gapCash);
  }
  if(name.includes('entry')&&entryEtaMs===null&&Number.isFinite(stage.etaMs))entryEtaMs=stage.etaMs;
  if(name.includes('red pill')&&name.includes('buy')){
   if(cashEtaMs===null&&Number.isFinite(stage.cashMs))cashEtaMs=stage.cashMs;
   if(repEtaMs===null&&Number.isFinite(stage.repMs))repEtaMs=stage.repMs;
  }
 }
 consume(snapshot);
 if(entryEtaMs===null&&hackingContext&&Number.isFinite(hackingContext.xpPerSecond)&&hackingContext.xpPerSecond>0){
  const target=Number(hackingContext.targetLevel),mult=Number(hackingContext.multiplier);
  if(Number.isSafeInteger(target)&&target>=1&&Number.isFinite(mult)&&mult>0){
   const required=hackingExperienceForLevel(target,mult);
   let currentExp=Number.isFinite(snapshot?.exp)?snapshot.exp:null;
   if(currentExp===null&&Number.isFinite(snapshot?.hacking))currentExp=hackingExperienceForLevel(Math.max(1,Math.floor(snapshot.hacking)),mult);
   if(required!==null&&currentExp!==null)entryEtaMs=Math.max(0,required-currentExp)/hackingContext.xpPerSecond*1000;
  }
 }
 if(entryEtaMs===null&&hackingInstall&&Number.isFinite(hackingInstall.beforeMs))entryEtaMs=hackingInstall.beforeMs;
 if(entryEtaMs===null&&hackingContext&&Number.isFinite(hackingContext.baselineEtaMs))entryEtaMs=hackingContext.baselineEtaMs;
 const targetLevel=Number(hackingContext?.targetLevel);
 if(cashTarget===null&&(targetLevel===2500||snapshot?.daedalus===false&&snapshot?.hasRedPill!==true||snapshot?.requireDaedalusWealth===true))cashTarget=1e11;
 const worth=snapshot?.worth;
 if(cashEtaMs===null&&cashTarget!==null&&Number.isFinite(worth)&&Number.isFinite(cashRate)){
  const gap=Math.max(0,cashTarget-worth);
  cashEtaMs=gap===0?0:cashRate>0?gap/cashRate*1000:null;
 }
 const knownStages=[];
 if(entryEtaMs!==null&&Number.isFinite(entryEtaMs))knownStages.push({name:'hacking',etaMs:entryEtaMs});
 if(cashEtaMs!==null&&Number.isFinite(cashEtaMs))knownStages.push({name:'cash',etaMs:cashEtaMs});
 if(repEtaMs!==null&&Number.isFinite(repEtaMs))knownStages.push({name:'reputation',etaMs:repEtaMs});
 let routeEtaMs=null,bindingStage=null;
 if(knownStages.length){
  routeEtaMs=Math.max(...knownStages.map(stage=>stage.etaMs));
  if(bindingHint&&knownStages.some(stage=>stage.name===bindingHint))bindingStage=bindingHint;
  else bindingStage=knownStages.reduce((best,stage)=>stage.etaMs>best.etaMs||stage.etaMs===best.etaMs&&stage.name!=='hacking'&&best.name==='hacking'?stage:best).name;
 }else if(routeEtaHint!==null&&Number.isFinite(routeEtaHint))routeEtaMs=routeEtaHint;
 const known=routeEtaMs!==null&&Number.isFinite(routeEtaMs)&&routeEtaMs>=0;
 const hackingBinding=!known||bindingStage===null||bindingStage==='hacking';
 const recovery=Number.isFinite(recoveryMs)&&recoveryMs>=0?recoveryMs:0;
 const loss=stockLossMs===Infinity?Infinity:Number.isFinite(stockLossMs)&&stockLossMs>=0?stockLossMs:0;
 const thresholdMs=Math.max(2*hour,recovery+loss);
 if(!known)return {blocked:false,known:false,bindingStage,hackingBinding,routeEtaMs:null,thresholdMs,postRouteEtaMs:null,reason:'Daedalus/Red Pill route ETA is not available'};
 if(!(routeEtaMs<thresholdMs))
  return {blocked:false,known:true,bindingStage,hackingBinding,routeEtaMs,thresholdMs,postRouteEtaMs:routeEtaMs,reason:'Daedalus/Red Pill route ETA is not below the install threshold'};
 const cost=Number.isFinite(installCost)&&installCost>0?installCost:0;
 const lost=Number.isFinite(stockPositionsValue)&&stockPositionsValue>0?stockPositionsValue:0;
 const postEntryEtaMs=hackingInstall&&Number.isFinite(hackingInstall.afterMs)?hackingInstall.afterMs:entryEtaMs;
 let postCashEtaMs=cashEtaMs;
 if(Number.isFinite(cashTarget)&&Number.isFinite(worth)&&Number.isFinite(cashRate)){
  const gap=Math.max(0,cashTarget-(worth-cost-lost));
  postCashEtaMs=gap===0?0:cashRate>0?gap/cashRate*1000:Infinity;
 }else if(cashEtaMs!==null&&Number.isFinite(cashEtaMs)&&Number.isFinite(cashRate)&&cashRate>0)
  postCashEtaMs=cashEtaMs+(cost+lost)/cashRate*1000;
 else if(cashEtaMs!==null&&(cost>0||lost>0))postCashEtaMs=Infinity;
 const postStages=[];
 if(postEntryEtaMs!==null&&Number.isFinite(postEntryEtaMs))postStages.push(postEntryEtaMs);
 if(postCashEtaMs!==null&&Number.isFinite(postCashEtaMs))postStages.push(postCashEtaMs);
 if(repEtaMs!==null&&Number.isFinite(repEtaMs))postStages.push(repEtaMs);
 const postRouteEtaMs=postStages.length?Math.max(...postStages):null;
 const materialImprovement=Math.max(1000,routeEtaMs*.001);
 if(postRouteEtaMs!==null&&Number.isFinite(postRouteEtaMs)&&postRouteEtaMs<routeEtaMs-materialImprovement)
  return {blocked:false,known:true,bindingStage,hackingBinding,routeEtaMs,thresholdMs,postRouteEtaMs,postEntryEtaMs:Number.isFinite(postEntryEtaMs)?postEntryEtaMs:null,postCashEtaMs:Number.isFinite(postCashEtaMs)?postCashEtaMs:null,reason:'Post-install route ETA is shorter to the binding stage'};
 return {blocked:true,known:true,bindingStage,hackingBinding,routeEtaMs,thresholdMs,postRouteEtaMs:Number.isFinite(postRouteEtaMs)?postRouteEtaMs:null,postEntryEtaMs:Number.isFinite(postEntryEtaMs)?postEntryEtaMs:null,postCashEtaMs:Number.isFinite(postCashEtaMs)?postCashEtaMs:null,reason:'Daedalus/Red Pill route ETA is below the install threshold and the install does not shorten it'};
}

export function progressionSpeed({snapshot,previous,now=Date.now(),augReset,elapsed=0,node=1,firstBn9=false,combat=false,baseDelay=5*minute,homeRam=0,hackingGoal=false,combatRecovery=null,hackingRecovery=null,incomeRecovery=null,nodeReset=null,combatTarget=null,routeRemainingMs=null,routeLowerMs=null,casinoFunding=null,hackingRequirement=null,stockLossMs=0,route=null,routePlan=null,installRoute=null,installCost=0,stockPositionsValue=0}){
 const fallback={earlyInstall:false,delayMs:baseDelay,bottleneck:homeRam<64?'ram':hackingGoal?'hacking':'balanced',reason:'Waiting for fresh augmentation evidence'};
 if(!snapshot||snapshot.augReset!==augReset||!Number.isFinite(snapshot.at)||snapshot.at>now||now-snapshot.at>5*minute)return {...fallback,observation:previous};
 if(!Number.isFinite(snapshot.worth)||snapshot.worth<0)return {...fallback,observation:previous};
 const same=previous?.augReset===augReset&&Number.isFinite(previous.at)&&Number.isFinite(previous.worth)&&previous.at<=snapshot.at;
 const ready=snapshot.ready||[],fingerprint=JSON.stringify(ready.map(a=>a.name).sort());
 const lastGrowthAt=!same||previous.fingerprint!==fingerprint||!Number.isFinite(previous.lastGrowthAt)?snapshot.at:previous.lastGrowthAt;
 const candidate=same?(previous.rateBaseline||previous):null;
 const baseline=candidate&&Number.isFinite(candidate.at)&&Number.isFinite(candidate.worth)&&candidate.at<=snapshot.at&&snapshot.at-candidate.at<=5*minute?candidate:null;
 const dt=baseline?(snapshot.at-baseline.at)/1000:0,measured=dt>=30;
 const current={at:snapshot.at,worth:snapshot.worth,reputation:snapshot.reputation,income:snapshot.income,stock:snapshot.stock??snapshot.stockStatus,workFaction:snapshot.workFaction,workType:snapshot.workType,gangFaction:snapshot.gangFaction};
 const cashEstimate=stabilizeAugmentationIncome({snapshot,baseline,previous:baseline?previous:null,augReset,measured});
 const cashRate=cashEstimate.rate,factionCashRate=cashEstimate.factionRate;
 const repRates=measured?Object.fromEntries(Object.entries(snapshot.reputation||{}).map(([f,r])=>[f,
  Number.isFinite(r)&&Number.isFinite(baseline.reputation?.[f])?Math.max(0,(r-baseline.reputation[f])/dt):0])):baseline?previous.repRates||{}:{};
 // Clamp observed gang reputation to the current native production formula so
 // rewards and old bonus-time bursts cannot inflate passive forecasts.
 const gang=snapshot.gangFaction;
 if(typeof gang==='string')repRates[gang]=gang===baseline?.gangFaction&&Number.isFinite(snapshot.gangRepRate)&&snapshot.gangRepRate>=0?Math.min(repRates[gang]||0,snapshot.gangRepRate):0;
 const passiveFactions=typeof gang==='string'&&gang===previous?.gangFaction&&repRates[gang]>0&&previous.repRates?.[gang]>0?[gang]:[];
 const passiveRates=Object.fromEntries(passiveFactions.map(f=>[f,Math.min(repRates[f],previous.repRates[f])]));
 const f=snapshot.workFaction;
 const reputationWorkRates=f!==gang&&typeof f==='string'&&f===baseline?.workFaction&&f===previous?.workFaction&&snapshot.workType===baseline?.workType&&snapshot.workType===previous?.workType&&repRates[f]>0&&previous.repRates?.[f]>0?{[f]:Math.min(repRates[f],previous.repRates[f])}:{};
 const factionRecovery=observeFactionRecovery(previous?.factionRecovery,{snapshot,reset:{lastNodeReset:nodeReset,lastAugReset:augReset},rates:reputationWorkRates,now});
 const recoveryDelays=factionRecoveryDelays(factionRecovery,{snapshot,rates:reputationWorkRates,now});
 const observation={factionRecovery,reputationWorkRates,augReset,...current,fingerprint,lastGrowthAt,cashRate,cashRateDuringFactionWork:factionCashRate,stockRate:cashEstimate.stockRate??0,repRates,cashObservation:cashEstimate.state,cashRateBasis:cashEstimate.reason,
  rateBaseline:measured||!baseline?current:{at:baseline.at,worth:baseline.worth,reputation:baseline.reputation,income:baseline.income,stock:baseline.stock,workFaction:baseline.workFaction,workType:baseline.workType,gangFaction:baseline.gangFaction},
  rateMeasuredAt:measured?snapshot.at:baseline?previous.rateMeasuredAt??null:null};
 const seconds=(gap,rate)=>gap<=0?0:rate>0?gap/rate:Infinity;
 const hackingContext=normalizeHackingRequirement(snapshot.hackingRequirement||snapshot.hackingContext||hackingRequirement);
 let next=null;const waitCandidates=[],reputationTargets=[];
 for(const target of snapshot.targets||[]){
  if(!Number.isFinite(target.cost)||!Number.isFinite(target.rep))continue;
  const cashGap=Math.max(0,target.cost-snapshot.worth);
  // One faction's reputation satisfies all its assigned prerequisites. Different
  // factions are budgeted sequentially, avoiding an assumption of parallel player work.
  const requirements=target.requirements??[{rep:target.rep,factions:target.factions||[]}],repByFaction=new Map();
  let rep=0;
  if(!Array.isArray(requirements)||!requirements.length)continue;
  for(const requirement of requirements){
   if(!Number.isFinite(requirement.rep)||requirement.rep<0||!Array.isArray(requirement.factions)){rep=Infinity;break;}
   let best=Infinity,provider=null;
   for(const f of requirement.factions){
    const eta=seconds(Math.max(0,requirement.rep-(snapshot.reputation?.[f]||0)),repRates[f]||0);
    if(eta<best){best=eta;provider=f;}
   }
   if(!Number.isFinite(best)){rep=Infinity;break;}
   repByFaction.set(provider,Math.max(repByFaction.get(provider)||0,best));
  }
  if(Number.isFinite(rep))rep=[...repByFaction.values()].reduce((sum,time)=>sum+time,0);
  const workCash=seconds(cashGap,rep>0?factionCashRate:cashRate),workWait=Math.max(workCash,rep);
  const donation=Number.isFinite(target.donationCost)?seconds(Math.max(0,target.cost+target.donationCost-snapshot.worth),cashRate):Infinity;
  const mixed=estimateMixedAugmentationWait({requirements,cost:target.cost,worth:snapshot.worth,cashRate,factionCashRate,
   reputation:snapshot.reputation||{},repRates,passiveFactions:typeof gang==='string'?[gang]:[],plannedDonations:target.plannedDonations||{}});
  const baselineSeconds=Math.min(workWait,donation),useMixed=!!mixed&&mixed.seconds<=baselineSeconds;
  const eta=Math.min(baselineSeconds,mixed?.seconds??Infinity)*1000;
  const funding=useMixed?mixed:null;
  const cashTarget=target.cost+(useMixed?mixed.donationCost:donation<workWait?target.donationCost:0);
  const targetHacking=hackingContext?augmentationHackingTimeSaved(target.stats,hackingContext):null;
  const hackingTimeSavedMs=targetHacking&&targetHacking.timeSavedMs>0?targetHacking.timeSavedMs:0;
  const hackingEtaAfterMs=targetHacking?targetHacking.afterMs:null;
  const completionEtaMs=Number.isFinite(eta)?(targetHacking?eta+targetHacking.afterMs:eta):Infinity;
  if(!next||completionEtaMs<next.completionEtaMs||completionEtaMs===next.completionEtaMs&&eta<next.eta)
   next={name:target.name,eta,cashTarget,bottleneck:useMixed?(mixed.cashSeconds>=mixed.reputationSeconds?'cash':'reputation'):donation<workWait?'cash':rep>workCash?'reputation':'cash',funding,completionEtaMs,
    ...(hackingContext?{hackingTimeSavedMs,hackingEtaAfterMs}:{})};
  if(typeof target.name==='string'&&Number.isFinite(eta)&&eta>0)reputationTargets.push({...target,eta,
   ...(hackingContext?{completionEtaMs,hackingTimeSavedMs,hackingEtaAfterMs}:{}),...(targetHacking?{hackingRequirementBeforeMs:targetHacking.beforeMs}: {})});
  if(typeof target.name==='string'&&Number.isFinite(eta)&&eta>0)waitCandidates.push({name:target.name,eta,stats:target.stats||{},funding,cashTarget,hackingTimeSavedMs});
 }
 const channels=combat?{strength:.15,defense:.15,dexterity:.15,agility:.15,strength_exp:.08,defense_exp:.08,dexterity_exp:.08,agility_exp:.08,bladeburner_success_chance:.4,bladeburner_max_stamina:.12,bladeburner_stamina_gain:.12,bladeburner_analysis:.04}:{hacking:.35,hacking_exp:.15,hacking_speed:.2,hacking_money:.15};
 // Only repeatedly observed passive gang reputation may justify a bundle wait.
 if(typeof gang==='string'&&snapshot.gangBundlePlan?.faction===gang&&passiveRates[gang]>0&&now-snapshot.at<=60000)
  waitCandidates.push(...gangAugmentationBundles(snapshot.gangBundlePlan,{channels,reputation:snapshot.reputation?.[gang]??0,repRate:passiveRates[gang],cashRate,worth:snapshot.worth}));
 const bottleneck=homeRam<64?'ram':hackingGoal?'hacking':next&&Number.isFinite(next.eta)?next.bottleneck:'balanced';
 const reputationPlanningContext={schemaVersion:1,at:snapshot.at,augReset,nodeReset:snapshot.nodeReset,ownershipSignature:snapshot.ownershipSignature,
  horizonMs:augmentationPaybackHorizon(routeRemainingMs,routeLowerMs),worth:snapshot.worth,cashRate,factionCashRate,recoveryDelays,passiveFactions,repRates:{...reputationWorkRates,...passiveRates},reputation:snapshot.reputation||{},donationUnitCost:snapshot.donationUnitCost,
  targets:(now-snapshot.at<=60000?reputationTargets:[]).filter(t=>Object.entries(channels).some(([k,w])=>w>0&&(t.stats?.[k]??1)>1)||t.priority>=0)
   .sort((a,b)=>hackingContext?(a.completionEtaMs??a.eta)-(b.completionEtaMs??b.eta)||a.eta-b.eta:a.eta-b.eta).slice(0,4).map(t=>({...t,useful:true}))};
 let logGain=0;for(const aug of ready)for(const [key,weight]of Object.entries(channels)){const value=Number(aug.stats?.[key]??1);if(value>0&&Number.isFinite(value))logGain+=weight*Math.log(value);}
 // The wait basket may omit optional NF, but never invent augmentations absent from the install-now basket.
 const waitReady=snapshot.waitReady===undefined?ready:snapshot.waitReady;
 const remaining=new Map();for(const aug of ready){
  if(!remaining.has(aug.name))remaining.set(aug.name,[]);
  remaining.get(aug.name).push(aug);
 }
 const waitBasket=[];
 const waitBasketValid=Array.isArray(waitReady)&&waitReady.every(aug=>{
  if(!aug||!remaining.get(aug.name)?.length)return false;
  waitBasket.push(remaining.get(aug.name).pop());return true;
 });
 let waitLogGain=0;
 if(waitBasketValid)for(const aug of waitBasket)for(const [key,weight]of Object.entries(channels)){
  const value=Number(aug.stats?.[key]??1);if(value>0&&Number.isFinite(value))waitLogGain+=weight*Math.log(value);
 }
 // Discount theoretical multiplier gains: experience and skill are not linear throughput.
 const requiredCount=Number.isSafeInteger(snapshot.requiredCount)&&snapshot.requiredCount>0?snapshot.requiredCount:30;
 const countMilestone=!combat&&Number.isSafeInteger(snapshot.installedCount)&&snapshot.installedCount>=0&&snapshot.installedCount<requiredCount&&snapshot.installedCount+(new Set(ready.filter(a=>a.name!=='NeuroFlux Governor').map(a=>a.name))).size>=requiredCount;
 // Progress toward the count requirement bypasses payback, so it needs a real step: at least a quarter of the remaining
 // count. Any single augmentation used to qualify, so below 30 installs every basket was a "verified milestone": BN6 on
 // 2026-11-29 reset for 3 augmentations (4.4% gain, 1 d 8 h payback, 1 h 21 m rebuild) with 24 still to go.
 const uniqueReady=new Set(ready.filter(a=>a.name!=='NeuroFlux Governor').map(a=>a.name)).size;
 const countProgress=!combat&&Number.isSafeInteger(snapshot.installedCount)&&snapshot.installedCount>=0&&snapshot.installedCount<requiredCount&&
  uniqueReady>=Math.max(1,Math.ceil((requiredCount-snapshot.installedCount)/4));
 const recoveryValid=combat&&nodeReset!==null&&combatRecovery?.nodeReset===nodeReset&&combatRecovery.augReset===augReset&&
  Number.isFinite(combatRecovery.at)&&combatRecovery.at<=now&&now-combatRecovery.at<=90000;
 const samples=recoveryValid&&Array.isArray(combatRecovery.samples)?combatRecovery.samples.filter(s=>typeof combatTarget==='string'&&s.target===combatTarget&&s.nodeReset===nodeReset&&Number.isFinite(s.finishedAt)&&s.finishedAt<=now&&Number.isFinite(s.durationMs)&&s.durationMs>=0&&s.durationMs<=24*60*minute):[];
 const hackingQuote=hackingRecoveryQuote(hackingRecovery,{nodeReset,augReset,now});
 const incomeQuote=incomeRecoveryQuote(incomeRecovery,{nodeReset,augReset,now});
 const recoveryBlocked=incomeQuote.blocked||(combat?!!(recoveryValid&&combatRecovery.recovering):hackingQuote.blocked);
 const casino=casinoFunding?.available===true&&casinoFunding.augReset===augReset&&casinoFunding.nodeReset===nodeReset&&
  Number.isFinite(casinoFunding.at)&&casinoFunding.at<=now&&now-casinoFunding.at<=45000&&
  Number.isFinite(casinoFunding.amount)&&casinoFunding.amount>0&&casinoFunding.amount<=1e10&&
  Number.isFinite(casinoFunding.durationMs)&&casinoFunding.durationMs>=60000&&casinoFunding.durationMs<=5*60*minute?casinoFunding:null;
 const capabilityWarmup=combat?(samples.length?Math.max(minute,...samples.map(s=>s.durationMs)):20*minute):hackingQuote.durationMs;
 const baseWarmup=Math.max(capabilityWarmup,incomeQuote.durationMs);
 const warmup=baseWarmup+(casino?.durationMs||0);
 const capabilityBasis=combat?(samples.length?'Measured time to regain the pre-install safe BlackOp':'Conservative combat recovery fallback'):hackingQuote.basis;
 const recoveryBasis=incomeQuote.durationMs>capabilityWarmup?incomeQuote.basis:capabilityBasis;
 reputationPlanningContext.recoveryAllowanceMs=warmup;
 const reputationForecast=augmentationReputationForecast(ready,reputationPlanningContext,estimateMixedAugmentationWait);
 const soaBenefit=soaInstallBenefit(snapshot,ready,{nodeReset,augReset,now,cashRate});
 const hackingInstallBasket=hackingContext?basketHackingTimeSaved(ready,hackingContext):null;
 const hackingGain=hackingInstallBasket&&hackingInstallBasket.beforeMs>0?Math.min(1,Math.max(0,hackingInstallBasket.timeSavedMs/hackingInstallBasket.beforeMs)):0;
 const gain=Math.max(soaBenefit.gain,reputationForecast.gain,countMilestone ? .5 : 0,Math.max(0,Math.min(2,Math.expm1(logGain)*.5)),hackingGain);
 const economics=snapshot.resetEconomics;
 const economicsKnown=!!economics?.known&&Number.isFinite(economics.replacementCost)&&economics.replacementCost>=0&&
  Number.isFinite(economics.gangLossPerSecond??0)&&(economics.gangLossPerSecond??0)>=0;
 const recoveryCost=economicsKnown?Math.max(0,economics.replacementCost||0)+Math.max(0,economics.gangLossPerSecond||0)*warmup/1000:firstBn9?null:0;
 const casinoCredit=economicsKnown&&casino?Math.min(recoveryCost,casino.amount):0;
 const remainingRecoveryCost=recoveryCost===null?null:Math.max(0,recoveryCost-casinoCredit);
 const resetFundingRate=cashRate+(soaBenefit.gain>0?soaBenefit.rate:0);
 const rebuildMs=remainingRecoveryCost===0?0:remainingRecoveryCost!==null&&resetFundingRate>0?remainingRecoveryCost/resetFundingRate*1000:Infinity;
 const paybackMs=gain>0?warmup+warmup/gain+rebuildMs:Infinity,plateau=now-lastGrowthAt>=10*minute;
 const paybackLimitMs=augmentationPaybackHorizon(routeRemainingMs,routeLowerMs);
  const hackingInstall=hackingContext?hackingInstallValuation({ready,context:hackingContext,recoveryMs:warmup,rebuildMs:Number.isFinite(rebuildMs)?rebuildMs:(rebuildMs===Infinity?Infinity:0),stockLossMs}):null;
 const installGuard=augmentationInstallRouteGuard({route:route??routePlan??installRoute,snapshot,hackingContext,hackingInstall,cashRate,recoveryMs:warmup,stockLossMs,
  installCost:Number.isFinite(installCost)&&installCost>0?installCost:Number.isFinite(snapshot.installCost)?snapshot.installCost:0,stockPositionsValue});
 const hackingMet=Number.isFinite(snapshot.hacking)&&hackingContext&&snapshot.hacking>=hackingContext.targetLevel;
 const hackingInstallOverride=!recoveryBlocked&&!installGuard.blocked&&installGuard.hackingBinding&&!hackingMet&&hackingInstall?.override===true&&ready.some(a=>a.name!=='NeuroFlux Governor');
 let waitCandidate=null;const waitOptions=[];
 for(const candidate of waitBasketValid?waitCandidates:[]){
  let extra=0;for(const [key,weight]of Object.entries(channels)){const value=Number(candidate.stats[key]??1);if(value>0&&Number.isFinite(value))extra+=weight*Math.log(value);}
  const candidateBasket=candidate.augmentations||[{name:candidate.name,stats:candidate.stats}];
  const combinedReputation=augmentationReputationForecast([...waitBasket,...candidateBasket],reputationPlanningContext,estimateMixedAugmentationWait);
  const waitHacking=hackingContext?basketHackingTimeSaved([...waitBasket,...candidateBasket],hackingContext):null;
  const waitHackingGain=waitHacking&&waitHacking.beforeMs>0?Math.min(1,Math.max(0,waitHacking.timeSavedMs/waitHacking.beforeMs)):0;
  const combinedGain=Math.max(soaInstallBenefit(snapshot,waitBasket,{nodeReset,augReset,now,cashRate}).gain,combinedReputation.gain,countMilestone ? .5 : 0,Math.max(0,Math.min(2,Math.expm1(waitLogGain+extra)*.5)),waitHackingGain);
  const comparison=compareAugmentationInstall({gain,combinedGain,waitMs:candidate.eta,recoveryMs:warmup,rebuildMs,
   horizonMs:paybackLimitMs});
  if(comparison.worthWaiting&&candidate.eta<=paybackMs*.25)
   waitOptions.push({...comparison,name:candidate.name,at:snapshot.at,etaMs:candidate.eta,funding:candidate.funding,cashTarget:candidate.cashTarget,gangBundle:candidate.gangBundle});
  if(comparison.worthWaiting&&candidate.eta<=paybackMs*.25&&(!waitCandidate||comparison.waitWork>waitCandidate.waitWork||
   comparison.waitWork===waitCandidate.waitWork&&candidate.eta<waitCandidate.etaMs))
   waitCandidate={...comparison,name:candidate.name,at:snapshot.at,etaMs:candidate.eta,funding:candidate.funding,cashTarget:candidate.cashTarget,gangBundle:candidate.gangBundle};
 }

 const resetPaysBack=!installGuard.blocked&&((economicsKnown&&Number.isFinite(paybackMs)&&paybackMs<=paybackLimitMs)||hackingInstallOverride);
 const protectFirstBn9=firstBn9&&!resetPaysBack;
 const earlyInstall=!installGuard.blocked&&(hackingInstallOverride||(![8].includes(node)&&!protectFirstBn9&&elapsed>=30*minute&&ready.some(a=>a.name!=='NeuroFlux Governor')&&gain>=.2&&paybackMs<=Math.min(paybackLimitMs,Math.max(60*minute,elapsed))&&plateau));
 const imminent=!!waitCandidate;
 const delayMs=installGuard.blocked||protectFirstBn9||gain===0?baseDelay:(node===8&&!hackingInstallOverride?baseDelay:Math.min(baseDelay,30000));
 return {comparisonChannels:channels,earlyInstall,delayMs,bottleneck,gain,soaBenefit,factionRecovery,reputationForecast,reputationPlanningContext,resetPaysBack,paybackLimitMs,hackingRequirement:hackingContext,hackingInstall,hackingTimeSavedMs:hackingInstall?.timeSavedMs??null,hackingInstallOverride,installGuard,installBlocked:installGuard.blocked,waitCandidate,waitOptions:waitOptions.sort((a,b)=>b.waitWork-a.waitWork||a.etaMs-b.etaMs).slice(0,16),countMilestone,countProgress,recoveryBlocked,recoveryMs:warmup,recoveryBasis,recoveryComponents:{capabilityMs:capabilityWarmup,incomeMs:incomeQuote.durationMs,incomeBasis:incomeQuote.basis},resetEconomics:{known:economicsKnown,recoveryCost,remainingRecoveryCost,casinoCredit,casinoDelayMs:casino?.durationMs||0,casinoFunding:casinoFunding||null,rebuildMs:Number.isFinite(rebuildMs)?rebuildMs:null},paybackMs:Number.isFinite(paybackMs)?paybackMs:null,next:next&&{...next,eta:Number.isFinite(next.eta)?next.eta:null},reason:installGuard.blocked?installGuard.reason:earlyInstall?'Useful augmentation gains outweigh estimated restart recovery':protectFirstBn9?(!economicsKnown?'Preserving first BN9 Hacknet infrastructure; rebuild cost is unknown':gain<.2?'Preserving first BN9 Hacknet infrastructure; available augmentations offer little route improvement':'Preserving first BN9 Hacknet infrastructure; estimated reset payback exceeds the planning horizon'):imminent?'Another augmentation is close; allow a bounded wait':'No measured near-term augmentation improvement',observation};
}

/** Observe actual recovery of the same previously safe BlackOp after an install. */
export function observeCombatRecovery(saved,{reset,route,now=Date.now()}={}) {
 if(!reset||!Number.isFinite(now)||!Number.isFinite(reset.lastAugReset)||!Number.isFinite(reset.lastNodeReset))return null;
 const sameNode=saved?.nodeReset===reset.lastNodeReset&&Number.isFinite(saved.at)&&saved.at<=now;
 const routeFresh=route?.nodeReset===reset.lastNodeReset&&route.augReset===reset.lastAugReset&&
  Number.isFinite(route.at)&&route.at<=now&&now-route.at<=45000;
 const fresh=routeFresh&&route.selected==='bladeburner';
 const next=fresh?route.development?.nextBlackOp:null;
 const old=sameNode?saved:null;
 const samples=Array.isArray(old?.samples)?old.samples.filter(s=>s.nodeReset===reset.lastNodeReset&&Number.isFinite(s.augReset)&&s.augReset<=reset.lastAugReset&&Number.isFinite(s.durationMs)&&s.durationMs>=0&&
  s.durationMs<=24*60*minute&&Number.isFinite(s.finishedAt)&&s.finishedAt<=now).slice(-8):[];
 let state={nodeReset:reset.lastNodeReset,augReset:reset.lastAugReset,at:now,samples,recovering:false,target:null,baselineSafe:false};
 const sameAug=old?.augReset===reset.lastAugReset;
 if(sameAug)state={...old,...state,recovering:!!old.recovering,target:old.target,baselineSafe:!!old.baselineSafe};
 else if(old&&old.augReset<reset.lastAugReset&&old.baselineSafe&&typeof old.target==='string'&&
  old.at<=reset.lastAugReset&&reset.lastAugReset-old.at<=90000)
  state={...state,recovering:true,recoveryTarget:old.target,startedAt:reset.lastAugReset};
 if(state.recovering&&old&&sameAug&&now-old.at>90000){state.recovering=false;state.reason='Recovery measurement interrupted';}
 if(state.recovering&&routeFresh&&route.selected!=='bladeburner'){state.recovering=false;state.reason='Selected route changed; discard incomparable recovery';}
 if(state.recovering&&fresh&&next?.name!==state.recoveryTarget){state.recovering=false;state.reason='BlackOp target changed; discard incomparable recovery';}
 if(state.recovering&&next?.name===state.recoveryTarget&&next.safe===true){
  const durationMs=Math.max(0,now-state.startedAt);
  if(Number.isFinite(durationMs)&&durationMs<=24*60*minute)state.samples=[...samples,{nodeReset:reset.lastNodeReset,augReset:reset.lastAugReset,target:state.recoveryTarget,durationMs,finishedAt:now}].slice(-8);
  state.recovering=false;state.reason='Pre-install BlackOp safety recovered';
 }
 if(next&&typeof next.name==='string'){
  state.baselineSafe=next.safe===true||(state.target===next.name&&state.baselineSafe);
  state.target=next.name;
 }
 return state;
}

/** Count heuristics request installs; require economic payback or a verified milestone. */
export function augmentationResetDecision({requested=false,adaptive=true,speed,priority=false,favor=false,countUnlock=false,campaign=false,bn8Quick=false,gangAggressive=false,equipmentLoop=false,remainingMs=null,lowerMs=null,waitWindow=null,now=Date.now(),augReset=null,nodeReset=null}={}) {
 if(!requested)return {allowed:false,reason:'Augmentation threshold not reached'};
 if(!adaptive)return {allowed:true,reason:'Adaptive reset economics explicitly disabled'};
 if(speed?.installBlocked)return {allowed:false,reason:speed.installGuard?.reason||'Install blocked until the Daedalus/Red Pill route improves after reset'};
 if(priority||favor||countUnlock||campaign||bn8Quick)return {allowed:true,reason:'Verified augmentation progression milestone'};
 if(equipmentLoop)return {allowed:true,reason:'Deliberate gang-equipment casino loop'};
 const paybackLimitMs=augmentationPaybackHorizon(remainingMs,lowerMs);
 // An established gang keeps earning through a player reset, which relaxes payback but does not remove it: on
 // 2026-11-29 it approved four BN13 resets in 2.5 h for 1.3-1.8% gains with 1-1.5 day paybacks, ~26 min rebuild each.
 if(gangAggressive&&(Number(speed?.gain)>=.05||speed?.resetPaysBack===true&&Number.isFinite(speed.paybackMs)&&speed.paybackMs>=0&&speed.paybackMs<=paybackLimitMs*2))
  return {allowed:true,reason:'Established gang supports an earlier player augmentation reset'};
 if(speed?.recoveryBlocked)return {allowed:false,reason:'Still rebuilding pre-install route capability'};
 if(speed?.resetPaysBack!==true||!Number.isFinite(speed.paybackMs)||speed.paybackMs<0||speed.paybackMs>paybackLimitMs)
  return {allowed:false,paybackLimitMs,reason:'Available augmentation gains do not repay the estimated rebuild within the '+(paybackLimitMs/60/minute).toFixed(1)+'-hour planning horizon'};
 if(Number.isFinite(remainingMs)&&remainingMs>=0&&speed.paybackMs>=remainingMs*.75)
  return {allowed:false,reason:'The selected BitNode route is expected to finish before an install repays its rebuild'};
 const choices=(Array.isArray(speed.waitOptions)?speed.waitOptions:[speed.waitCandidate]).filter(candidate=>
  candidate?.worthWaiting===true&&typeof candidate.name==='string'&&Number.isFinite(candidate.at)&&candidate.at<=now&&now-candidate.at<=120000&&
  Number.isFinite(candidate.etaMs)&&candidate.etaMs>0&&candidate.etaMs<=Math.min(15*minute,speed.paybackMs*.25));
 if(choices.length&&Number.isFinite(augReset)&&Number.isFinite(nodeReset)){
  const validWindow=waitWindow?.schemaVersion===1&&waitWindow.augReset===augReset&&waitWindow.nodeReset===nodeReset&&
   Number.isFinite(waitWindow.startedAt)&&waitWindow.startedAt>=augReset&&waitWindow.startedAt<=now&&Number.isFinite(waitWindow.expiresAt)&&
   waitWindow.expiresAt>waitWindow.startedAt&&waitWindow.expiresAt-waitWindow.startedAt<=15*minute;
  const window=validWindow?waitWindow:{schemaVersion:1,augReset,nodeReset,startedAt:now,expiresAt:now+15*minute};
  // All targets share this deadline. Switching targets or reloading cannot extend the wait.
  const candidate=choices.find(c=>c.etaMs<=window.expiresAt-now);
  if(candidate)return {allowed:false,reason:'Waiting for '+candidate.name+': bundling it yields more progress after rebuild',
    waitWindow:window,waitPlan:{...candidate,deadline:window.expiresAt}};
 }
 return {allowed:true,reason:'Augmentation gains repay the estimated rebuild'};
}

/** Compare productive work over one common horizon. The numbers are relative work units, not completion ETAs. */
export function compareAugmentationInstall({gain,combinedGain,waitMs,recoveryMs,rebuildMs=0,horizonMs=4*60*minute}={}) {
 const invalid={worthWaiting:false};
 if(![gain,combinedGain,waitMs,recoveryMs,rebuildMs,horizonMs].every(Number.isFinite)||gain<0||combinedGain<gain||
  waitMs<=0||waitMs>15*minute||recoveryMs<0||rebuildMs<0||horizonMs<=0||horizonMs>12*60*minute)return invalid;
 const downtime=recoveryMs+rebuildMs;
 if(waitMs+downtime>=horizonMs)return invalid;
 const installWork=Math.max(0,horizonMs-downtime)*(1+gain);
 const waitWork=waitMs+(horizonMs-waitMs-downtime)*(1+combinedGain);
 const improvement=installWork>0?(waitWork-installWork)/installWork:0;
 return {worthWaiting:combinedGain-gain>=.05&&improvement>=.05,gain,combinedGain,etaMs:waitMs,recoveryMs,rebuildMs,horizonMs,
  installWork,waitWork,improvement};
}


/** Remove only needs that cannot affect any remaining bill as earned rep increases.
 * Different quote slopes remain distinct unless domination is provable. */
export function pruneAugmentationDonationNeeds(needs,earnedRep) {
 const linear=need=>Number.isFinite(need.baseline)&&need.rep>need.baseline;
 if(!needs.length)return needs;
 if(needs.length===1){
  const need=needs[0];
  return need.amount<=0||linear(need)&&Number.isFinite(earnedRep)&&earnedRep>=need.rep?[]:needs;
 }
 const relevant=needs.filter(need=>need.amount>0&&!(linear(need)&&Number.isFinite(earnedRep)&&earnedRep>=need.rep));
 const distinct=relevant.filter((need,index)=>!relevant.slice(0,index).some(other=>
  other.rep===need.rep&&other.baseline===need.baseline&&other.amount===need.amount));
 return distinct.filter(need=>!distinct.some(other=>{
  if(other===need||other.baseline!==need.baseline||!linear(other)||!linear(need)||other.rep<need.rep)return false;
  if(other.rep===need.rep)return other.amount>need.amount;
  // Larger rep target and no smaller cost per rep dominate over all future work.
  const left=other.amount*(need.rep-need.baseline),right=need.amount*(other.rep-other.baseline);
  if(Number.isSafeInteger(left)&&Number.isSafeInteger(right))return left>=right;
  const otherSlope=other.amount/(other.rep-other.baseline),slope=need.amount/(need.rep-need.baseline);
  return Number.isFinite(otherSlope)&&Number.isFinite(slope)&&otherSlope>=slope*(1+1e-12);
 }));
}

/** Repeated augmentations can require the same reputation access. Process it once,
 * ignoring faction/provider order while preserving distinct donation eligibility and quotes. */
export function deduplicateAugmentationRequirements(requirements) {
 if(!Array.isArray(requirements))return null;
 const seen=new Set(),unique=[];
 for(const requirement of requirements){
  if(!Number.isFinite(requirement?.rep)||requirement.rep<0||!Array.isArray(requirement.factions)||!requirement.factions.length||
   requirement.factions.some(f=>typeof f!=='string'||!f)||
   requirement.providers!==undefined&&!Array.isArray(requirement.providers))return null;
  const factions=[...new Set(requirement.factions)].sort();
  const providers=[...new Set((requirement.providers||[]).filter(p=>
   typeof p?.faction==='string'&&factions.includes(p.faction)&&Number.isFinite(p.requiredDonation)&&p.requiredDonation>=0)
   .map(p=>JSON.stringify([p.faction,p.requiredDonation])))].sort();
  const key=JSON.stringify([requirement.rep,factions,providers]);
  if(!seen.has(key)){seen.add(key);unique.push(requirement);}
 }
 return unique;
}

/** Bounded search across work, donation and work-then-donate choices. Every retained state
 * is a feasible conservative estimate; pruning may miss a faster plan, never invent one.
 * Different factions' measured work times are summed. Cash may accrue during work. */
export function estimateMixedAugmentationWait({requirements,cost,worth,cashRate,factionCashRate=cashRate,reputation={},repRates={},plannedDonations={},passiveFactions=[]}={}) {
 if(!Array.isArray(requirements)||!requirements.length||!requirements.some(r=>Array.isArray(r?.providers)&&r.providers.length)||
  !reputation||!repRates||!plannedDonations||typeof plannedDonations!=='object'||
  ![cost,worth,cashRate,factionCashRate].every(Number.isFinite)||cost<0||worth<0||cashRate<0||factionCashRate<0||
  Object.values(plannedDonations).some(value=>!Number.isFinite(value)||value<0))return null;
 const passive=new Set(Array.isArray(passiveFactions)?passiveFactions:[]);
 factionCashRate=Math.min(cashRate,factionCashRate);
 const uniqueRequirements=deduplicateAugmentationRequirements(requirements);
 if(!uniqueRequirements)return null;
 // Reputation from any offering faction already satisfies the requirement. Cash
 // for augmentations and previously planned donations remains in the basket cost.
 const outstandingRequirements=uniqueRequirements.filter(requirement=>!requirement.factions.some(faction=>
  Number.isFinite(reputation[faction])&&reputation[faction]>=0&&reputation[faction]>=requirement.rep));
 // Planned donations buy shared reputation, not consumable credits. They can cover
 // several augmentations from the same faction; their cash stays in the base cost.
 const pendingRequirements=outstandingRequirements.filter(requirement=>!(requirement.providers||[]).some(provider=>
  typeof provider?.faction==='string'&&requirement.factions.includes(provider.faction)&&
  Number.isFinite(provider.requiredDonation)&&provider.requiredDonation>=0&&
  Number.isFinite(plannedDonations[provider.faction])&&plannedDonations[provider.faction]>=provider.requiredDonation));
 const seconds=(gap,rate)=>gap<=0?0:rate>0?gap/rate:Infinity;
 const searchStats={evaluated:0,merged:0,removedNeeds:0,deduplicatedRequirements:requirements.length-uniqueRequirements.length,satisfiedRequirements:uniqueRequirements.length-outstandingRequirements.length,donationCoveredRequirements:outstandingRequirements.length-pendingRequirements.length};
 const summarize=state=>{
  // Preserve the original quote and rep gap. Later work can lower every earlier
  // requirement from this faction; donations buy the maximum remaining gap once.
  const donations=new Map(),obligations=new Map(),work=state.work,goals=state.goals;
  for(const [faction,time]of work)if(time===0&&goals.get(faction)<=reputation[faction]){
   work.delete(faction);goals.delete(faction);
  }
  for(const [faction,original]of state.obligations){
   const needs=pruneAugmentationDonationNeeds(original,goals.get(faction)??reputation[faction]);
   searchStats.removedNeeds+=original.length-needs.length;
   if(!needs.length)continue;
   obligations.set(faction,needs);
   let amount=0;
   for(const need of needs){
    const remaining=Number.isFinite(need.baseline)&&need.rep>need.baseline
     ?Math.ceil(need.amount*Math.max(0,Math.min(1,(need.rep-Math.max(need.baseline,goals.get(faction)??need.baseline))/(need.rep-need.baseline))))
     :need.amount;
    amount=Math.max(amount,remaining);
   }
   donations.set(faction,amount);
  }
  const donationCost=[...donations].reduce((sum,[f,value])=>sum+Math.max(0,value-(plannedDonations[f]??0)),0);
  const activeSeconds=[...work].filter(([f])=>!passive.has(f)).reduce((sum,[,value])=>sum+value,0);
  const passiveSeconds=Math.max(0,...[...work].filter(([f])=>passive.has(f)).map(([,value])=>value));
  const reputationSeconds=Math.max(activeSeconds,passiveSeconds);
  const cashSeconds=seconds(Math.max(0,cost+donationCost-worth),activeSeconds>0?factionCashRate:cashRate);
  return {...state,work,goals,obligations,donations,donationCost,reputationSeconds,cashSeconds,seconds:Math.max(cashSeconds,reputationSeconds)};
 };
 let states=[summarize({work:new Map(),goals:new Map(),obligations:new Map()})],searchLimited=false;
 for(const requirement of pendingRequirements){
  if(!Number.isFinite(requirement?.rep)||requirement.rep<0||!Array.isArray(requirement.factions)||!requirement.factions.length||
   requirement.providers!==undefined&&!Array.isArray(requirement.providers))return null;
  const choices=[],partials=[];
  for(const faction of new Set(requirement.factions)){
   if(typeof faction!=='string')continue;
   const current=reputation[faction],rate=repRates[faction];
   if(Number.isFinite(current)&&current>=0){
    const wait=seconds(Math.max(0,requirement.rep-current),Number.isFinite(rate)&&rate>0?rate:0);
    if(Number.isFinite(wait))choices.push({faction,work:wait,goal:requirement.rep});
   }
  }
  for(const provider of requirement.providers||[]){
   if(typeof provider?.faction!=='string'||!requirement.factions.includes(provider.faction)||!Number.isFinite(provider.requiredDonation)||provider.requiredDonation<0)continue;
   const faction=provider.faction;
   const current=reputation[faction],rate=repRates[faction],gap=requirement.rep-current;
   choices.push({faction,donation:provider.requiredDonation,donationRep:requirement.rep,donationBaseline:Number.isFinite(current)&&current>=0?current:null});
   if(Number.isFinite(current)&&current>=0&&Number.isFinite(rate)&&rate>0&&Number.isFinite(gap)&&gap>0&&provider.requiredDonation>0){
    // Native donations round up. Dividing that quote by the gap gives a conservative
    // cost per rep without assuming an unavailable formula or understating rounding.
    const duration=gap/rate;
    if(Number.isFinite(duration)&&duration>0)partials.push({faction,current,rate,duration,fullDonation:provider.requiredDonation});
   }
  }
  if(!choices.length)return null;
  const unique=new Map();
  for(const state of states){
   const options=choices.slice();
   for(const partial of partials){
    const {faction,current,rate,duration,fullDonation}=partial;
    const credit=plannedDonations[faction]??0,priorDonation=state.donations.get(faction)||0;
    const priorWork=state.work.get(faction)||0,otherWork=state.reputationSeconds-priorWork;
    const otherDonation=state.donationCost-Math.max(0,priorDonation-credit);
    const reductionPerSecond=fullDonation/duration;
    // Work/cash intersection plus sharing breakpoints. A few interior candidates
    // preserve alternatives for later requirements in the bounded search.
    const balance=(cost+otherDonation+fullDonation-credit-worth-factionCashRate*otherWork)/(factionCashRate+reductionPerSecond);
    const boundedBalance=Math.max(0,Math.min(duration,balance));
    const roundedBalance=duration*(1-Math.floor(fullDonation*(1-boundedBalance/duration))/fullDonation);
    const times=new Set([duration*.25,duration*.5,duration*.75,priorWork,
     duration*(1-Math.max(credit,priorDonation)/fullDonation),balance,roundedBalance]);
    for(const raw of times){
     const time=Math.max(0,Math.min(duration,raw));
     if(!Number.isFinite(time)||time<=0||time>=duration)continue;
     const donation=Math.ceil(fullDonation*(1-time/duration));
     const goal=current+rate*time;
     if(Number.isFinite(donation)&&Number.isFinite(goal))
      options.push({faction,work:time,goal,donation:fullDonation,donationRep:requirement.rep,donationBaseline:current});
    }
   }
   for(const choice of options){
    const work=new Map(state.work),goals=new Map(state.goals),obligations=new Map(state.obligations);
    if(choice.work!==undefined){
     work.set(choice.faction,Math.max(work.get(choice.faction)||0,choice.work));
     goals.set(choice.faction,Math.max(goals.get(choice.faction)||0,choice.goal));
    }
    if(choice.donation!==undefined){
     const needs=obligations.get(choice.faction)||[];
     const need={rep:choice.donationRep,baseline:choice.donationBaseline,amount:choice.donation};
     if(!needs.some(n=>n.rep===need.rep&&n.baseline===need.baseline&&n.amount===need.amount))
      obligations.set(choice.faction,[...needs,need]);
    }
    searchStats.evaluated++;
    const candidate=summarize({work,goals,obligations});
    // Keep quote identities in the key: equal bills today can shrink differently
    // after later work. Infinite cash waits can also become funded by that work.
    const key=JSON.stringify([[...candidate.work].sort(),[...candidate.goals].sort(),[...candidate.obligations].sort().map(([f,needs])=>
     [f,needs.map(n=>[n.rep,n.baseline,n.amount]).sort((a,b)=>a[0]-b[0]||a[1]-b[1]||a[2]-b[2])])]);
    if(!unique.has(key))unique.set(key,candidate);else searchStats.merged++;
   }
  }
  const candidates=[...unique.values()].sort((a,b)=>a.seconds-b.seconds||a.donationCost-b.donationCost||a.reputationSeconds-b.reputationSeconds);
  if(candidates.length>64)searchLimited=true;
  states=candidates.slice(0,64);
  if(!states.length)return null;
 }
 const best=states.find(state=>Number.isFinite(state.seconds));
 if(!best)return null;
 return {seconds:best.seconds,donationCost:best.donationCost,reputationSeconds:best.reputationSeconds,cashSeconds:best.cashSeconds,
  workByFaction:Object.fromEntries([...best.work].filter(([f])=>!passive.has(f))),passiveByFaction:Object.fromEntries([...best.work].filter(([f])=>passive.has(f))),workTargets:Object.fromEntries([...best.goals].filter(([f])=>!passive.has(f))),donationsByFaction:Object.fromEntries(best.donations),cashRateDuringWork:factionCashRate,searchLimited,searchStats};
}


/** Recurring source counters plus comparable realized stock profit; stock valuations and
 * non-repeatable reward categories are excluded. Non-stock sources retain the bounded lower
 * median. Stock profit is time-weighted over a rolling window of comparable controller samples,
 * so lumpy realized closes and a controller restart cannot collapse it to zero. */
export function stabilizeAugmentationIncome({snapshot,baseline,previous,augReset,measured=false}) {
 const sourced=Object.hasOwn(snapshot,'income'),mode=sourced?'sources-v1':'legacy-worth-v1',now=snapshot.at;
 const empty={schemaVersion:1,augReset,mode,at:now,samples:[],stockSamples:[],stockRate:0};
 const keys=['hacking','hacknet','gang','sleeves','work','crime','corporation','bladeburner'];
 const stockWindowMs=5*minute;
 const stockRecord=source=>{
  const stock=source?.income?.stock??source?.stock??source?.stockStatus;
  if(!stock||!Number.isFinite(stock.at)||!Number.isFinite(stock.realizedProfit))return null;
  const at=Number.isFinite(source?.income?.at)?source.income.at:source?.at;
  if(Number.isFinite(at)&&(stock.at>at+30000||at-stock.at>30000))return null;
  if(Number.isFinite(stock.augReset)&&stock.augReset!==augReset)return null;
  return stock;
 };
 const comparableStock=(current,base)=>current&&base&&
  (current.pid===undefined||base.pid===undefined||current.pid===base.pid)&&
  (current.nodeReset===undefined||base.nodeReset===undefined||current.nodeReset===base.nodeReset)&&
  (current.augReset===undefined||base.augReset===undefined||current.augReset===base.augReset);
 const stockObservation=stock=>({at:stock.at,pid:stock.pid,nodeReset:stock.nodeReset,augReset:stock.augReset,
  realizedProfit:stock.realizedProfit,corpus:Number.isFinite(stock.corpus)?stock.corpus:Number.isFinite(stock.holdings)?stock.holdings:undefined});
 const validIncome=(income,at)=>income&&Number.isFinite(income.at)&&income.at<=at&&at-income.at<=30000&&
  income.sources&&keys.every(key=>Number.isFinite(income.sources[key]));
 const validPrevious=previous?.cashObservation?.schemaVersion===1&&previous.cashObservation.augReset===augReset&&
  previous.cashObservation.mode===mode&&Number.isFinite(previous.cashObservation.at)&&
  previous.cashObservation.at<=now&&now-previous.cashObservation.at<=5*minute;
 const saved=validPrevious?previous.cashObservation:empty;
 let samples=Array.isArray(saved.samples)?saved.samples.filter(sample=>Number.isFinite(sample.at)&&sample.at<=now&&
  now-sample.at<=5*minute&&Number.isFinite(sample.rate)&&sample.rate>=0).slice(-5):[];
 let stockSeries=Array.isArray(saved.stockSamples)?saved.stockSamples.filter(sample=>sample&&Number.isFinite(sample.at)&&
  sample.at<=now+30000&&Number.isFinite(sample.realizedProfit)&&Number.isFinite(sample.countedProfit)&&
  now-sample.at<=stockWindowMs).slice(-160):[];
 stockSeries=stockSeries.filter((sample,index,all)=>!index||sample.at>=all[index-1].at);
 const currentStock=stockRecord(snapshot),baseStock=baseline?stockRecord(baseline):null;
 if(currentStock){
  const observation=stockObservation(currentStock);
  if(!stockSeries.length&&baseStock&&comparableStock(currentStock,baseStock)&&baseStock.at<=currentStock.at&&
   currentStock.at-baseStock.at<=stockWindowMs)
   stockSeries=[{...stockObservation(baseStock),countedProfit:baseStock.realizedProfit}];
  if(stockSeries.length){
   const last=stockSeries.at(-1);
   if(!comparableStock(last,observation)||observation.at<last.at)stockSeries=[];
   else if(observation.at===last.at&&observation.realizedProfit!==last.realizedProfit){
    stockSeries=[...stockSeries.slice(0,-1),{...observation,countedProfit:last.countedProfit}];
   }
  }
  if(!stockSeries.length)stockSeries=[{...observation,countedProfit:observation.realizedProfit}];
  else if(stockSeries.at(-1).at<observation.at){
   const last=stockSeries.at(-1),dt=(observation.at-last.at)/1000,delta=observation.realizedProfit-last.realizedProfit;
   const priorWindow=stockSeries.filter(sample=>observation.at-sample.at<=stockWindowMs);
   let priorRate=0;
   if(priorWindow.length>=2){
    const first=priorWindow[0],latest=priorWindow.at(-1),span=(latest.at-first.at)/1000;
    if(span>0)priorRate=Math.max(0,(latest.countedProfit-first.countedProfit)/span);
   }else if(stockSeries.length>=2){
    const first=stockSeries.at(-2),latest=stockSeries.at(-1),span=(latest.at-first.at)/1000;
    if(span>0)priorRate=Math.max(0,(latest.countedProfit-first.countedProfit)/span);
   }
   const corpus=Number.isFinite(observation.corpus)?observation.corpus:Number.isFinite(last.corpus)?last.corpus:null;
   const spikeCap=corpus!==null&&corpus>0?corpus*.02:null;
   const spike=priorRate>0&&delta>0&&dt>0&&delta/dt>priorRate*5&&spikeCap!==null&&delta>spikeCap;
   const countedProfit=last.countedProfit+(spike?priorRate*dt:delta);
   stockSeries=[...stockSeries,{...observation,countedProfit}].filter(sample=>observation.at-sample.at<=stockWindowMs).slice(-160);
  }
 }
 let stockRate=0;
 if(sourced&&currentStock&&stockSeries.length>=2){
  const first=stockSeries[0],last=stockSeries.at(-1),span=(last.at-first.at)/1000;
  if(span>0)stockRate=Math.max(0,(last.countedProfit-first.countedProfit)/span);
 }
 if(sourced&&!validIncome(snapshot.income,now))
  return {rate:0,factionRate:0,stockRate:0,state:empty,reason:'Recurring income counters unavailable'};
 const estimate=(field,fallbackField=field)=>{
  const read=sample=>sample&&Number.isFinite(sample[field])?sample[field]:sample?.[fallbackField];
  const valid=samples.map(read).filter(value=>Number.isFinite(value)&&value>=0);
  const last=read(samples.at(-1));
  if(!valid.length||sourced&&valid.length<2||!Number.isFinite(last))return 0;
  const rates=valid.sort((a,b)=>a-b);
  return Math.min(last,rates[Math.floor((rates.length-1)/2)]);
 };
 const result=reason=>{
  const baseRate=estimate('baseRate','rate'),baseFactionRate=estimate('baseFactionRate','factionRate');
  const rate=baseRate+(sourced?stockRate:0);
  const factionRate=sourced?Math.min(rate,baseFactionRate+stockRate):rate;
  return {rate,factionRate,stockRate,state:{...empty,samples,stockSamples:stockSeries,stockRate},reason};
 };
 if(!baseline||!measured)return result(samples.length?'Retaining recent income evidence':'Waiting for income evidence');
 let duration=(now-baseline.at)/1000,raw,factionRaw;
 if(sourced){
  if(!validIncome(baseline.income,baseline.at))
   return {rate:0,factionRate:0,stockRate:0,state:empty,reason:'Waiting for comparable recurring income counters'};
  duration=(snapshot.income.at-baseline.income.at)/1000;
  if(!(duration>=20&&duration<=300))return {rate:0,factionRate:0,stockRate:0,state:empty,reason:'Income counter interval is not comparable'};
  const rateFor=channels=>channels.reduce((sum,key)=>sum+Math.max(0,snapshot.income.sources[key]-baseline.income.sources[key]),0)/duration;
  raw=rateFor(keys);
  factionRaw=rateFor(keys.filter(key=>key!=='work'&&key!=='crime'));
 }else raw=factionRaw=Math.max(0,(snapshot.worth-baseline.worth)/duration);
 if(!Number.isFinite(raw)||raw<0||!Number.isFinite(factionRaw)||factionRaw<0)return {rate:0,factionRate:0,stockRate:0,state:empty,reason:'Invalid income evidence'};
 const stockComponent=Number.isFinite(stockRate)&&stockRate>0?stockRate:0;
 if(!samples.length||samples.at(-1).at<now)samples=[...samples,{at:now,rate:raw+stockComponent,factionRate:factionRaw+stockComponent,
  baseRate:raw,baseFactionRate:factionRaw}].slice(-5);
 return result(sourced?(samples.length<2?'Waiting for confirmed recurring income':'Stable recurring income'):'Smoothed legacy net-worth fallback');
}

/** A stock upgrade can postpone an otherwise approved install only for a short, funded window.
 * History survives reloads; changed prices, routes or income cannot extend an existing deadline. */
export function augmentationFourSigmaWait({route,reset,now=Date.now(),worth,cost,threshold=.9,
 stock,stockPid,income,window=null,paybackMs=null,remainingMs=null}={}) {
 const no=reason=>({wait:false,reason,window});
 if(route!=='hacking')return no('The selected route does not need a 4S installation delay');
 if(!reset||![reset.lastNodeReset,reset.lastAugReset,now].every(Number.isFinite)||now<reset.lastAugReset)return no('Reset timing unavailable');
 if(!Number.isFinite(worth)||worth<0||!Number.isFinite(cost)||cost<=0||!Number.isFinite(threshold)||threshold<0||threshold>1)return no('4S quote unavailable');
 if(worth/cost<threshold)return no('Below the configured 4S proximity threshold');
 if(!Number.isSafeInteger(stockPid)||stockPid<=0||stock?.pid!==stockPid||stock.nodeReset!==reset.lastNodeReset||stock.augReset!==reset.lastAugReset||
  !Number.isFinite(stock.at)||stock.at>now||now-stock.at>60000||stock.fourSigmaFunding?.enabled!==true)return no('No live enabled stock controller quote');
 const fraction=stock.fourSigmaFunding.budgetFraction,reserve=stock.reserve;
 if(!Number.isFinite(fraction)||fraction<=0||fraction>1||!Number.isFinite(reserve)||reserve<0)return no('Stock purchase budget cannot fund 4S');
 const target=(cost+reserve)/fraction;
 if(!Number.isFinite(target))return no('Stock funding target unavailable');
 const gap=Math.max(0,target-worth);
 let rate=0;
 const evidence=income?.cashObservation,samples=Array.isArray(evidence?.samples)?evidence.samples.slice(-2):[];
 if(income?.augReset===reset.lastAugReset&&Number.isFinite(income.at)&&income.at<=now&&now-income.at<=120000&&
  evidence?.schemaVersion===1&&evidence.augReset===reset.lastAugReset&&evidence.mode==='sources-v1'&&samples.length===2&&
  samples.every(s=>s&&Number.isFinite(s.at)&&s.at<=now&&now-s.at<=300000&&Number.isFinite(s.rate)&&s.rate>=0)&&samples[0].at<samples[1].at&&
  now-samples[1].at<=120000&&Number.isFinite(income.cashRate)&&income.cashRate>0)
  rate=Math.min(income.cashRate,...samples.map(s=>s.rate));
 const etaMs=gap===0?0:rate>0?gap/rate*1000:Infinity;
 const limit=Math.min(15*minute,Number.isFinite(paybackMs)?Math.max(0,paybackMs)*.25:15*minute,
  Number.isFinite(remainingMs)&&remainingMs>=0?remainingMs*.1:15*minute);
 if(!Number.isFinite(etaMs)||etaMs>limit||limit<=0)return no('4S funding would delay a useful install too long');
 const same=window?.schemaVersion===1&&window.nodeReset===reset.lastNodeReset&&window.augReset===reset.lastAugReset;
 if(same&&(!Number.isFinite(window.startedAt)||window.startedAt<reset.lastAugReset||window.startedAt>now||!Number.isFinite(window.expiresAt)||
  window.expiresAt<=window.startedAt||window.expiresAt-window.startedAt>15*minute))return no('Invalid saved 4S deadline; proceeding with install');
 const next=same?window:{schemaVersion:1,nodeReset:reset.lastNodeReset,augReset:reset.lastAugReset,startedAt:now,expiresAt:now+limit};
 const deadline=Math.min(next.expiresAt,next.startedAt+limit);
 if(now>=deadline||now+etaMs>deadline)return {wait:false,reason:'The bounded 4S wait has expired or cannot fund in time',window:{...next,expiresAt:deadline}};
 return {wait:true,reason:'4S funding is near enough to wait briefly',window:{...next,expiresAt:deadline},etaMs,target,deadline};
}
