import {sleeveShockRecoveryWorthwhile} from './sleeve-shock-recovery-policy.js';
export function sleeveCrimeChance(sleeve, stats, nodeMultiplier = 1) {
  if (!(stats?.difficulty > 0)) return 0;
  const skills = ['hacking','strength','defense','dexterity','agility','charisma'];
  const weighted = skills.reduce((sum,key)=>sum+(Number(stats[key+'_success_weight'])||0)*(Number(sleeve.skills?.[key])||0),0);
  const int = Math.max(0,Number(sleeve.skills?.intelligence)||0);
  const intelligence = 1 + Math.pow(int,0.8)/600;
  return Math.max(0,Math.min(1,(weighted+0.025*int)/975/stats.difficulty*(Number(sleeve.mults?.crime_success)||1)*intelligence*nodeMultiplier));
}
export function bestSleeveCrime(sleeve, crimes, objective = 'money',nodeMultiplier=1) {
  const reward = stats => Math.max(0, Number(stats?.[objective]) || 0);
  return Object.entries(crimes).filter(([,stats])=>stats?.time>0 && reward(stats)>0)
    .sort((a,b)=>sleeveCrimeChance(sleeve,b[1],nodeMultiplier)*reward(b[1])/b[1].time-sleeveCrimeChance(sleeve,a[1],nodeMultiplier)*reward(a[1])/a[1].time)[0]?.[0] || (objective === 'karma' ? 'Homicide' : 'Mug');
}
/** Native reputation expressions; common favor, faction and intelligence multipliers cancel for one faction. */
export function factionWorkScores(sleeve,context={}) {
  const s=sleeve.skills||{},stat=k=>Math.max(0,Number(s[k])||0);
  const combat=['strength','defense','dexterity','agility'].reduce((sum,k)=>sum+stat(k),0);
  const hacking=stat('hacking'),intelligence=stat('intelligence'),charisma=stat('charisma');
  const share=Number.isFinite(context.shareBonus)&&context.shareBonus>=1?context.shareBonus:1;
  const darknet=Number(context.sf15Level)>=3;
  const scores={hacking:(hacking+intelligence/3+(darknet?charisma*.1:0))/975*share,
    field:.9*(combat+charisma+(hacking+intelligence+(darknet?charisma*.3:0))*share)/975/5.5,
    security:.9*(combat+(darknet?charisma*.3:0)+(hacking+intelligence)*share)/975/4.5};
  return scores;
}
export function bestFactionWork(sleeve,types,context={}) {
  const scores=factionWorkScores(sleeve,context);
  return types.filter(t=>Object.hasOwn(scores,t)).sort((a,b)=>scores[b]-scores[a])[0];
}
/** Relative native reputation within one faction: common favor and node factors cancel.
 * Unknown or malformed snapshots never outrank a valid candidate. */
export function sleeveFactionRepScore(sleeve,types,context={}) {
  const skills=sleeve?.skills;
  if(!skills||!['hacking','strength','defense','dexterity','agility','charisma'].every(k=>Number.isFinite(skills[k])&&skills[k]>=0))return null;
  const intelligence=skills.intelligence??0,mult=sleeve.mults?.faction_rep??1;
  if(!Number.isFinite(intelligence)||intelligence<0||!Number.isFinite(mult)||mult<0)return null;
  const workType=bestFactionWork(sleeve,types,context);if(!workType)return null;
  const score=factionWorkScores(sleeve,context)[workType]*mult*(1+Math.pow(intelligence,.8)/600);
  return Number.isFinite(score)&&score>=0?{workType,score}:null;
}

/** Extract planned faction reputation targets from published augmentation plan records. */
export function augmentationPlanRepTargets(...records) {
  const targets = {};
  const add = (faction, rep) => {
    if (typeof faction !== 'string' || !faction || !Number.isFinite(rep) || rep <= 0) return;
    targets[faction] = Math.max(targets[faction] ?? 0, rep);
  };
  const fromAug = aug => {
    if (!aug || typeof aug !== 'object') return;
    const rep = Number(aug.rep);
    if (Number.isFinite(rep) && rep > 0 && Array.isArray(aug.factions)) for (const faction of aug.factions) add(faction, rep);
    if (Number.isFinite(rep) && rep > 0 && typeof aug.faction === 'string') add(aug.faction, rep);
    if (Array.isArray(aug.requirements)) for (const requirement of aug.requirements) {
      const reqRep = Number(requirement?.rep);
      const value = Number.isFinite(reqRep) && reqRep > 0 ? reqRep : (Number.isFinite(rep) && rep > 0 ? rep : null);
      if (value === null) continue;
      if (Array.isArray(requirement?.factions)) for (const faction of requirement.factions) add(faction, value);
      if (Array.isArray(requirement?.providers)) for (const provider of requirement.providers) add(provider?.faction, value);
    }
  };
  const visit = record => {
    if (!record || typeof record !== 'object') return;
    for (const list of [record.targets, record.speedSnapshot?.targets, record.speedSnapshot?.waitReady, record.reputationPlanningContext?.targets]) {
      if (Array.isArray(list)) for (const aug of list) fromAug(aug);
    }
    const addMap = value => {
      if (Array.isArray(value)) { for (const aug of value) fromAug(aug); return; }
      if (!value || typeof value !== 'object') return;
      if (typeof value.name === 'string' || typeof value.faction === 'string' || Array.isArray(value.factions) || Array.isArray(value.requirements)) { fromAug(value); return; }
      for (const [faction, entry] of Object.entries(value)) {
        if (typeof entry === 'number') add(faction, entry);
        else if (entry && typeof entry === 'object') {
          const rep = Number(entry.rep ?? entry.requiredRep ?? entry.requiredReputation ?? entry.target ?? entry.targetRep);
          if (Number.isFinite(rep)) add(faction, rep);
        }
      }
    };
    const scan = (value, depth = 0) => {
      if (!value || typeof value !== 'object' || depth > 5) return;
      if (Array.isArray(value)) { for (const item of value) scan(item, depth + 1); return; }
      for (const [key, entry] of Object.entries(value)) {
        if (key === 'workTarget' || key === 'workTargets') addMap(entry);
        else if (entry && typeof entry === 'object') scan(entry, depth + 1);
      }
    };
    addMap(record.workTarget);
    addMap(record.workTargets);
    scan(record);
  };
  for (const record of records) visit(record);
  return { hasPlan: Object.keys(targets).length > 0, targets };
}

