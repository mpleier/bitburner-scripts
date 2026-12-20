/** Growth priority ends after private funding, profitable mature products and safe operating capital. */
export function corporationGrowthPhase(info,{enabled=true,reserve=0,pricingReady=false}={}) {
 const known=[info?.funds,info?.revenue,info?.expenses,reserve].every(Number.isFinite)&&reserve>=0;
 const mature=known&&info.public===true&&pricingReady===true&&info.revenue>info.expenses&&info.funds>=Math.max(1e9,reserve*5);
 return {active:enabled===true&&!mature,reason:!enabled?'Development priority disabled':mature?'Mature profitable corporation: release player income':'Prioritize private funding, products and pricing'};
}

/** Protect a near-term high-ranked purchase, not an indefinitely unaffordable wish list. */
export function corporationFundingGoal(plans,info,reserve,bank,{enabled=true,maxWaitSeconds=120,bestPlanHoldSeconds=1800}={}) {
 if(!enabled||![info?.funds,info?.revenue,info?.expenses,reserve,bank,maxWaitSeconds].every(Number.isFinite)||reserve<0||bank<0||maxWaitSeconds<=0)return null;
 const free=Math.max(0,info.funds-reserve),rate=Math.max(0,info.revenue-info.expenses)*.75,available=Math.min(bank,free);
 const ranked=plans.filter(p=>typeof p?.label==='string'&&Number.isFinite(p.cost)&&p.cost>0&&Number.isFinite(p.score)&&p.score>0)
  .sort((a,b)=>(Number(b.priority)||0)-(Number(a.priority)||0)||b.score-a.score||a.cost-b.cost);
 const goal=p=>{
  const shortfall=Math.max(0,p.cost-available),cashGap=Math.max(0,p.cost-free),waitSeconds=rate>0?shortfall/rate:null;
  return {p,cashGap,waitSeconds};
 };
 // A top-ranked wish-list item must not hide a reachable lower-ranked plan.
 let fallback=null;
 for(const p of ranked){
  if(p.cost<=available)break;
  const {cashGap,waitSeconds}=goal(p),protect=waitSeconds!==null&&waitSeconds<=maxWaitSeconds;
  if(protect)return {label:p.label,cost:p.cost,cashGap,waitSeconds,protect,amount:Math.min(bank,free,p.cost)};
  if(cashGap>0&&cashGap<=16e9){fallback={label:p.label,cost:p.cost,cashGap,waitSeconds,protect,amount:0};break;}
 }
 // Among ordinary plans (scores in the same per-dollar units), buying an affordable B before a better A pays only when
 // score_B*(cost_A - cash + cost_B) > score_A*cost_A, which cannot hold for score_B <= score_A once cost_B <= cash.
 // So save for the best ordinary plan within reach. Greedy buying starved BN9 Smart Storage (1.5e-3 per $, $2.25b)
 // behind ever-pricier $1.12b implants (4e-4). Special priorities keep precedence: an affordable one is never held back.
 if(!ranked.some(p=>(Number(p.priority)||0)>0&&p.cost<=available))
  for(const p of ranked.filter(q=>!((Number(q.priority)||0)>0))){
   if(p.cost<=available)break;
   const {cashGap,waitSeconds}=goal(p);
   if(waitSeconds!==null&&waitSeconds<=bestPlanHoldSeconds)
    return {label:p.label,cost:p.cost,cashGap,waitSeconds,protect:true,amount:Math.min(bank,free,p.cost),bestPlan:true};
  }
 return fallback;
}

/**
 * Decide whether a funding milestone's hash budget may start over. Each ledger entry remembers the corporation's
 * real cash gap when its budget was granted (fundingGap). The budget restarts only when that budget is (nearly)
 * spent AND the gap has since grown by at least max($1b, 25%), i.e. money was spent or lost elsewhere. Our own
 * "Sell for Corporation Funds" purchases only ever shrink the gap, so they can never re-arm the cap; the previous
 * rule ("the gap changed") fired after every sale and the cap never bound.
 * An entry from before baselines were recorded gets one: reset if already exhausted (so it cannot block the
 * milestone forever), otherwise kept as is with today's gap as its baseline.
 * @returns {object|null} the replacement ledger entry, or null to leave the entry unchanged
 */
export function corporationHashBudgetReset(used,currentGap,cap,now=Date.now()){
 if(!used||!Number.isFinite(currentGap)||currentGap<0||!Number.isFinite(cap)||cap<=0)return null;
 const exhausted=(Number(used.spent)||0)>=cap*.9,baseline=Number(used.fundingGap);
 const fresh={purchases:0,spent:0,at:now,fundingGap:currentGap};
 if(used.fundingGap===undefined||used.fundingGap===null||!Number.isFinite(baseline))return exhausted?fresh:{...used,fundingGap:currentGap};
 return exhausted&&currentGap-baseline>=Math.max(1e9,baseline*.25)?fresh:null;
}

