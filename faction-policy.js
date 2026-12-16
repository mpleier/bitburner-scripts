import {combatAugmentationValue} from './combat-growth-policy.js';
import {augmentationReputationForecast} from './augmentation-reputation-policy.js';
import {augmentationHackingRankValue} from './augmentation-hacking-policy.js';
/** Normalize flag values without changing faction names containing spaces.
 * Gang membership is a prerequisite in its own right: creating a gang requires already
 * belonging to a gang-capable faction, and installing augmentations clears membership.
 * So the host faction is forced as soon as it is offered, not only once karma approaches
 * the -54,000 creation gate. `karma` is retained for callers but no longer gates this. */
export function factionForcedJoins(value,node,gang,gangAvailable,_karma,preferences={}) {
 const names=value==null?[...(node===10?['The Covenant']:[]),...(!gang&&gangAvailable?planGangHost([],preferences).inviteOrder:[])]:[value].flat(Infinity);
 return [...new Set(names.filter(n=>typeof n==='string'&&n.trim()).map(n=>n.replaceAll('_',' ').trim()))];
}

/** Karma is the gate, qualification is the goal. Once the gate is met the host faction's
 * invitation requirements become the critical path, so callers must not keep grinding Karma
 * or drift into unrelated faction work. `karma` uses the native heart.break() convention. */
export function gangStartPhase({karma,gang=false,gangAvailable=false,host=null,node=0}={}) {
 if(gang)return {phase:'none',reason:'Already in a gang'};
 if(!gangAvailable)return {phase:'none',reason:'Gang mechanics are not unlocked'};
 if(node===2)return host?{phase:'create',reason:'BitNode 2 has gang mechanics unlocked and the host faction is joined'}
  :{phase:'qualify',reason:'BitNode 2 has gang mechanics unlocked; qualify for the host faction'};
 if(!Number.isFinite(karma)||karma>-54000)return {phase:'karma',reason:'Karma gate not met'};
 return host?{phase:'create',reason:'Karma gate met and the host faction is joined'}
  :{phase:'qualify',reason:'Karma gate met; qualify for the host faction before any other work'};
}
/** Fresh native checks; serialized workers have no imported dependencies. */
export function factionControlAllowed(api,parent,script,focus=false,now=Date.now()) {
 if(!api.isRunning(parent)||api.read('remote-control/paused/'+script+'.txt').trim()==='true')return false;
 if(focus){
  for(const file of ['tasks/activity-lock.json','tasks/automation-maintenance.json'])try{
   const r=JSON.parse(api.read(file)),owner=r.ownerPid;
   if(r.expiresAt>now&&owner!==parent&&api.isRunning(owner))return false;
  }catch{}
  if(['GRAFTING','CREATE_PROGRAM'].includes(api.currentWork()?.type))return false;
 }
 return true;
}
/** Preserve the committed order: stop at the first blocked spend and let the next plan reassess. */
export function factionPurchaseBatch(api,orders,allowed,reserve,donations=false,repMultiplier=1) {
 let successes=0;
 for(const o of orders){
  if(!allowed())break;
  const cash=api.player().money,keep=Number(reserve());
  // Missing files read as an empty string (zero); malformed budgets must never release cash.
  if(!Number.isFinite(cash)||cash<0||!Number.isFinite(keep)||keep<0)break;
  if(donations){
   const gap=Math.max(0,o.targetRep-api.rep(o.faction));
   if(gap===0){successes++;continue;}
   const multiplier=api.player().mults.faction_rep*repMultiplier;
   if(!Number.isFinite(multiplier)||multiplier<=0)break;
   const amount=Math.min(o.repDonation,Math.ceil(1e6*gap/multiplier));
   if(!Number.isFinite(amount)||amount<=0||amount>cash-keep)break;
   if(!api.donate(o.faction,amount))break;
   successes++;
  }else{
   const price=api.price(o.augmentation);
   if(!Number.isFinite(price)||price<0||price>cash-keep)break;
   if(!api.buy(o.faction,o.augmentation))break;
   successes++;
  }
 }
 return successes;
}


/** A zero rep-rate sample means the probe window missed a game tick (engine lag of a second or more is normal
 * under a big XP farm), not that the work type is unsupported. Keep the work that is already running rather
 * than letting a detector whose only success path is `rate > 0` declare the faction unusable. */
export function measuredWorkType(samples,current) {
 const best=(Array.isArray(samples)?samples:[]).filter(s=>s&&typeof s.work==='string'&&s.work&&Number.isFinite(s.rate)&&s.rate>0).sort((a,b)=>b.rate-a.rate)[0];
 if(best)return {work:best.work,measured:true};
 const running=current&&typeof current.factionWorkType==='string'&&current.factionWorkType?current.factionWorkType:null;
 return running?{work:running,measured:false}:null;
}
/** A "grind 5% more rep" goal recomputed from the live value can never close: rep rises, so the target rises
 * with it and the ETA never lands. Derive it once per augmentation generation (and per faction), then honour
 * that fixed target until the next reset. */