/** Read the published augmentation plan (progression-speed / faction-manager) for current-reset targets. */
export function readAugmentationRepTargets(ns, reset, now = Date.now()) {
  const records = [];
  for (const file of ['tasks/progression-speed.json', '/Temp/affordable-augs.txt', 'Temp/affordable-augs.txt']) {
    let record;
    try { record = JSON.parse(ns.read(file)); } catch { continue; }
    if (!record || typeof record !== 'object' || Array.isArray(record)) continue;
    const scopes = [record, record.reputationPlanningContext].filter(scope => scope && typeof scope === 'object');
    if (scopes.some(scope => reset && Number.isFinite(reset.lastAugReset) && Number.isFinite(scope.augReset) && scope.augReset !== reset.lastAugReset)) continue;
    if (scopes.some(scope => reset && Number.isFinite(reset.lastNodeReset) && Number.isFinite(scope.nodeReset) && scope.nodeReset !== reset.lastNodeReset)) continue;
    if (scopes.some(scope => Number.isFinite(scope.at) && (scope.at > now + 5000 || now - scope.at > 5 * 60 * 1000))) continue;
    records.push(record);
  }
  return augmentationPlanRepTargets(...records);
}

export function sleeveRepAssignments(sleeves, targets, work, followIndex, bladeburner, actualTasks = [], followTarget = null, prioritizeCritical = false,repContext={}) {
  const assignments={},used=new Set();
  const ready=i=>sleeves[i]?.shock===0;
  const key=target=>target.type+':'+target.name;
  const assign=(i,target,selection=null)=>{
    if(!target || used.has(key(target)))return;
    const workType=target.type==='FACTION'?bestFactionWork(sleeves[i],target.workTypes||[],repContext):null;
    if(target.type==='FACTION'&&!workType)return;
    assignments[i]={...target,workType,...(selection?{selection,relativeRepScore:target.type==='FACTION'?sleeveFactionRepScore(sleeves[i],target.workTypes||[],repContext)?.score??null:null}:{})};used.add(key(target));
  };
  const reserved=new Set(Array.isArray(repContext.reservedSleeves)?repContext.reservedSleeves:[]);
  const eligible=i=>ready(i)&&!reserved.has(i);
  const allTargets=followTarget ? [followTarget,...targets.filter(t=>t.type!==followTarget.type||t.name!==followTarget.name)] : targets;
  const desiredFollow=allTargets.find(t=>t.type===work?.type&&t.name===(work.factionName||work.companyName));
  const followsPlayer=!!desiredFollow && ['FACTION','COMPANY'].includes(work?.type);
  // A sleeve still holding the player's faction/company blocks a second sleeve natively. Vacate an eligible
  // holder and give it the next best target; an ineligible holder blocks following until it can be moved.
  const blockedHolder=followsPlayer && actualTasks.some((t,i)=>i!==followIndex&&t?.type===desiredFollow.type&&(t.factionName||t.companyName)===desiredFollow.name&&!eligible(i));
  const followAvailable=followsPlayer&&eligible(followIndex)&&!blockedHolder;
  // A WD milestone (notably Red Pill reputation) must get a sleeve even when other jobs occupy all sleeves.
  if(prioritizeCritical){
    const critical=targets.filter(t=>t.priority===0);
    // Preserve every critical owner before a new target can select that sleeve.
    for(const target of critical){
      const index=sleeves.findIndex((s,i)=>eligible(i)&&!assignments[i]&&actualTasks[i]?.type===target.type&&(actualTasks[i]?.factionName||actualTasks[i]?.companyName)===target.name);
      if(index>=0)assign(index,target,'retained-owner');
    }
    for(const target of critical){
      if(used.has(key(target)))continue;
      const candidates=sleeves.map((s,i)=>({index:i,quote:target.type==='FACTION'?sleeveFactionRepScore(s,target.workTypes||[],repContext):null})).filter(c=>eligible(c.index)&&!assignments[c.index]);
      const ranked=candidates.filter(c=>c.quote).sort((a,b)=>b.quote.score-a.quote.score||a.index-b.index);
      const index=ranked[0]?.index??candidates[0]?.index??-1;
      if(index>=0)assign(index,target,ranked.length?'highest-relative-reputation':'fallback-no-score');
    }
  }
  // Retain existing owners so two sleeves cannot deadlock while swapping employers.
  for(let i=0;i<sleeves.length;i++)if(eligible(i)) {
    if(assignments[i])continue;
    if(i===followIndex&&followAvailable)continue;
    const actual=actualTasks[i];
    const name=actual?.factionName||actual?.companyName;
    const owner=allTargets.find(t=>t.type===actual?.type&&t.name===name);
    if(followAvailable&&owner&&owner.type===desiredFollow.type&&owner.name===desiredFollow.name)continue;
    assign(i,owner);
  }
  if(followAvailable&&!assignments[followIndex])assign(followIndex,desiredFollow,'follow-player');
  const blockedTarget=blockedHolder?desiredFollow:null;
  for(let i=0;i<sleeves.length;i++)if(eligible(i)&&!assignments[i])
    for(const target of targets){
      if(blockedTarget&&target.type===blockedTarget.type&&target.name===blockedTarget.name)continue;
      if(!used.has(key(target))){assign(i,target);if(assignments[i])break;}
    }
  // Bounded rebalancing: swap an owned target for a materially faster unassigned one, with a per-sleeve cooldown.
  const state=repContext.rebalanceState&&typeof repContext.rebalanceState==='object'?repContext.rebalanceState:
    (repContext.swaps&&typeof repContext.swaps==='object'?repContext:(repContext.rebalanceState={swaps:{}}));
  const swaps=state.swaps&&typeof state.swaps==='object'?state.swaps:(state.swaps={});
  const now=Number.isFinite(repContext.now)?repContext.now:Date.now();
  const cooldown=Number.isFinite(repContext.rebalanceCooldownMs)&&repContext.rebalanceCooldownMs>=0?repContext.rebalanceCooldownMs:10*60*1000;
  const ratio=Number.isFinite(repContext.rebalanceRatio)&&repContext.rebalanceRatio>1?repContext.rebalanceRatio:2;
  const deficitOf=target=>{
    if(Number.isFinite(Number(target?.deficit)))return Math.max(0,Number(target.deficit));
    if(Number.isFinite(Number(target?.requiredRep))&&Number.isFinite(Number(target?.rep)))return Math.max(0,Number(target.requiredRep)-Number(target.rep));
    return null;
  };
  const etaFor=(index,target)=>{
    const deficit=deficitOf(target);if(deficit===null)return null;
    if(target.type!=='FACTION')return deficit;
    const quote=sleeveFactionRepScore(sleeves[index],target.workTypes||[],repContext);
    if(!quote||!(quote.score>0))return deficit>0?Infinity:0;
    return deficit/quote.score;
  };
  for(let i=0;i<sleeves.length;i++){
    if(!eligible(i)||!assignments[i])continue;
    const current=assignments[i];
    if(current.priority===0)continue;
    if(i===followIndex&&followAvailable&&current.type===desiredFollow.type&&current.name===desiredFollow.name)continue;
    const last=Number(swaps[i]);
    if(Number.isFinite(last)&&now-last<cooldown)continue;
    const currentEta=etaFor(i,current);
    if(!(currentEta>0)||!Number.isFinite(currentEta))continue;
    let best=null,bestEta=Infinity;
    for(const target of targets){
      if(used.has(key(target)))continue;
      if(blockedTarget&&target.type===blockedTarget.type&&target.name===blockedTarget.name)continue;
      if(target.type==='FACTION'&&!bestFactionWork(sleeves[i],target.workTypes||[],repContext))continue;
      const eta=etaFor(i,target);
      if(!Number.isFinite(eta)||eta<0)continue;
      if(eta<bestEta||(eta===bestEta&&best&&key(target)<key(best))){best=target;bestEta=eta;}
    }
    if(!best||!(bestEta*ratio<=currentEta))continue;
    used.delete(key(current));
    delete assignments[i];
    assign(i,best,'rebalanced-eta');
    if(assignments[i])swaps[i]=now;else assign(i,current);
  }
  return assignments;
}
export function purchaseSleeveAugBatch(ns,index,names,budget,reserve,claim = () => true,allowed = () => true,diagnostics=false,requireWholeBatch=false) {
  let spent=0;const purchased=[],skipped=[];
  const receipt=()=>diagnostics?{spent,purchased,skipped}:{spent,purchased};
  const skip=(name,reason)=>skipped.push({name,reason});
  if (!Number.isFinite(budget) || budget <= 0) return receipt();
  reserve = Math.max(0, Number(reserve) || 0);
  if(ns.sleeve.getSleeve(index).shock>0){skip(null,'shock recovery required');return receipt();}
  if(requireWholeBatch){
    if(!allowed()){skip(null,'control paused or maintenance active');return receipt();}
    const offered=ns.sleeve.getSleevePurchasableAugs(index),unique=new Set(names);let total=0;
    if(unique.size!==names.length||!names.length){skip(null,'invalid batch');return receipt();}
    for(const name of names){const item=offered.find(a=>a.name===name);if(!item||!Number.isFinite(item.cost)||item.cost<=0){skip(name,'complete batch no longer offered');return receipt();}total+=item.cost;}
    if(total>budget){skip(null,'batch budget exhausted');return receipt();}
    if(ns.getPlayer().money<total+Math.max(reserve,Number(ns.read('reserve.txt'))||0)){skip(null,'cash reserve');return receipt();}
    if(!claim(ns,'sleeves',total)){skip(null,'shared spending allowance or cash-spending restriction');return receipt();}
  }
  for(const name of names){
    if(!allowed()){skip(name,'control paused or maintenance active');break;}
    if(ns.sleeve.getSleeve(index).shock>0){skip(name,'shock recovery required');break;}
    const item=ns.sleeve.getSleevePurchasableAugs(index).find(aug=>aug.name===name);
    const currentReserve=Math.max(0,reserve,Number(ns.read('reserve.txt'))||0);
    if(!item){skip(name,'augmentation no longer offered');continue;}
    if(!(item.cost>0)||!Number.isFinite(item.cost)){skip(name,'invalid price');continue;}
    if(item.cost>budget-spent){skip(name,'batch budget exhausted');continue;}
    if(ns.getPlayer().money<item.cost+currentReserve){skip(name,'cash reserve');continue;}
    if(!requireWholeBatch&&!claim(ns,'sleeves',item.cost)){skip(name,'shared spending allowance or cash-spending restriction');continue;}
    if(ns.sleeve.purchaseSleeveAug(index,name)){spent+=item.cost;purchased.push(name);}
    else {skip(name,'native purchase rejected');if(requireWholeBatch)break;}
  }
  return receipt();
}