/** Drop invalid, pre-reset and superseded milestone ledger entries without resetting the active milestone cap. */
export function pruneCorporationHashBudgetEntries(entries,{limit=128,currentKeys=[],nodeReset=null,now=Date.now()}={}){
 if(!entries||typeof entries!=='object'||Array.isArray(entries))return {entries:{},changed:false,removed:[]};
 const active=new Set((Array.isArray(currentKeys)?currentKeys:[]).filter(key=>typeof key==='string'&&key));
 const parse=key=>{try{const p=JSON.parse(key);return Array.isArray(p)&&typeof p[0]==='string'&&typeof p[1]==='string'?{action:p[0],label:p[1],target:Number.isFinite(p[2])?p[2]:null}:null;}catch{return null;}};
 const tiers=new Map();
 for(const key of active){
  const info=parse(key);if(!info||info.target===null)continue;
  const id=info.action+'\0'+info.label;
  tiers.set(id,Math.max(tiers.get(id)??-Infinity,info.target));
 }
 const out={},removed=[];
 for(const [key,used] of Object.entries(entries)){
  if(!used||typeof used!=='object'||Array.isArray(used)||!Number.isSafeInteger(used.purchases)||used.purchases<0||!Number.isFinite(used.spent)||used.spent<0){removed.push(key);continue;}
  if(active.has(key)){out[key]=used;continue;}
  if(Number.isFinite(nodeReset)&&Number.isFinite(used.at)&&used.at<nodeReset){removed.push(key);continue;}
  const info=parse(key);if(!info){removed.push(key);continue;}
  if(active.size){removed.push(key);continue;}
  const tier=tiers.get(info.action+'\0'+info.label);
  if(tier!==undefined&&info.target!==null&&info.target<tier){removed.push(key);continue;}
  out[key]=used;
 }
 const max=Number.isSafeInteger(limit)&&limit>0?limit:128,keys=Object.keys(out);
 if(keys.length>max){
  const drop=keys.filter(key=>!active.has(key)).sort((a,b)=>(Number(out[a]?.at)||0)-(Number(out[b]?.at)||0)||a.localeCompare(b)).slice(0,keys.length-max);
  for(const key of drop){delete out[key];removed.push(key);}
 }
 return {entries:out,changed:removed.length>0||keys.length!==Object.keys(entries).length,removed};
}

/** Quote the entire bounded reward sequence, including native escalating prices. */
export function corporationHashMilestone(funding,research,{funds,reserve,fundCost,researchCost,quote=null,maxHashes=5000,maxPurchases=16,remainingBudget=null}={}) {
 if(![funds,reserve].every(Number.isFinite)||reserve<0||funds<reserve)return null;
 if(!Number.isFinite(maxHashes)||maxHashes<=0||!Number.isSafeInteger(maxPurchases)||maxPurchases<1||maxPurchases>32)return null;
 const make=(action,label,gap,reward,extra={})=>{
  const purchases=Math.ceil(gap/reward);if(!(Number.isFinite(gap)&&gap>0&&purchases>=1&&purchases<=maxPurchases))return null;
  const key=JSON.stringify([action,label,action==='Sell for Corporation Funds'&&Number.isFinite(extra.target)?extra.target:null]);
  const remaining=remainingBudget?remainingBudget(key):{purchases:16,hashes:5000};
  if(!remaining||purchases>remaining.purchases)return null;
  let totalHashes;try{totalHashes=quote?quote(action,purchases):purchases===1?(action==='Sell for Corporation Funds'?fundCost:researchCost):Infinity;}catch{return null;}
  if(!Number.isFinite(totalHashes)||totalHashes<=0||totalHashes>Math.min(maxHashes,remaining.hashes))return null;
  return {action,label,gap,reward,purchases,totalHashes,key,...extra};
 };
 for(const r of research||[]){
  if(typeof r?.division!=='string'||typeof r.name!=='string'||![r.cost,r.points].every(Number.isFinite)||r.points<0)continue;
  const plan=make('Exchange for Corporation Research',r.division+': '+r.name,r.cost-r.points,1000,{division:r.division,research:r.name,target:r.cost});if(plan)return plan;
 }
 if(funding&&typeof funding.label==='string')return make('Sell for Corporation Funds',funding.label,funding.cashGap,1e9,{target:funding.cost,...(funding.staged===true?{staged:true}:{})});
 return null;
}

/** Display funding gaps without reserving cash for indefinitely unaffordable purchases. */
export function corporationFundingDiagnostics(plans,info,reserve,bank){
 if(![info?.funds,info?.revenue,info?.expenses,reserve,bank].every(Number.isFinite))return [];
 const free=Math.max(0,info.funds-Math.max(0,reserve)),available=Math.min(free,Math.max(0,bank)),rate=Math.max(0,info.revenue-info.expenses)*.75;
 const seen=new Set();
 return plans.filter(p=>typeof p?.label==='string'&&Number.isFinite(p.cost)&&p.cost>available&&!seen.has(p.label)&&seen.add(p.label)).slice(0,8).map(p=>({label:p.label,cost:p.cost,available,shortfall:p.cost-available,cashGap:Math.max(0,p.cost-free),budgetGap:Math.max(0,p.cost-available),cashAffordable:p.cost<=free,estimatedSeconds:rate>0?(p.cost-available)/rate:null,basis:'Current net profit at 75% retention; other spending and future growth excluded'}));
}