export function overgrindTarget(record,current,ratio=1.05,key=null) {
 const saved=record&&Number.isFinite(record.target)&&record.target>0&&record.key===key?record.target:null;
 if(saved)return saved;
 return Math.ceil(Math.max(1000,(Number.isFinite(current)?current:0)*ratio));
}
/** ns.singularity.joinFaction returns false both when we are already a member and when the join is genuinely
 * rejected. Distinguish the two so an existing membership is recorded instead of being logged as an error. */
/**
 * Large cash gates are checked before any stat grinding. The Covenant ($75b), Daedalus ($100b) and Illuminati
 * ($150b) also demand 850-2500 hacking or combat, and the money check used to come last: with $4.4b the script
 * studied Algorithms toward Daedalus' 2500 hack for 11+ hours before learning it could not join anyway. Earning
 * money is other scripts' job, so a faction whose cash gate is out of reach is deferred without grinding. Gates
 * below the threshold (city factions, Slum Snakes, The Syndicate) are left to arrive while the grind proceeds.
 * @returns {string|null} why the invite is deferred, or null when grinding may proceed
 */
export function unaffordableFactionInvite(requiredMoney, money, threshold = 1e9) {
 if (!(Number.isFinite(requiredMoney) && requiredMoney >= threshold)) return null;
 if (Number.isFinite(money) && money >= requiredMoney) return null;
 const short = value => '$' + (value >= 1e9 ? (value / 1e9).toFixed(value >= 1e10 ? 0 : 1) + 'b' : (Math.max(0, value) / 1e6).toFixed(1) + 'm');
 return `it requires ${short(requiredMoney)} and we have ${short(Number.isFinite(money) ? money : 0)}; ` +
  'not grinding hacking or combat stats for it until the money is there.';
}

export function factionJoinOutcome(response, isMember) {
  if (response) return "joined";
  return isMember === true ? "already-member" : "failed";
}

/** City membership is a strategic choice shared by all invitation handlers. */
export function planFactionCityGroup({joined=[],factions={}},preferred=[],skip=[]) {
 const groups=[['Aevum','Sector-12'],['Chongqing','New Tokyo','Ishima'],['Volhaven']];
 const existing=groups.find(group=>group.some(name=>joined.includes(name)));
 const chosen=preferred.find(name=>groups.some(group=>group.includes(name))&&!skip.includes(name));
 const weights={hacking_exp:4,hacking:3,hacking_speed:3,hacking_grow:1,hacking_money:1,hacking_chance:1,faction_rep:3,company_rep:1.5};
 const scores=groups.map(group=>{
  const augs=new Map();
  for(const name of group.filter(f=>!skip.includes(f)))for(const aug of factions[name]||[]){
   const special=aug.name==='Neuroreceptor Management Implant'?3:aug.name==='CashRoot Starter Kit' ? .5 : 0;
   const benefit=special+Object.entries(aug.stats||{}).reduce((sum,[key,mult])=>sum+(weights[key]||.1)*Math.log(Math.max(1,Number(mult)||1)),0);
   const value=benefit*(aug.covered ? .25 : 1)/(1+Math.log10(1+Math.max(0,Number(aug.rep)||0)));
   augs.set(aug.name,Math.max(augs.get(aug.name)||0,value));
  }
  return {group,score:[...augs.values()].reduce((sum,value)=>sum+value,0)};
 });
 const best=[...scores].sort((a,b)=>b.score-a.score)[0];
 const group=existing||groups.find(group=>group.includes(chosen))||(best?.score>0?best.group:null);
 return {group,preferred:chosen||null,scores,reason:existing?'Keep the compatible city group already joined':chosen?'Explicit city preference':group?'Remaining augmentation benefit, adjusted for reputation requirements and alternate suppliers':'No useful city augmentations remain'};
}

/** Self-contained native-worker guard; native joinFaction validates the invitation itself. */
export function factionJoinAllowed(api,name) {
 const groups=[['Aevum','Sector-12'],['Chongqing','New Tokyo','Ishima'],['Volhaven']];
 const target=groups.find(group=>group.includes(name));
 if(!target)return true;
 const joined=api.joined();
 const existing=groups.find(group=>group.some(f=>joined.includes(f)));
 let plan;try{plan=JSON.parse(api.read('tasks/faction-join-plan.json'));}catch{}
 const reset=api.reset(),fresh=plan?.nodeReset===reset.lastNodeReset&&plan?.augReset===reset.lastAugReset;
 if(fresh&&(plan.skip||[]).includes(name))return false;
 if(existing)return existing.includes(name);
 try{
  return plan.nodeReset===reset.lastNodeReset&&plan.augReset===reset.lastAugReset&&
   Array.isArray(plan.group)&&plan.group.length===target.length&&target.every(f=>plan.group.includes(f))&&!(plan.skip||[]).includes(name);
 }catch{return false;}
}