export function sleeveTaskMatches(actual, command, args) {
  if(!actual)return false;
  if(command.includes('setToShockRecovery'))return actual.type==='RECOVERY';
  if(command.includes('setToSynchronize'))return actual.type==='SYNCHRO';
  if(command.includes('setToCommitCrime'))return actual.type==='CRIME'&&actual.crimeType===args[1];
  if(command.includes('setToFactionWork'))return actual.type==='FACTION'&&actual.factionName===args[1]&&actual.factionWorkType===args[2];
  if(command.includes('setToCompanyWork'))return actual.type==='COMPANY'&&actual.companyName===args[1];
  if(command.includes('setToBladeburnerAction')) {
    if(args[1]==='Infiltrate Synthoids')return actual.type==='INFILTRATE';
    if(args[1]==='Support main sleeve')return actual.type==='SUPPORT';
    if(args[1]==='Take on contracts')return actual.type==='BLADEBURNER'&&actual.actionType==='Contracts'&&actual.actionName===args[2];
    return actual.type==='BLADEBURNER'&&actual.actionType==='General'&&actual.actionName===args[1];
  }
  if(command.includes('setToGymWorkout'))return actual.type==='CLASS'&&actual.location===args[1]&&String(actual.classType).toLowerCase().includes(String(args[2]).toLowerCase());
  if(command.includes('setToUniversityCourse'))return actual.type==='CLASS'&&actual.location===args[1]&&actual.classType===args[2];
  return false;
}
export function maximumSleeves(reset) {
  const sf=typeof reset.ownedSF?.get==='function'?reset.ownedSF.get(10):reset.ownedSF?.[10];
  return 5 + Math.min(3, Math.max(0, Math.floor(Number(sf) || 0)) + (reset.currentNode === 10 ? 1 : 0));
}

/** Explicit reserves may increase, but never reduce, the shared wallet reserve. */
export function sleeveReserves(options, globalReserve) {
  const finite = value => Number.isFinite(Number(value)) ? Math.max(0, Number(value)) : 0;
  const reserve = Math.max(finite(globalReserve), finite(options.reserve));
  return {reserve, trainingReserve:Math.max(reserve,finite(options['training-reserve']))};
}


export function sleeveControlAllowed(ns,parent,script) {
 if(!ns.isRunning(parent)||ns.read('remote-control/paused/'+script+'.txt').trim()==='true')return false;
 // Honor the lease's scope. It lists the scripts being replaced, so reloading gangs.js or daemon.js must not freeze
 // sleeve control; a lease that names nothing is a hold on everything. Keeping this function free of module-level
 // references matters: sleeve.js embeds its source into a remote command.
 try{
  const r=JSON.parse(ns.read('tasks/automation-maintenance.json'));
  if(r.expiresAt>Date.now()&&ns.isRunning(r.ownerPid)){
   if(!Array.isArray(r.scripts)||!r.scripts.length)return false;
   const caller=String(script).replace(/^\/+/,'');
   if(r.scripts.some(s=>String(s).replace(/^\/+/,'')===caller))return false;
  }
 }catch{}
 return true;
}
export function sleeveOptionsError(o) {
 for(const name of ['min-shock-recovery'])if(!Number.isFinite(o[name])||o[name]<0||o[name]>100)return name+' must be between 0 and 100';
 for(const name of ['shock-recovery','homicide-chance-threshold','aug-budget'])if(!Number.isFinite(o[name])||o[name]<0||o[name]>1)return name+' must be between 0 and 1';
 for(const name of ['buy-cooldown','training-cap-seconds','failed-bladeburner-contract-cooldown','train-to-strength','train-to-defense','train-to-dexterity','train-to-agility','study-to-hacking','study-to-charisma'])if(!Number.isFinite(o[name])||o[name]<0)return name+' must be finite and nonnegative';
 for(const name of ['early-money-target','early-money-seconds'])if(o[name]!=null&&(!Number.isFinite(o[name])||o[name]<0))return name+' must be finite and nonnegative';
 for(const name of ['reserve','training-reserve'])if(o[name]!=null&&(typeof o[name]==='boolean'||o[name]===''||!Number.isFinite(Number(o[name]))||Number(o[name])<0))return name+' must be finite and nonnegative';
 if(!Number.isSafeInteger(o['min-aug-batch'])||o['min-aug-batch']<1)return 'min-aug-batch must be a positive integer';
 return null;
}


/** Match the allocator's current epoch and reset rules before planning a batch. */
export function sleeveAugSpendingBudget(ns,requested) {
 const budget=Math.max(0,Number(requested)||0);
 let plan;try{plan=JSON.parse(ns.read('tasks/spending-plan.json'));}catch{return budget;}
 if(!plan||!Number.isFinite(plan.expiresAt)||!plan.allowances||plan.expiresAt<=Date.now()||!ns.isRunning(plan.ownerPid)||plan.reset!==ns.getResetInfo().lastAugReset)return budget;
 let usage;try{usage=JSON.parse(ns.read('tasks/spending-usage.json'));}catch{}
 const used=usage?.epoch===plan.epoch?Math.max(0,Number(usage.spent?.sleeves)||0):0;
 return Math.min(budget,Math.max(0,(Number(plan.allowances.sleeves)||0)-used));
}


/** Keep support stable and add only enough healthy sleeves to cover a live Black Op shortfall. */
export function sleeveBladeburnerSupport(sleeves,actualTasks,plan) {
 const ready=i=>sleeves[i]?.shock===0;
 const existing=sleeves.map((_,i)=>i).filter(i=>actualTasks[i]?.type==='SUPPORT');
 if(plan?.state==='protected-black-op')return existing.filter(ready);
 if(!['needs-recruitment','ready'].includes(plan?.state)||!Number.isInteger(plan.required)||!Number.isInteger(plan.available)||plan.required<0||plan.available<0)return [];
 const humans=Math.max(0,plan.available-existing.length),needed=Math.max(0,plan.required-humans);
 const cost=i=>['FACTION','COMPANY'].includes(actualTasks[i]?.type)?2:actualTasks[i]?.type==='BLADEBURNER'&&actualTasks[i]?.actionType==='Contracts'?1:0;
 const available=sleeves.map((_,i)=>i).filter(i=>ready(i)&&!existing.includes(i)).sort((a,b)=>cost(a)-cost(b)||a-b);
 const eligible=[...existing.filter(ready),...available];
 return eligible.slice(0,needed);
}

/** Native shock recovery per second while recovering: 0.0001 passive + 0.0002 work per 200 ms cycle. */
export const sleeveRecoveryPerSecond = 0.0015;