export function rankFactionInvites(invites,gangNeeded=false,preferences={}) {
 const gang=planGangHost([],preferences).inviteOrder;
 const priority=name=>name==='Daedalus'?0:gangNeeded&&gang.includes(name)?1:2;
 return [...new Set(invites)].sort((a,b)=>priority(a)-priority(b));
}

/** One host policy for invitation work and creation. Membership alone never selects a gang type. */
export function planGangHost(joined=[], preferences={}, skip=[], metadata={}) {
 const combat=['Speakers for the Dead','The Dark Army','The Syndicate','Tetrads','Slum Snakes'];
 const hacking=['The Black Hand','NiteSec'];
 const all=[...combat,...hacking];
 const rawHost=preferences['gang-faction'];
 const host=typeof rawHost==='string'?rawHost.replaceAll('_',' ').trim():rawHost||null;
 const type=host?(hacking.includes(host)?'hacking':'combat'):(preferences['gang-type']||'combat');
 const excluded=[...skip,...(Array.isArray(preferences['gang-skip'])?preferences['gang-skip']:[])];
 const error=preferences.error||(!['combat','hacking'].includes(type)?'gang-type must be combat or hacking.':null)||
  (host&&!all.includes(host)?'gang-faction must name a gang-capable faction.':null)||
  (!Array.isArray(preferences['gang-skip']||[])?'gang-skip must be an array.':null)||
  (host&&excluded.includes(host)?'The requested gang faction is excluded.':null);
 if(error)return {error,type,host:null,ready:[],inviteOrder:[]};
 const candidates=(host?[host]:type==='hacking'?hacking:combat).filter(f=>!excluded.includes(f));
 const ready=candidates.filter(f=>joined.includes(f)).sort((a,b)=>
  (Number(metadata[b]?.favor)||0)-(Number(metadata[a]?.favor)||0)||
  (Number(metadata[b]?.unique)||0)-(Number(metadata[a]?.unique)||0)||candidates.indexOf(a)-candidates.indexOf(b));
 const easy=type==='hacking'?['NiteSec','The Black Hand']:['Slum Snakes','Tetrads','The Syndicate','The Dark Army','Speakers for the Dead'];
 return {error:null,type,host:ready[0]||null,ready,inviteOrder:host?candidates:easy.filter(f=>candidates.includes(f))};
}
/** Creation must never wait on a pinned host that is not joined: a pinned `gang-faction` that has not
 * produced an invitation leaves `host` null forever even when another eligible host is already joined,
 * so creation falls back to a joined host of the same gang type and reports what it fell back from. */
export function gangCreationHost(joined=[], preferences={}, skip=[], metadata={}) {
 const plan=planGangHost(joined,preferences,skip,metadata);
 if(plan.error||plan.host||!preferences['gang-faction'])return plan;
 const relaxed=planGangHost(joined,{...preferences,'gang-faction':null},skip,metadata);
 if(!relaxed.host)return plan;
 return {...relaxed,fallbackFrom:String(preferences['gang-faction']).replaceAll('_',' ').trim()};
}


/**
 * Bounded wait before creating a gang with a fallback host. A gang's faction is fixed for the whole BitNode, and the
 * fallback is usually Slum Snakes (7 augmentations, weakest rival removed) because Speakers for the Dead also needs
 * 300 combat, 100 hacking and 30 kills (src/Faction/FactionInfo.tsx), which an augmentation reset can briefly undo.
 * BN6.1 created its gang with Slum Snakes. Combat stats rebuild in minutes, so wait up to `waitMs` (per BitNode) for the
 * preferred host's invitation, then fall back. @returns {{wait:boolean, record:object, remainingMs:number}}
 */