/** Opening milestones take precedence over paid training and optional reputation work. */
export function sleeveStartupPlan({sleeves=[],tasks=[],crimes={},money=0,casinoPending=true,
  gangAvailable=false,inGang=false,karma=0,intelligence=0,previousWorkers=[],enabled=true,nodeMultiplier=1,externalKarmaPerSecond=0,recoveryRates=[],earlyMoneyTarget=0,bitNodeAgeSeconds=0,earlyMoneySeconds=0,shockRecoveryHorizonSeconds=24*3600,karmaPending=false}) {
  const assignments={},result={stage:'normal',urgent:false,assignments,workers:[]};
  if(!enabled)return result;
  const rate=(s,objective)=>{
    const name=bestSleeveCrime(s,crimes,objective,nodeMultiplier),stats=crimes[name];
    return stats?.time>0?sleeveCrimeChance(s,stats,nodeMultiplier)*Math.max(0,Number(stats[objective])||0)/(stats.time/1000):0;
  };
  if(casinoPending&&money<300000){
    result.stage='casino-seed';result.urgent=true;
    for(let i=0;i<sleeves.length;i++)assignments[i]='money';
    result.workers=sleeves.map((_,i)=>i);return result;
  }
  // Early-node cash bootstrap: casino seeding is only $300k. Keep sleeves on
  // their best money crime while the player is still building a starting bank.
  {const target=Number(earlyMoneyTarget),window=Number(earlyMoneySeconds),age=Number(bitNodeAgeSeconds);
   if(Number.isFinite(target)&&target>0&&Number.isFinite(window)&&window>0&&Number.isFinite(age)&&age>=0&&age<window&&money<target){
    result.stage='early-money';result.urgent=true;
    for(let i=0;i<sleeves.length;i++)assignments[i]='money';
    result.workers=sleeves.map((_,i)=>i);return result;
   }}
  if(gangAvailable&&!inGang&&karma>-54000){
    result.stage='gang-karma';result.urgent=true;
    const full=sleeves.map(s=>rate(s,'karma'));
    const rates=sleeves.map((s,i)=>full[i]*Math.max(0,Math.min(100,Number(s.sync)||0))/100);
    const remaining=Math.max(0,54000+karma);
    const external=Number.isFinite(externalKarmaPerSecond)?Math.max(0,externalKarmaPerSecond):0;
    const recoveryRate=(s,i)=>Number.isFinite(recoveryRates[i])&&recoveryRates[i]>0?recoveryRates[i]:sleeveRecoveryPerSecond*(1+.75*Math.pow(Math.max(0,Number(s.skills?.intelligence)||0),.8)/600);
    // Very weak, shocked sleeves lose most training XP. Recover them while a productive
    // worker keeps karma moving, unless the gang milestone is already close.
    const conditioning=new Set(sleeves.map((s,i)=>{
      const name=bestSleeveCrime(s,crimes,'karma',nodeMultiplier),stats=crimes[name];
      const int=Math.max(0,Number(s.skills?.intelligence)||0);
      const recoverySeconds=Math.max(0,Number(s.shock)||0)/recoveryRate(s,i);
      const total=external+rates.reduce((sum,r)=>sum+r,0);
      return s.shock>25&&sleeveCrimeChance(s,stats,nodeMultiplier)<.1&&
        total>0&&remaining/total>recoverySeconds?i:null;
    }).filter(i=>i!==null));
    // Keep the best currently available worker when every sleeve needs conditioning.
    if(external===0&&conditioning.size===sleeves.length&&sleeves.length)
      conditioning.delete(rates.indexOf(Math.max(...rates)));
    result.conditioning=[...conditioning];
    // Enumerate at most 256 subsets for the native maximum of eight sleeves.
    // Cost = gang ETA plus mean extra recovery time caused by postponing recovery.
    const evaluate=workers=>{
      const total=external+workers.reduce((sum,i)=>sum+rates[i],0);
      if(workers.some(i=>conditioning.has(i)))return {workers,eta:Infinity,score:Infinity};
      if(!(total>0))return {workers,eta:Infinity,score:Infinity};
      const eta=remaining/total;
      const debt=workers.reduce((sum,i)=>{
        const s=sleeves[i],int=Math.max(0,Number(s.skills?.intelligence)||0);
        const bonus=1+.75*Math.pow(int,.8)/600;
        const shock=Math.max(0,Number(s.shock)||0),passive=recoveryRate(s,i)/3,recovery=recoveryRate(s,i);
        return sum+(Math.max(0,shock-passive*eta)-Math.max(0,shock-recovery*eta))/recovery;
      },0)/Math.max(1,sleeves.length);
      return {workers,eta,score:eta+debt};
    };
    const mandatory=sleeves.map((s,i)=>i).filter(i=>sleeves[i].shock===0&&sleeves[i].sync>=100&&rates[i]>0);
    let best=evaluate([]);
    for(let mask=1;mask<(1<<Math.min(8,sleeves.length));mask++){
      const candidate=evaluate([...new Set([...mandatory,...sleeves.map((_,i)=>i).filter(i=>mask&(1<<i))])]);
      if(candidate.score<best.score)best=candidate;
    }
    const prior=evaluate([...new Set([...mandatory,...previousWorkers.filter(i=>Number.isInteger(i)&&i>=0&&i<sleeves.length)])]);
    if(Number.isFinite(prior.score)&&prior.score<=best.score*1.02)best=prior;
    let workers=best.workers;
    if(!workers.length&&sleeves.length&&external===0){
      const index=full.indexOf(Math.max(...full));workers=[index];
    }
    result.workers=workers;result.etaSeconds=Number.isFinite(best.eta)?best.eta:null;
    let synchronize=null;
    for(let i=0;i<sleeves.length;i++){
      const sleeve=sleeves[i];
      if(!workers.includes(i)){assignments[i]=sleeve.shock>0?'recovery':sleeve.sync<100?'sync':'karma';continue;}
      const sync=Math.max(0,Math.min(100,Number(sleeve.sync)||0));
      const int=Math.max(0,Number(intelligence)||0);
      const syncPerSecond=.001*(1+.5*Math.pow(int,.8)/600);
      const syncSeconds=(100-sync)/syncPerSecond;
      const other=external+workers.reduce((sum,j)=>sum+(j===i?0:rates[j]),0);
      const current=other+rates[i];
      const leftAfterSync=Math.max(0,remaining-other*syncSeconds);
      const after=other+full[i];
      const syncEta=other>0&&remaining<=other*syncSeconds?remaining/other:syncSeconds+(after>0?leftAfterSync/after:Infinity);
      const worthSync=sync<100&&full[i]>0&&(current<=0||syncEta<remaining/current*.95);
      assignments[i]='karma';
      if(worthSync&&(!synchronize||syncEta<synchronize.eta))synchronize={index:i,eta:syncEta};
    }
    // Synchronize at most one productive worker at a time; the others keep earning the modeled karma.
    if(synchronize){assignments[synchronize.index]='sync';result.etaSeconds=Number.isFinite(synchronize.eta)?synchronize.eta:null;}
    return result;
  }
  // Outside urgent milestones, remove shock only when recovery pays off over the horizon.
  for(let i=0;i<sleeves.length;i++){
    if(!karmaPending&&sleeves[i].shock>0&&Number(shockRecoveryHorizonSeconds)>0&&
      sleeveShockRecoveryWorthwhile({shock:sleeves[i].shock,intelligence:sleeves[i].skills?.intelligence,horizonSeconds:Number(shockRecoveryHorizonSeconds)}))
      assignments[i]='recovery';
  }
  if(Object.keys(assignments).length)result.stage='conditioning';
  return result;
}