export function gangFallbackWait(record,{fallbackFrom=null,nodeReset=null,now=Date.now(),waitMs=60*60000}={}){
 if(!fallbackFrom||!Number.isFinite(nodeReset))return {wait:false,record,remainingMs:0};
 const valid=record?.nodeReset===nodeReset&&record?.host===fallbackFrom&&Number.isFinite(record.startedAt)&&record.startedAt<=now;
 const next=valid?record:{nodeReset,host:fallbackFrom,startedAt:now};
 const remainingMs=Math.max(0,next.startedAt+Math.max(0,waitMs)-now);
 return {wait:remainingMs>0,record:next,remainingMs};
}
/** Config is shared even before gangs.js starts; live flags override it while its owner is running. */
export function gangHostPreferences(ns) {
 let config={};
 try {
  const raw=ns.read('gangs.js.config.txt');
  if(raw){config=JSON.parse(raw);if(Array.isArray(config))config=Object.fromEntries(config);
   if(!config||typeof config!=='object')throw new Error('Expected gang configuration object.');}
 }catch{return {error:'Cannot read gangs.js.config.txt; gang host selection is deferred.'};}
 try {
  const active=JSON.parse(ns.read('tasks/gang-host-preferences.json')),reset=ns.getResetInfo();
  if(active.nodeReset===reset.lastNodeReset&&active.augReset===reset.lastAugReset&&ns.isRunning(active.ownerPid))
   config={...config,...active.preferences};
 }catch{}
 try{const p=JSON.parse(ns.read('tasks/faction-join-plan.json')),r=ns.getResetInfo();
  if(p.nodeReset===r.lastNodeReset&&p.augReset===r.lastAugReset&&Array.isArray(p.skip)&&Array.isArray(config['gang-skip']||[]))
   config={...config,'gang-skip':[...new Set([...(config['gang-skip']||[]),...p.skip])]};
 }catch{}
 return config;
}


/** Fill a bounded cheap-augmentation budget; ordinary purchase ordering still enforces price scaling. */
export function augmentationCountCandidates(augmentations,owned,required,money,budgetFraction=.1) {
 const names=new Set(owned.filter(n=>n!=='NeuroFlux Governor'));
 const missing=Math.max(0,required-names.size),chosen=[];
 let budget=Math.max(0,money)*Math.max(0,Math.min(.2,budgetFraction));
 const remaining=augmentations.filter(a=>a.name!=='NeuroFlux Governor'&&!names.has(a.name)&&a.available&&Number.isFinite(a.price)&&a.price>=0)
  .sort((a,b)=>a.price-b.price||a.rep-b.rep);
 for(let pass=0;pass<remaining.length&&chosen.length<missing;pass++){
  let changed=false;
  for(const a of remaining){
   if(names.has(a.name)||!a.prereqs.every(p=>names.has(p))||a.price>budget)continue;
   chosen.push(a.name);names.add(a.name);budget-=a.price;changed=true;
   if(chosen.length>=missing)break;
  }if(!changed)break;
 }
 return chosen;
}

export function selectGangAugmentationGoal(augmentations,{owned=[],money=0,rep=0,cashRate=0,repRate=0,multiplier=1.9}={}) {
 if(!Array.isArray(augmentations)||![money,rep,cashRate,repRate,multiplier].every(Number.isFinite)||money<0||rep<0||cashRate<0||repRate<0||multiplier<1)return null;
 const names=new Set(owned),catalog=Object.fromEntries(augmentations.map(a=>[a.name,{...a,price:a.cost}]));
 const eta=(gap,rate)=>gap<=0?0:rate>0?gap/rate:Infinity,scored=[];
 for(const a of augmentations){
  if(!a.desired||a.name==='NeuroFlux Governor'||names.has(a.name))continue;
  const chain=augmentationPrerequisiteChain(a.name,catalog,{owned,allowed:item=>Number.isFinite(item.rep)&&item.rep>=0});
  if(!chain)continue;
  const ordered=optimizeAugmentationOrder(chain,multiplier);
  const cost=ordered.reduce((sum,item,i)=>sum+item.price*multiplier**i,0),requiredRep=Math.max(...chain.map(item=>item.rep));
  if(!Number.isFinite(cost))continue;
  scored.push({name:a.name,cost,rep:requiredRep,chain:ordered.map(item=>item.name),eta:Math.max(eta(cost-money,cashRate),eta(requiredRep-rep,repRate))});
 }
 scored.sort((a,b)=>a.eta-b.eta||a.cost-b.cost||a.rep-b.rep||a.name.localeCompare(b.name));
 const target=scored[0];return target?{name:target.name,cost:target.cost,rep:target.rep,chain:target.chain,etaSeconds:Number.isFinite(target.eta)?target.eta:null}:null;
}

/** Suppress alternate work only when a fresh gang forecast is at least as fast.
 * Unknown alternative rates retain the option; already-unlocked suppliers always remain. */
export function gangProviderPreferred(requiredRep,{gangRep=0,gangRate=0,otherRep=0,otherRate=0}={}) {
 if(![requiredRep,gangRep,gangRate,otherRep,otherRate].every(Number.isFinite)||requiredRep<0||gangRep<0||otherRep<0||gangRate<0||otherRate<0)return false;
 if(otherRep>=requiredRep)return false;
 if(gangRep>=requiredRep)return true;
 if(gangRate<=0||otherRate<=0)return false;
 return (requiredRep-gangRep)/gangRate<=(requiredRep-otherRep)/otherRate;
}

/** Repeatedly remove missing prerequisite chains after any change to a purchase basket. */
export function pruneAugmentationPrerequisites(items,owned=[]) {
 const have=new Set(owned);let result=items.slice(),changed=true;
 while(changed){const names=new Set(result.map(a=>a.name)),next=result.filter(a=>(a.prereqs||[]).every(p=>have.has(p)||names.has(p)));changed=next.length!==result.length;result=next;}
 return result;
}

/** Augmentation prices rise by 1.9x per purchase, softened by Source-File 11 (levels 0-3). An out-of-range
 * level used to index past the table and turn the multiplier into NaN, which makes every basket planner throw. */
export function augmentationPriceMultiplier(sourceFile11Level, base = 1.9) {
  const level = Number.isFinite(sourceFile11Level) ? Math.max(0, Math.min(3, Math.floor(sourceFile11Level))) : 0;
  return base * [1, 0.96, 0.94, 0.93][level];
}

/** Exact minimum-price topological order up to 14 items; larger baskets get bounded valid insertions.
 * Preserve object identities and never return a more costly order than the old dependency-first baseline. */
export function optimizeAugmentationOrder(items,multiplier=1.9) {
 if(!Number.isFinite(multiplier)||multiplier<1)throw Error('Invalid augmentation price multiplier');
 const nodes=items.slice().sort((a,b)=>(a.name==='NeuroFlux Governor'&&b.name===a.name?a.price-b.price:0)||b.price-a.price||a.name.localeCompare(b.name));
 if(nodes.some(a=>typeof a.name!=='string'||!Number.isFinite(a.price)||a.price<0))throw Error('Invalid augmentation data');
 const n=nodes.length,byName=new Map();
 nodes.forEach((a,i)=>{if(!byName.has(a.name))byName.set(a.name,i);else if(a.name!=='NeuroFlux Governor')throw Error('Duplicate augmentation '+a.name);});
 const deps=nodes.map(a=>[...new Set((a.prereqs||[]).map(p=>byName.get(p)).filter(i=>i!==undefined))]);
 let lastNf=null;
 nodes.forEach((a,i)=>{if(a.name==='NeuroFlux Governor'){if(lastNf!==null)deps[i].push(lastNf);lastNf=i;}});
 const state=new Uint8Array(n),baseline=[];
 const visit=i=>{if(state[i]===1)throw Error('Cyclic augmentation prerequisites');if(state[i]===2)return;state[i]=1;for(const d of deps[i])visit(d);state[i]=2;baseline.push(i);};
 for(let i=0;i<n;i++)visit(i);
 const cost=order=>order.reduce((sum,i,k)=>sum+nodes[i].price*Math.pow(multiplier,k),0);
 if(n<=14){
  const size=1<<n,dp=new Float64Array(size).fill(Infinity),previous=new Int32Array(size).fill(-1),chosen=new Int16Array(size).fill(-1);
  const masks=deps.map(ds=>ds.reduce((m,i)=>m|(1<<i),0));dp[0]=0;
  for(let mask=0;mask<size;mask++)if(Number.isFinite(dp[mask])){
   let count=0;for(let bits=mask;bits;bits&=bits-1)count++;
   const factor=Math.pow(multiplier,count);
   for(let i=0;i<n;i++)if(!(mask&(1<<i))&&(masks[i]&mask)===masks[i]){
    const next=mask|(1<<i),value=dp[mask]+nodes[i].price*factor;
    if(value<dp[next]){dp[next]=value;previous[next]=mask;chosen[next]=i;}
   }
  }
  if(Number.isFinite(dp[size-1])){const order=[];for(let m=size-1;m;m=previous[m])order.push(chosen[m]);return order.reverse().map(i=>nodes[i]);}
 }
 const greedy=[],remaining=new Set(nodes.map((_,i)=>i)),done=new Set();
 while(remaining.size){const next=[...remaining].find(i=>deps[i].every(d=>done.has(d)));if(next===undefined)throw Error('Cyclic augmentation prerequisites');greedy.push(next);done.add(next);remaining.delete(next);}
 let best=cost(greedy)<cost(baseline)?greedy:baseline,bestCost=cost(best),evaluations=0;
 const valid=order=>{const positions=new Int32Array(n);order.forEach((v,i)=>positions[v]=i);return deps.every((ds,i)=>ds.every(d=>positions[d]<positions[i]));};
 for(let pass=0;pass<4&&evaluations<4000;pass++){
  let improved=false;
  for(let from=0;from<n&&evaluations<4000;from++)for(let to=0;to<n&&evaluations<4000;to++){
   if(from===to)continue;evaluations++;
   const trial=best.slice(),item=trial.splice(from,1)[0];trial.splice(to,0,item);
   if(!valid(trial))continue;const value=cost(trial);
   if(value<bestCost){best=trial;bestCost=value;improved=true;}
  }
  if(!improved)break;
 }
 return best.map(i=>nodes[i]);
}

/** Missing prerequisite closure, excluding owned and already-ready augmentations.
 * Unavailable, excluded, repeatable or cyclic chains cannot justify delaying an install. */