/** Native HRC restores 1% of the player's maximum stamina per 60 s sleeve action. */
export const sleeveHrcStaminaGainPct = 1;
/** Native Training grants 0.04 * stamina skill multiplier permanent max-stamina bonus per 30 s action. */
export const sleeveTrainingStaminaBonus = 0.04;
/** Native Field Analysis grants 0.1 * BladeburnerRank node multiplier shared rank per 30 s action. */
export const sleeveFieldAnalysisRankGain = 0.1;

/** Native Recruitment success chance: cha^0.45 / (teamSize - sleeveSize + 1). Human team size persists. */
export function sleeveRecruitmentChance(charisma, teamSize = 0, sleeveSize = 0) {
 const cha = Math.max(0, Number(charisma) || 0);
 const humans = Math.max(0, (Number(teamSize) || 0) - (Number(sleeveSize) || 0));
 return Math.pow(cha, 0.45) / (humans + 1);
}

function sleevePlanStamina(plan, settings = {}) {
 const clamp = value => Math.max(0, Math.min(1, value));
 const raw = plan?.stamina;
 if (Array.isArray(raw) && raw.length >= 2 && Number.isFinite(raw[0]) && Number.isFinite(raw[1]) && raw[1] > 0)
  return { current: raw[0], max: raw[1], fraction: clamp(raw[0] / raw[1]) };
 if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
  const current = Number(raw.current ?? raw.value ?? raw[0]);
  const max = Number(raw.max ?? raw.maximum ?? raw[1]);
  if (Number.isFinite(current) && Number.isFinite(max) && max > 0) return { current, max, fraction: clamp(current / max) };
 }
 if (Number.isFinite(plan?.currentStamina) && Number.isFinite(plan?.maxStamina) && plan.maxStamina > 0)
  return { current: plan.currentStamina, max: plan.maxStamina, fraction: clamp(plan.currentStamina / plan.maxStamina) };
 let pct;
 if (Number.isFinite(plan?.staminaPct)) pct = plan.staminaPct;
 else if (Number.isFinite(settings.staminaPct)) pct = settings.staminaPct;
 else if (typeof raw === 'number' && Number.isFinite(raw)) pct = raw;
 if (Number.isFinite(pct)) {
  const fraction = clamp(pct > 1 ? pct / 100 : pct);
  return { current: fraction, max: 1, fraction };
 }
 return null;
}

function sleevePlanTeam(plan, settings = {}) {
 const first = (...values) => values.filter(v => v !== null && v !== undefined && v !== '').map(Number).find(Number.isFinite);
 const explicit = first(plan?.team, plan?.humanTeam, settings.team, settings.humanTeam);
 if (explicit !== undefined) return Math.max(0, explicit);
 const total = first(plan?.teamSize, plan?.available, settings.teamSize, settings.available);
 if (total === undefined) return 0;
 const supporting = first(plan?.sleeveSize, plan?.supportingSleeves, settings.sleeveSize, settings.supportingSleeves) ?? 0;
 return Math.max(0, total - supporting);
}