export function augmentationPrerequisiteChain(target,catalog,{owned=[],ready=[],allowed=()=>true}={}) {
 const have=new Set([...owned,...ready]),visiting=new Set(),done=new Set(),chain=[];
 const visit=name=>{
  if(have.has(name)||done.has(name))return true;
  const item=catalog[name];
  if(!item||name==='NeuroFlux Governor'||visiting.has(name)||!allowed(item)||
   !Number.isFinite(item.price)||item.price<0||!Array.isArray(item.prereqs))return false;
  visiting.add(name);
  for(const prerequisite of item.prereqs)if(!visit(prerequisite))return false;
  visiting.delete(name);done.add(name);chain.push(item);return true;
 };
 return typeof target==='string'&&visit(target)&&chain.length?chain:null;
}

/** Price a future basket at current native prices (already including queued inflation).
 * Retain the committed donation budget and never mutate the live purchase order. */
export function futureAugmentationBasketCost(items,candidate,{owned=[],multiplier=1.9,donations=0}={}) {
 if(!Array.isArray(items)||!candidate||!Array.isArray(owned)||!Number.isFinite(donations)||donations<0)return null;
 try {
  const basket=[...items,candidate],have=new Set(owned);
  if(have.has(candidate.name)||pruneAugmentationPrerequisites(basket,owned).length!==basket.length)return null;
  const ordered=optimizeAugmentationOrder(basket,multiplier);
  const price=list=>list.reduce((sum,a,i)=>sum+a.price*multiplier**i,0);
  // Large-basket search is bounded: keep the valid existing order if it is cheaper.
  const seen=new Set(owned);
  const appendValid=basket.every(a=>{
   if(!(a.prereqs||[]).every(name=>seen.has(name)))return false;
   seen.add(a.name);return true;
  });
  const cost=Math.min(price(ordered),appendValid?price(basket):Infinity)+donations;
  return Number.isFinite(cost)?cost:null;
 } catch { return null; }
}

/** Native installed levels plus explicit queued NF entries; SoA never changes this count. */
export function neuroFluxLevels(reset,queued=[]) {
 const owned=reset?.ownedAugs;
 if(!owned||typeof owned!=='object'||!Array.isArray(queued)||queued.some(n=>typeof n!=='string'))return null;
 const level=(typeof owned.get==='function'?owned.get('NeuroFlux Governor'):owned['NeuroFlux Governor'])??0;
 if(!Number.isSafeInteger(level)||level<0)return null;
 const pending=queued.filter(name=>name==='NeuroFlux Governor').length;
 if(!Number.isSafeInteger(level+pending))return null;
 return {installed:level,queued:pending,purchased:level+pending};
}

/** Per-level provider selection: use existing reputation, then minimum additional donation. */
export function chooseNeuroFluxFaction(factions,requiredRep,plannedDonations={}) {
 if(!Number.isFinite(requiredRep)||requiredRep<0)return null;
 const choices=[];
 for(const f of factions){
  if(typeof f.name!=='string'||!Number.isFinite(f.rep)||f.rep<0)continue;
  const free=f.rep>=requiredRep,total=free?0:f.donationCost;
  if(!Number.isFinite(total)||total<0)continue;
  const saved=Number.isFinite(plannedDonations[f.name])?Math.max(0,plannedDonations[f.name]):0;
  choices.push({faction:f.name,totalDonation:total,additionalDonation:Math.max(0,total-saved),free,rep:f.rep});
 }
 choices.sort((a,b)=>a.additionalDonation-b.additionalDonation||Number(b.free)-Number(a.free)||b.rep-a.rep||a.faction.localeCompare(b.faction));
 return choices[0]||null;
}

/** Extra donation needed beyond the existing basket's committed faction budgets.
 * Providers with existing reputation supply a zero requirement even when donations are disabled. */
export function augmentationDonationTopUp(providers,plannedDonations={}) {
 let best=Infinity;
 for(const provider of providers){
  const required=provider.requiredDonation,committed=plannedDonations[provider.faction]??0;
  if(typeof provider.faction!=='string'||!Number.isFinite(required)||required<0||
   !Number.isFinite(committed)||committed<0)continue;
  best=Math.min(best,Math.max(0,required-committed));
 }
 return Number.isFinite(best)?best:null;
}

/** Donations buy shared faction reputation: charge the maximum requirement, never the sum.
 * The caller snapshots selected providers so hypothetical cuts cannot change purchase routing. */
export function sharedAugmentationDonationCost(items,requirements) {
 const totals=new Map();
 for(const item of items){
  const requirement=requirements.get(item);
  if(!requirement||typeof requirement.faction!=='string'||!Number.isFinite(requirement.amount)||requirement.amount<0)
   throw Error('Invalid augmentation donation requirement');
  totals.set(requirement.faction,Math.max(totals.get(requirement.faction)||0,requirement.amount));
 }
 return [...totals.values()].reduce((sum,amount)=>sum+amount,0);
}

/** Select a safe marginal basket cut; prerequisite closures and priority milestones remain intact.
 * Savings use the valid retained order, before a subsequent optimizer can lower its cost further. */
export function selectAugmentationBasketDrop(items,{owned=[],priority=[],route='hacking',multiplier=1.9,countWeight=0,donationCost=()=>0,combatContext=null,reputationContext=null,reputationEstimator=null,hackingRequirement=null,hackingContext=null}={}) {
 if(!Number.isFinite(multiplier)||multiplier<1)return null;
 const repEnabled=!!reputationContext&&typeof reputationEstimator==='function'&&Number.isFinite(reputationContext.horizonMs)&&reputationContext.horizonMs>0&&Array.isArray(reputationContext.targets);
 const weights=route==='bladeburner'?{strength:1,defense:1,dexterity:1,agility:1,strength_exp:.4,defense_exp:.4,dexterity_exp:.4,agility_exp:.4,bladeburner_success_chance:4,bladeburner_max_stamina:2,bladeburner_stamina_gain:2,bladeburner_analysis:.5,faction_rep:.2}:
  {hacking:3,hacking_exp:2,hacking_speed:2,hacking_chance:1,hacking_money:1,hacking_grow:1,faction_rep:1,company_rep:.5,company_rep_exp:.1};
 const hackingContextValue=hackingRequirement||hackingContext;
 const value=a=>{const combat=route==='bladeburner'&&combatContext?combatAugmentationValue(a.stats,combatContext):null;
  const hacking=route==='bladeburner'||!hackingContextValue?0:augmentationHackingRankValue(a.stats,hackingContextValue);
  return (combat===null?genericValue(a):combat+(repEnabled?0:(weights.faction_rep||0)*(Number.isFinite(a.stats?.faction_rep)&&a.stats.faction_rep>1?Math.log(a.stats.faction_rep):0)))+hacking;};
 const genericValue=a=>Math.max(0,Object.entries(a.stats||{}).reduce((sum,[key,v])=>Number.isFinite(v)&&v>0?sum+(key==='faction_rep'&&repEnabled?0:weights[key]||0)*Math.log(v):sum,0))+
  (a.name!=='NeuroFlux Governor'?Math.max(0,Number(countWeight)||0):0);
 const cost=list=>list.reduce((sum,a,i)=>sum+a.price*Math.pow(multiplier,i),0)+donationCost(list),before=cost(items),protectedNames=new Set(priority);
 if(!Number.isFinite(before))return null;
 const repCache=new Map(),repValue=list=>{
  if(!repEnabled)return 0;
  const boost=list.reduce((m,a)=>m*(a.stats?.faction_rep??1),1),names=new Set(list.map(a=>a.name));
  const key=JSON.stringify([boost,reputationContext.targets?.filter(t=>names.has(t.name)).map(t=>t.name).sort()]);
  if(!repCache.has(key))repCache.set(key,augmentationReputationForecast(list,reputationContext,reputationEstimator,{marginal:true}).grossSavingsMs/reputationContext.horizonMs);
  return repCache.get(key);
 },reputationBefore=repValue(items);
 let best=null;
 for(const item of items){
  if(protectedNames.has(item.name))continue;
  const remaining=pruneAugmentationPrerequisites(items.filter(a=>a!==item),owned),names=new Set(remaining.map(a=>a.name));
  const removed=items.filter(a=>!names.has(a.name));
  if(removed.some(a=>protectedNames.has(a.name)))continue;
  const savings=before-cost(remaining);if(!(savings>=0&&Number.isFinite(savings)))continue;
  const lostBenefit=removed.reduce((sum,a)=>sum+value(a),0)+Math.max(0,reputationBefore-repValue(remaining)),ratio=savings>0?lostBenefit/savings:Infinity;
  if(!best||ratio<best.ratio||ratio===best.ratio&&savings>best.savings)best={name:item.name,remaining,removed:removed.map(a=>a.name),savings,lostBenefit,ratio};
 }
 return best;
}

/** Terminal tables are explicitly requested; automated faction planning stays in logs. */
export function factionTerminalOutput(options={}) {
 const yes=value=>value===true||value==='true';
 return !yes(options['log-only'])&&!options['join-only']&&(yes(options.v)||yes(options.verbose));
}

/** Automatic filters follow the current route; explicit filters retain wildcard support. */
export function augmentationStatFilters({route='hacking',node=1,explicit=[]}={}) {
 if(explicit.length)return [...explicit];
 if(node===8)return ['hacking_level','hacking_exp'];
 return route==='bladeburner'?
  ['strength','defense','dexterity','agility','bladeburner','hacking_level','charisma','faction_rep','hacknet_node_money']:
  ['hacking','faction_rep','company_rep','charisma','hacknet','crime_money','work_money'];
}