/** Assign useful general actions and ranked spare-sleeve work for the player's Bladeburner state. */
export function sleeveBladeburnerTasks(sleeves,tasks,plan,support=[],combatEnabled=true,settings={}) {
 const assignments={};
 if(!plan||!Number.isFinite(plan.chaos)||!Number.isFinite(plan.threshold)||plan.threshold<=0||plan.threshold>1)return assignments;
 const options=settings&&typeof settings==='object'?settings:{};
 support=Array.isArray(support)?support:[];
 const eligible=sleeves.map((s,i)=>i).filter(i=>sleeves[i].shock===0&&!support.includes(i)&&!['FACTION','COMPANY'].includes(tasks[i]?.type));
 const take=(action)=>{
  const index=eligible.find(i=>tasks[i]?.type==='BLADEBURNER'&&tasks[i]?.actionName===action)??eligible[0];
  if(index===undefined)return;
  eligible.splice(eligible.indexOf(index),1);assignments[index]=action;
 };
 const chaosWorkers=plan.chaos>50?Math.min(eligible.length,Math.ceil((plan.chaos-50)/25)):0;
 for(let n=0;n<chaosWorkers;n++)take('Diplomacy');
 const chance=plan.chance,known=Array.isArray(chance)&&chance.length===2&&chance.every(Number.isFinite)&&chance[0]>=0&&chance[1]>=chance[0]&&chance[1]<=1;
 const early=plan.preparingStats===true&&Number.isFinite(plan.rankEtaMs)&&plan.rankEtaMs>0&&plan.rankEtaMs<=900000&&known&&chance[1]<plan.threshold&&(plan.statStalled===true||Number.isFinite(plan.statEtaMs)&&plan.statEtaMs>plan.rankEtaMs);
 const blocked=(plan.rankReady||early)&&known&&chance[0]<plan.threshold;
 const uncertain=blocked&&chance[1]>=plan.threshold&&chance[1]-chance[0]>.01;
 // Population analysis helps farming missions, not Black Op capability.
 if(plan.farmingUncertain===true)take('Field Analysis');
 const supply=plan.rankSupply,runwayKnown=supply?.version===1&&[supply.supply,supply.cycleMs,supply.runwayMs,supply.speed].every(Number.isFinite)&&supply.supply>=1&&supply.cycleMs>0&&[1,5].includes(supply.speed)&&supply.runwayMs>=0&&Math.abs(supply.runwayMs-supply.supply*supply.cycleMs/supply.speed)<1;
 const lowCounts=runwayKnown?supply.runwayMs<120000:Object.values(plan.counts||{}).some(n=>Number.isFinite(n)&&n<20);
 const flag=(...values)=>values.some(v=>v===true);
 const contractsEnabled=flag(options.enableBladeburnerContracts,options['enable-bladeburner-contracts'],options.contracts,options.enableContracts,plan.enableBladeburnerContracts,plan['enable-bladeburner-contracts'],plan.enableContracts);
 const teamBuilding=flag(options.enableBladeburnerTeamBuilding,options['enable-bladeburner-team-building'],options.teamBuilding,options.enableRecruitment,plan.enableBladeburnerTeamBuilding,plan['enable-bladeburner-team-building']);
 const stamina=sleevePlanStamina(plan,options);
 const threshold=[plan.staminaThreshold,plan.lowStaminaPct,plan.highStaminaPct,options.staminaThreshold].map(Number).find(v=>Number.isFinite(v)&&v>0&&v<=1)??0.5;
 const lowStamina=!!stamina&&stamina.fraction<threshold;
 const opsPlanned=plan.opsPlanned===true||plan.operationsPlanned===true||plan.blackOpsPlanned===true||plan.blackOpPlanned===true||plan.planningBlackOp===true||typeof plan.target==='string'&&plan.target.length>0||typeof plan.nextBlackOp==='string'&&plan.nextBlackOp.length>0;
 const trainingSignal=plan.trainingEnabled===true||plan.trainingAllowed===true||plan.training===true||plan.trainingMilestone?.eligible===true||options.trainingEnabled===true||options.trainingAllowed===true;
 const reserved=new Set([...(Array.isArray(options.reservedIndices)?options.reservedIndices:[]),...(Array.isArray(options.explicitReservations)?options.explicitReservations:[])].filter(i=>Number.isInteger(i)&&i>=0&&i<8));
 const rich=!!(stamina||opsPlanned||contractsEnabled||teamBuilding||trainingSignal||reserved.size||options.teamSize!=null||options.player||plan.player||plan.skills||Number.isFinite(plan.rank)||Number.isFinite(plan.rankMult)||plan.actionMetrics||plan.fieldAnalysis||Number.isFinite(plan.fieldAnalysisRankGain)||Number.isFinite(plan.rankGain)||plan.disableTraining!==undefined);
 if(!rich){
  if(runwayKnown&&!blocked&&!uncertain){
   const horizon=Number.isFinite(plan.rankEtaMs)&&plan.rankEtaMs>0?Math.min(600000,Math.max(120000,plan.rankEtaMs)):600000;
   const desired=Math.max(1,Math.ceil(eligible.length*Math.max(0,1-supply.runwayMs/horizon)));
   for(let n=0;n<desired;n++)take('Infiltrate Synthoids');
  }else if(lowCounts||!blocked||uncertain||early)take('Infiltrate Synthoids');
  for(const i of eligible)assignments[i]=(blocked&&!uncertain||runwayKnown&&!blocked&&!uncertain)&&combatEnabled?'combat-xp':'Infiltrate Synthoids';
  return assignments;
 }
 // Caller-supplied reservations stay available for the explicit option paths in sleeve.js.
 for(const index of [...reserved].sort((a,b)=>a-b)){const at=eligible.indexOf(index);if(at>=0)eligible.splice(at,1);}
 // Contracts reserve sleeves 1..3 (or verified candidates) so the explicit contract option is preserved under an adaptive plan.
 if(contractsEnabled){
  const candidates=Array.isArray(options.contractCandidates)?options.contractCandidates:Array.isArray(options.contractReservations)?options.contractReservations:Array.isArray(plan.contractCandidates)?plan.contractCandidates:[1,2,3];
  for(const index of candidates){
   if(!Number.isInteger(index)||!eligible.includes(index))continue;
   eligible.splice(eligible.indexOf(index),1);assignments[index]='Take on contracts';
  }
 }
 // Team building reserves a supporting sleeve and a recruiter chosen by native Recruitment chance.
 if(teamBuilding){
  const supportIndex=eligible.includes(0)?0:eligible[0];
  if(supportIndex!==undefined){eligible.splice(eligible.indexOf(supportIndex),1);assignments[supportIndex]='Support main sleeve';}
  if(eligible.length){
   const humanTeam=sleevePlanTeam(plan,options);
   const charismaOf=index=>{const sleeve=sleeves[index],cha=sleeve?.skills?.charisma;return Number.isFinite(cha)?cha:plan.player?.skills?.charisma??plan.charisma??1;};
   let recruitIndex=eligible[0],bestScore=-Infinity;
   for(const index of eligible){
    const score=sleeveRecruitmentChance(charismaOf(index),humanTeam+1,1);
    if(score>bestScore+1e-12||Math.abs(score-bestScore)<=1e-12&&index===7&&recruitIndex!==7){bestScore=score;recruitIndex=index;}
   }
   eligible.splice(eligible.indexOf(recruitIndex),1);assignments[recruitIndex]='Recruitment';
  }
 }
 const hrcCondition=lowStamina||opsPlanned;
 let horizon=600000;
 if(runwayKnown){
  horizon=Number.isFinite(plan.rankEtaMs)&&plan.rankEtaMs>0?Math.min(600000,Math.max(120000,plan.rankEtaMs)):600000;
  if(!blocked&&!uncertain){const desired=Math.max(1,Math.ceil(eligible.length*Math.max(0,1-supply.runwayMs/horizon)));for(let n=0;n<desired;n++)take('Infiltrate Synthoids');}
 }
 if(!hrcCondition&&(lowCounts||!blocked||uncertain||early))take('Infiltrate Synthoids');
 // Spare healthy sleeves restore player stamina when it is low or ops are planned; Training can outrank this when explicitly enabled.
 if(hrcCondition&&!(opsPlanned&&!lowStamina&&trainingSignal)&&eligible.length){
  for(const index of eligible.splice(0))assignments[index]='Hyperbolic Regeneration Chamber';
  return assignments;
 }
 const firstFinite=(...values)=>values.filter(v=>v!==null&&v!==undefined&&v!=='').map(Number).find(Number.isFinite);
 const rankMult=firstFinite(plan.rankMult,plan.bladeburnerRankMult,plan.rankMultiplier,plan.nodeMultipliers?.BladeburnerRank)??1;
 const staminaMult=firstFinite(plan.staminaMult,plan.bladeburnerSkillMults?.Stamina,plan.skills?.Stamina)??1;
 const maxStamina=stamina?.max??firstFinite(plan.maxStamina,plan.player?.maxStamina);
 const fieldMetric=plan.actionMetrics?.['Field Analysis'];
 const fieldActionMs=firstFinite(fieldMetric?.time,plan.fieldAnalysis?.time,plan.fieldAnalysisTime);
 const fieldSeconds=fieldActionMs!==undefined?Math.max(1,fieldActionMs>1000?fieldActionMs/1000:fieldActionMs):30;
 const fieldRankGain=firstFinite(plan.fieldAnalysisRankGain,plan.fieldAnalysis?.gain,plan.sharedRankGain,fieldMetric?.gain)??sleeveFieldAnalysisRankGain*rankMult;
 const fieldExplicitRate=firstFinite(plan.fieldAnalysisGainPerSecond,plan.sharedRankGainPerSecond,plan.rankGainPerSecond);
 const trainingMetric=plan.actionMetrics?.Training;
 const trainingActionMs=firstFinite(trainingMetric?.time,plan.training?.time,plan.trainingTime);
 const trainingSeconds=trainingActionMs!==undefined?Math.max(1,trainingActionMs>1000?trainingActionMs/1000:trainingActionMs):30;
 const trainingBonus=firstFinite(plan.training?.staminaBonus,plan.staminaBonusGain,plan.trainingStaminaBonus)??sleeveTrainingStaminaBonus*staminaMult;
 const trainingExplicitRate=firstFinite(plan.trainingStaminaBonusPerSecond,plan.staminaBonusPerSecond);
 const maxSt=Number.isFinite(maxStamina)&&maxStamina>0?maxStamina:1000;
 const trainingDisabled=plan.disableTraining===true||plan.trainingEnabled===false||plan.trainingAllowed===false||options.disableTraining===true||options.trainingEnabled===false;
 const trainingAvailable=!trainingDisabled&&(trainingSignal||!!stamina||Number.isFinite(plan.staminaBonusGain)||Number.isFinite(plan.trainingStaminaBonus)||plan.player?.skills?.agility!==undefined);
 const combatEligible=(blocked&&!uncertain||runwayKnown&&!blocked&&!uncertain)&&combatEnabled;
 const combatScore=combatEligible?2.4:0.5;
 let scarcity=0.2;
 if(runwayKnown)scarcity=Math.max(0,Math.min(1,1-supply.runwayMs/horizon));
 else if(lowCounts)scarcity=0.8;
 const infiltrateScore=0.6+1.4*scarcity;
 const fieldScoreFor=index=>{
  const sleeve=sleeves[index]||{},mults=sleeve.mults||plan.player?.mults||{};
  const hackingExp=20*(firstFinite(mults.hacking_exp)??1),chaExp=20*(firstFinite(mults.charisma_exp)??1),intExp=0.003*(firstFinite(mults.intelligence_exp)??1);
  const sync=Number.isFinite(sleeve.sync)?Math.max(0,Math.min(100,sleeve.sync))/100:1;
  const expRate=(hackingExp+chaExp+intExp)/fieldSeconds*sync;
  let score=1.1+0.35*expRate+60*(fieldRankGain/fieldSeconds);
  if(Number.isFinite(fieldExplicitRate))score+=60*fieldExplicitRate;
  if(plan.farmingUncertain===true)score+=0.5;
  if(Number.isFinite(fieldMetric?.score))score+=fieldMetric.score;
  return score;
 };
 const trainingScoreFor=index=>{
  const sleeve=sleeves[index]||{},mults=sleeve.mults||plan.player?.mults||{};
  const avgExp=firstFinite(mults.strength_exp,mults.defense_exp,mults.dexterity_exp,mults.agility_exp,plan.player?.skills?1:undefined)??1;
  const sync=Number.isFinite(sleeve.sync)?Math.max(0,Math.min(100,sleeve.sync))/100:1;
  const expRate=4*avgExp*sync;
  const relativeStaminaRate=Number.isFinite(trainingExplicitRate)?trainingExplicitRate:trainingBonus/trainingSeconds/maxSt;
  let score=1.4+700000*relativeStaminaRate+0.05*expRate;
  if(trainingSignal)score+=3.5;
  if(stamina)score*=0.5+0.5*stamina.fraction;
  if(Number.isFinite(trainingMetric?.score))score+=trainingMetric.score;
  return score;
 };
 const hrcScore=lowStamina?10+Math.max(0,threshold-(stamina?.fraction??0))*10:opsPlanned?4:0;
 for(const index of eligible){
  const fallback=combatEligible?'combat-xp':'Infiltrate Synthoids';
  const candidates=[[fallback,fallback==='combat-xp'?combatScore:infiltrateScore]];
  if(fallback!=='Infiltrate Synthoids')candidates.push(['Infiltrate Synthoids',infiltrateScore]);
  if(combatEnabled&&fallback!=='combat-xp')candidates.push(['combat-xp',combatScore]);
  candidates.push(['Field Analysis',fieldScoreFor(index)]);
  if(trainingAvailable)candidates.push(['Training',trainingScoreFor(index)]);
  if(hrcCondition)candidates.push(['Hyperbolic Regeneration Chamber',hrcScore]);
  let best=candidates[0];
  for(const candidate of candidates.slice(1))if(candidate[1]>best[1])best=candidate;
  assignments[index]=best[0];
 }
 return assignments;
}

/** Explicit active jobs, rather than sleeve numbers, reserve reputation capacity. */
export function sleeveReputationReservations(adaptive={},support=[],explicit=[]) {
 return [...new Set([...support,...explicit,...Object.entries(adaptive).filter(([,action])=>action&&action!=='Infiltrate Synthoids').map(([i])=>Number(i))])].filter(i=>Number.isSafeInteger(i)&&i>=0);
}
export function sleeveReputationTask(rep,index) {
 return rep.type==='FACTION' ?
  ["work for faction '"+rep.name+"' ("+rep.workType+")",'ns.sleeve.setToFactionWork(ns.args[0],ns.args[1],ns.args[2])',[index,rep.name,rep.workType],'earning useful reputation with '+rep.name] :
  ["work for company '"+rep.name+"'",'ns.sleeve.setToCompanyWork(ns.args[0],ns.args[1])',[index,rep.name],'earning company reputation with '+rep.name];
}