/** Use the same spendable cash for basket selection and native execution. */
export function augmentationPurchaseBudget(cash,stocks=0,reserve='') {
 const keep=Number(reserve);
 if(![cash,stocks,keep].every(Number.isFinite)||cash<0||stocks<0||keep<0)return 0;
 return Math.max(0,cash+stocks-keep);
}

/** Reprice the entire basket when a new repeatable level changes the best ordering.
 * Keep the valid committed order plus the next level if bounded search is worse. */
export function extendNeuroFluxOrder(items,next,multiplier=1.9) {
 if(next?.name!=='NeuroFlux Governor')throw Error('Expected next NeuroFlux level');
 const append=[...items,next],optimized=optimizeAugmentationOrder(append,multiplier);
 const cost=order=>order.reduce((sum,a,i)=>sum+a.price*multiplier**i,0);
 return cost(optimized)<=cost(append)?optimized:append;
}

/** Gym target while the next Black Op is blocked only by its success chance. A Black Op's chance has no population or
 *  chaos term and the team adds at most (n+1)^0.05 (src/Bladeburner/Actions/Action.ts, Operation.ts), so combat stats
 *  are the lever. The gym gives ~10x Bladeburner Training's per-stat exp; BN6.3 sat at 36% on Typhoon for 15 h with
 *  479 strength. Needs The Blade's Simulacrum so missions keep running. Trains the weakest stat to `margin` above the
 *  next weakest, so the four rise together without switching every tick. */
export function bladeburnerBlackOpTraining(dev,{reset,skills,simulacrum=false,now=Date.now(),maxAgeMs=5*60000,margin=5}={}){
 if(!simulacrum||!dev||dev.chanceBlocked!==true||!reset||dev.augReset!==reset.lastAugReset||dev.nodeReset!==reset.lastNodeReset)return null;
 if(!Number.isFinite(dev.at)||!(now-dev.at<=maxAgeMs))return null;
 const stats=['strength','defense','dexterity','agility'];
 if(!stats.every(s=>Number.isFinite(skills?.[s])))return null;
 stats.sort((a,b)=>skills[a]-skills[b]);
 return {stat:stats[0],target:skills[stats[1]]+margin,blackOp:typeof dev.target==='string'?dev.target:null};
}
/** Hold optional augmentation installs while a joined gang host waits for Karma. Karma survives an install, but faction
 *  membership, kills, stats and hash upgrades do not (src/PersonObjects/Player/PlayerObjectGeneralMethods.ts), so an
 *  install drops the host: BN14's Speakers for the Dead needs 300 in every combat stat again. A created gang persists
 *  through installs and its reputation opens the gang faction's augmentations, so the install waits for it, but only
 *  while measured Karma progress finishes within maxEtaMs. */
export function gangCreationResetHold({sf2=false,node=0,inGang=false,host=null,karma=0,karmaRate=null,maxEtaMs=12*3600000}={}){
 if(!sf2||node===2||inGang||typeof host!=='string'||!host)return {hold:false};
 const remaining=54000+Number(karma);
 if(!Number.isFinite(remaining))return {hold:false};
 if(remaining<=0)return {hold:true,etaMs:0,reason:`Gang host ${host} joined and Karma is ready; optional augmentation installs wait for gang creation.`};
 // Unmeasured is not "far": right after an autopilot restart a BN14 casino-windfall install counted down before the
 // first five minutes of samples existed. A measured rate of zero still releases the hold.
 if(karmaRate===null||karmaRate===undefined)return {hold:true,etaMs:null,reason:`Gang host ${host} joined; measuring Karma progress before allowing optional augmentation installs.`};
 const etaMs=Number(karmaRate)>0?remaining/Number(karmaRate)*1000:Infinity;
 if(!(etaMs<=maxEtaMs))return {hold:false,etaMs};
 return {hold:true,etaMs,reason:`Gang host ${host} joined; optional augmentation installs wait ~${(etaMs/3600000).toFixed(1)} h for the gang (an install drops the host faction).`};
}
/** Karma per second (positive while Karma falls) over a sliding window of samples. */
export function observeKarmaRate(samples,{karma,now=Date.now(),windowMs=15*60000,minSpanMs=5*60000}={}){
 const kept=(Array.isArray(samples)?samples:[]).filter(s=>Number.isFinite(s?.at)&&Number.isFinite(s?.karma)&&s.at<=now&&now-s.at<=windowMs);
 if(Number.isFinite(karma))kept.push({at:now,karma});
 const first=kept[0],last=kept[kept.length-1];
 const rate=first&&last&&last.at-first.at>=minSpanMs?(first.karma-last.karma)/((last.at-first.at)/1000):null;
 return {samples:kept.slice(-60),rate};
}
