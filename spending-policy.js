import {gangPowerBudgetPriority} from './gang-growth-speed-policy.js';
import {gangCorporationCapital} from './gang-safety-policy.js';
import {augmentationSavingsTarget} from './progression-improvements-policy.js';
import {corporationHashCapacityNeed} from './hacknet-policy.js';
/** Hacknet production (money and hashes) is multiplied by HacknetNodeMoney (calculateHashGainRate in
 * Hacknet/formulas/HacknetServers.ts), so 0 stops hashes even with SF9 servers. Resets clear hashes
 * (HashManager.prestige); Sell for Money itself is unscaled (applyEffectOfHashUpgrade), so an override
 * or held hashes keep hashes useful. */
export function hacknetBudgetUseful(bitNodeMults, signals={}) {
 const value=Number(bitNodeMults?.HacknetNodeMoney);
 if(!Number.isFinite(value)||value>0)return true;
 if(signals.hashesUseful===true)return true;
 return Number(signals.hashes)>0;
}
/** One-minute player-cash allowances. Corporation funds and stock capital remain separate. */
export function spendingPlan({money,reserve=0,homeRam=0,node=1,epoch=Date.now(),ownerPid,reset,signals={},stocks=0,bitNodeMults}) {
 const weights = node===10 ? {home:20,servers:5,hacknet:5,gang:5,sleeves:10,graft:15,soa:10,sleeveExpansion:28,corporation:2,shares:2} :
  {home:homeRam<128?50:35,servers:15,hacknet:20,gang:5,sleeves:5,graft:15,soa:13,sleeveExpansion:0,corporation:2,shares:3};
 // Share buybacks turn spare player cash back into corporation ownership. They had to share the small corporation
 // allowance with the corporation's own purchases, which used it up first, so nothing was ever bought back.
 weights.training=signals.route==='bladeburner'?2:0;
 const reasons=[];
 if(Number.isFinite(signals.gangEquipmentPayback)&&signals.gangEquipmentPayback>0&&signals.gangEquipmentPayback<=900){weights.gang*=signals.gangEquipmentPayback<=300?8:4;reasons.push(signals.gangEquipmentPayback<=300?'Prioritize gang equipment repaying within five minutes':'Profitable gang upgrades repay within fifteen minutes');}
 else if(Number.isFinite(signals.gangRecruitmentSecondsSaved)&&signals.gangRecruitmentSecondsSaved>=20){weights.gang*=3;reasons.push('Fund gang equipment that advances recruitment');}
 if(gangPowerBudgetPriority(signals.gangCapitalQuote,signals.gangCapitalHorizon)){weights.gang*=4;reasons.push('Fund gang equipment with verified power payback within fifteen minutes');}
 if(signals.gangStalled){weights.gang*=2;reasons.push('Gang equipment priority: territory is not advancing');}
 if(signals.sleeveShockHigh){weights.sleeves*=0.5;reasons.push('Hold sleeve augmentation spending while shock recovers');}
 if(signals.sleeveExpansionNeeded&&node===10){weights.sleeveExpansion*=1.5;reasons.push('Sleeve expansion priority');}
 const priorities={ram:{home:3,servers:.5,graft:.5},hacking:{home:2,servers:1.5,graft:1.5},reputation:{sleeves:2,soa:2,graft:1.25},combat:{sleeves:2,gang:1.25,graft:.75,home:.75},cash:{home:1.5,servers:2,hacknet:1.5,gang:1.5,graft:.5}};
 // Preserve cash for augmentation progress rather than increasing hash reinvestment during a cash shortage.
 if(signals.bottleneck==='cash'&&node!==9)priorities.cash.hacknet=.35;
 if(priorities[signals.bottleneck]){for(const [category,factor]of Object.entries(priorities[signals.bottleneck]))weights[category]*=factor;reasons.push('Progression bottleneck: '+signals.bottleneck);}
 for(const [category,active]of Object.entries(signals.activeCategories||{}))if(active===false&&category in weights)weights[category]=0;
 if(!hacknetBudgetUseful(bitNodeMults,signals)){weights.hacknet=0;reasons.push('Hacknet has no value: HacknetNodeMoney is 0 and hashes have no useful spend');}
 const homeTargets=[signals.essentialHomeRam?.target,signals.fullHomeRam?.target].filter(t=>Number.isFinite(t)&&t>0&&t<=2**30);
 if(homeTargets.length&&homeRam>=Math.max(...homeTargets)){weights.home=0;reasons.push('Home RAM targets met');}
 const gear=signals.gangEquipmentPriority;
 // Completion outranks discretionary goals while its finish line is unblocked.
 const collect=signals.completionPriority!==true&&gear&&Number.isFinite(gear.remainingCost)&&gear.remainingCost>0&&Number.isSafeInteger(gear.remainingCount)&&gear.remainingCount>0&&weights.gang>0;
 if(collect){weights.gang=Math.max(1000,weights.gang);reasons.push('User priority: collect all gang equipment');}
 const total=Object.values(weights).reduce((a,b)=>a+b,0),free=Math.max(0,money-reserve);
 const gangCapital=gangCorporationCapital(signals,free);
 if(collect){gangCapital.protectedGangCash=Math.max(gangCapital.protectedGangCash,Math.min(free,gear.remainingCost));gangCapital.reason='Protect cash for the all-equipment gang goal';}
 // Corporation creation is opportunistic: it competes at its normal low weight and is only
 // set aside once the full self-fund cost is already affordable, so other progression keeps moving.
 // Stocks count: stockmaster turns every spare dollar into positions and never sells to meet a reserve, so with only
 // cash counted the startup could never be reached (BN6: $31b cash, $311b in stocks). When cash is short, autopilot
 // liquidates; allowances below only ever divide cash.
 const liquid=free+Math.max(0,Number(stocks)||0);
 const startup=signals.corporationStartup&&signals.activeCategories?.corporation!==false&&liquid>=150e9?Math.min(150e9,liquid-gangCapital.protectedGangCash):0;
 // Other categories only ever get cash above the startup, and the corporation allowance is the whole startup: with
 // min(startup, free) a dip below $150b from a server purchase left the allowance at $129b and creation stalled.
 const startupCash=startup;
 if(gangCapital.protectedGangCash)reasons.push(gangCapital.reason);
 if(startup)reasons.push('Set aside the fully affordable corporation creation cost');
 else if(signals.corporationStartup&&signals.activeCategories?.corporation!==false&&money>=300000)reasons.push('Corporation startup is low priority until its full cost is affordable');
 const recoveryCash=weights.gang>0&&Number.isFinite(signals.gangRecoveryCash)?Math.min(Math.max(0,signals.gangRecoveryCash),Math.max(0,free-startupCash)):0;
 const allowances=Object.fromEntries(Object.entries(weights).map(([k,v])=>[k,Math.max(0,free-startupCash-recoveryCash)*v/total]));allowances.corporation+=startupCash;allowances.gang+=recoveryCash;
 if(startup>free)reasons.push('Raise the corporation creation cost from stock holdings');
 if(recoveryCash)reasons.push('Earmark funded gang ascension equipment recovery');
 if(gangCapital.protectedGangCash&&weights.gang>0){const shift=Math.min(Math.max(0,gangCapital.protectedGangCash-allowances.gang),Math.max(0,allowances.corporation));allowances.gang+=shift;allowances.corporation-=shift;}
 if(signals.bottleneck==='cash'&&node!==9){
  allowances.hacknet=Math.min(allowances.hacknet,free*.05);
  reasons.push('Limit Hacknet reinvestment to 5% of unreserved cash while augmentations need money');
 }

 // A home that may not grow (an achievement challenge denies home RAM) gets no allowance and no RAM shifts: the BN1
 // 128 GB challenge parked half of all cash there, where nothing could spend it.
 const homeBlocked=signals.activeCategories?.home===false;
 const essentialRam=!homeBlocked&&Number.isFinite(signals.essentialHomeRam?.target)&&signals.essentialHomeRam.target>homeRam&&signals.essentialHomeRam.target<=2**30;
 // Bootstrap: with no daemon running, the next home RAM doubling is the only purchase that can
 // start income, so it outranks every discretionary category until the daemon fits.
 const bootstrapTarget=!homeBlocked&&Number.isFinite(signals.bootstrapRam)&&signals.bootstrapRam>homeRam&&signals.bootstrapRam<=2**30?signals.bootstrapRam:0;
 if(bootstrapTarget){
   const desired=Math.max(allowances.home,Math.min(free-startupCash,free*.5));
   const others=Object.entries(allowances).filter(([k])=>k!=='home').reduce((sum,[k,v])=>sum+Math.max(0,v-(k==='corporation'?startupCash:0)),0);
   const slack=Math.max(0,free-Object.values(allowances).reduce((sum,v)=>sum+v,0));
   const shift=Math.min(Math.max(0,desired-allowances.home),slack+others);
   const fromOthers=Math.max(0,shift-slack);
   if(others>0)for(const k of Object.keys(allowances))if(k!=='home'){
    const protectedCash=k==='corporation'?startupCash:0;
    allowances[k]=protectedCash+(allowances[k]-protectedCash)*(1-fromOthers/others);
   }
   allowances.home+=shift;
   reasons.push('Bootstrap priority: home RAM to '+bootstrapTarget+' GB before discretionary spending');
 }
 if(signals.route==='bladeburner'||signals.augmentationCashTarget){
  const saving=signals.augmentationCashTarget;
  if(homeRam>=128&&!essentialRam)allowances.home=Math.min(allowances.home,free*.02);
  allowances.servers=Math.min(allowances.servers,free*.02);
  allowances.hacknet=Math.min(allowances.hacknet,free*(saving?.cost>0?(signals.route==='hacking'?.05:.02):(signals.route==='hacking'?.10:.05)));
  reasons.push(saving?'Save cash toward '+saving.name+' ('+saving.cost+')':'Limit infrastructure reinvestment while Bladeburner is the selected route');
 }
 if(essentialRam){
  // Fund one essential upgrade without increasing the total budget or taking corporation startup cash.
  const desired=Math.max(allowances.home,Math.min(free-startupCash,free*.5));
  const others=Object.entries(allowances).filter(([k])=>k!=='home').reduce((sum,[k,v])=>sum+Math.max(0,v-(k==='corporation'?startupCash:0)),0);
  const slack=Math.max(0,free-Object.values(allowances).reduce((sum,v)=>sum+v,0));
  const shift=Math.min(Math.max(0,desired-allowances.home),slack+others);
  const fromOthers=Math.max(0,shift-slack);
  if(others>0)for(const k of Object.keys(allowances))if(k!=='home'){
   const protectedCash=k==='corporation'?startupCash:0;
   allowances[k]=protectedCash+(allowances[k]-protectedCash)*(1-fromOthers/others);
  }
  allowances.home+=shift;
  reasons.push('Essential manager RAM and headroom target: '+signals.essentialHomeRam.target+' GB');
 }
 const capacity=signals.fullHomeRam;
 if(!essentialRam&&signals.activeCategories?.home!==false&&!signals.augmentationCashTarget&&money>=300000&&capacity?.complete===true&&
  Number.isFinite(capacity.target)&&capacity.target>homeRam&&capacity.target<=2**30){
  const desired=Math.max(allowances.home,Math.min(free-startupCash,free*.1));
  const others=Object.entries(allowances).filter(([k])=>k!=='home').reduce((sum,[k,v])=>sum+Math.max(0,v-(k==='corporation'?startupCash:0)),0);
  const shift=Math.min(Math.max(0,desired-allowances.home),others);
  if(others>0)for(const k of Object.keys(allowances))if(k!=='home'){
   const protectedCash=k==='corporation'?startupCash:0;allowances[k]=protectedCash+(allowances[k]-protectedCash)*(1-shift/others);
  }
  allowances.home+=shift;reasons.push('Enabled manager capacity target: '+capacity.target+' GB');
 }
 return {managed:true,gangCapital,corporationStartupReserve:startup,epoch,ownerPid,reset,homeRam,expiresAt:epoch+60000,reserve,reasons,signals,allowances};
}
/** Self-contained for generated purchase workers. Native ns.write updates text synchronously.
 * Claim immediately before a synchronous purchase. Failed attempts conservatively consume allowance. */
export function claimSpending(ns,category,cost,investment=null) {
 if(!Number.isFinite(cost)||cost<0)return false;
 try{const p=JSON.parse(ns.read('tasks/achievement-profile.json'));if(p.active&&p.nodeReset===ns.getResetInfo().lastNodeReset&&p.deniedActions?.includes('cashSpending'))return false;}catch{}
 if(ns.getPlayer().money<cost+Math.max(0,Number(ns.read('reserve.txt'))||0))return false;
 let plan;try{plan=JSON.parse(ns.read('tasks/spending-plan.json'));}catch{}
 let reset;try{reset=ns.getResetInfo();}catch{}
 // Sleeve memory is permanent BN10 progress. Never let a short-lived managed
 // savings/allowance window strand an otherwise affordable upgrade.
 if(category==='sleeveExpansion')return cost===0||ns.getPlayer().money>=cost+Math.max(0,Number(ns.read('reserve.txt'))||0);
 try{
  const p=JSON.parse(ns.read('tasks/sleeve-memory-priority.json')),now=Date.now();
  if(p?.version===1&&p.nodeReset===reset?.lastNodeReset&&p.augReset===reset?.lastAugReset&&
   Number.isFinite(p.at)&&p.at<=now&&now-p.at<=2*60*1000&&Number.isFinite(p.expiresAt)&&p.expiresAt>now&&cost>0)return false;
 }catch{}
 try{
  const m=JSON.parse(ns.read('tasks/hacknet-maxout.json')),now=Date.now();
  if(category==='hacknet'&&m?.version===1&&m.active===true&&m.nodeReset===reset?.lastNodeReset&&m.augReset===reset?.lastAugReset&&
   Number.isFinite(m.expiresAt)&&m.expiresAt>now)return cost===0||ns.getPlayer().money>=cost;
 }catch{}
 const fallback=()=>{
  if(cost===0)return true;
  let supervised=plan?.managed===true;try{supervised ||= [...ns.ps('home'),...(()=>{try{ns.disableLog?.('scan');return ns.scan('home').filter(h=>h.startsWith('cloud-run')).flatMap(h=>ns.ps(h));}catch{return [];}})()].some(p=>p.filename?.replace(/^\//,'')==='autopilot.js');}catch{}
  if(!supervised||ns.read('spending-standalone.txt').trim()==='true')return true;
  // Only minimal home RAM bootstrap may spend while a managed budget is unavailable.
  if(category!=='home'||!reset)return false;
  let ram;try{ram=ns.getServerMaxRam('home');}catch{return false;}if(!(ram<128))return false;
  const now=Date.now(),free=Math.max(0,ns.getPlayer().money-Math.max(0,Number(ns.read('reserve.txt'))||0));
  let old;try{old=JSON.parse(ns.read('tasks/spending-bootstrap-usage.json'));}catch{}
  const same=old?.augReset===reset.lastAugReset&&old.nodeReset===reset.lastNodeReset&&Number.isFinite(old.at)&&old.at<=now&&now-old.at<60000&&Number.isFinite(old.limit)&&old.limit>=0&&Number.isFinite(old.spent)&&old.spent>=0;
  const limit=same?Math.min(old.limit,free*.5+old.spent):free*.5,spent=same?old.spent:0;
  if(cost>limit-spent)return false;
  ns.write('tasks/spending-bootstrap-usage.json',JSON.stringify({nodeReset:reset.lastNodeReset,augReset:reset.lastAugReset,at:same?old.at:now,limit,spent:spent+cost}),'w');return true;
 };
 if(!plan||!Number.isFinite(plan.expiresAt)||!plan.allowances||plan.expiresAt<=Date.now()||![...ns.ps('home'),...(()=>{try{ns.disableLog?.('scan');return ns.scan('home').filter(h=>h.startsWith('cloud-run')).flatMap(h=>ns.ps(h));}catch{return [];}})()].some(p=>p.pid===plan.ownerPid))return fallback();
 if(!reset||plan.reset!==reset.lastAugReset)return fallback();
 // Keep this guard self-contained: claimSpending is serialized into native purchase workers.
 const goal=plan.signals?.augmentationCashTarget;
 let saving=typeof goal?.name==='string'&&goal.name&&Number.isFinite(goal.cost)&&goal.cost>0&&Number.isFinite(plan.epoch)&&plan.epoch<=Date.now()&&plan.expiresAt<=Date.now()+120000&&[...ns.ps('home'),...(()=>{try{ns.disableLog?.('scan');return ns.scan('home').filter(h=>h.startsWith('cloud-run')).flatMap(h=>ns.ps(h));}catch{return [];}})()].some(p=>p.pid===plan.ownerPid&&p.filename?.replace(/^\//,'')==='autopilot.js')?goal.cost:0;
 // This function is serialized into workers: revalidate wait reservations locally.
 if(goal?.source==='augmentation-wait'){
  try{
   const wait=JSON.parse(ns.read('tasks/augmentation-wait-plan.json')),now=Date.now(),target=wait.plan;
   if(wait.active!==true||wait.schemaVersion!==1||wait.ownerPid!==plan.ownerPid||
    wait.augReset!==reset.lastAugReset||wait.nodeReset!==reset.lastNodeReset||
    !Number.isFinite(wait.at)||wait.at>now||now-wait.at>120000||
    wait.startedAt!==goal.startedAt||wait.startedAt<reset.lastAugReset||wait.startedAt>now||
    !Number.isFinite(wait.expiresAt)||wait.expiresAt<=now||wait.expiresAt-wait.startedAt>15*60000||
    target?.worthWaiting!==true||target.name!==goal.name||target.cashTarget!==goal.cost||
    !Number.isFinite(target.at)||target.at>now||now-target.at>120000||
    target.deadline!==goal.deadline||target.deadline<=now||target.deadline>wait.expiresAt)saving=0;
  }catch{saving=0;}
 }
 // Keep the explicit reserve absolute. Only a fresh native production quote may borrow from an ordinary savings goal.
 let growthException=false;
 let priorUsage;try{priorUsage=JSON.parse(ns.read('tasks/spending-usage.json'));}catch{}
 const funding=plan.signals?.augmentationFunding;
 const investmentScript=category==='gang'&&investment?.kind==='gang-equipment'?'gangs.js':category==='hacknet'&&investment?.kind==='hacknet-production'?'hacknet-upgrade-manager.js':null;
 const lastGrowth=priorUsage?.growthException;
 const growthCooling=!!lastGrowth&&(!Number.isFinite(lastGrowth.at)||lastGrowth.at>Date.now()||Date.now()-lastGrowth.at<60000);
 const canCollect=!lastGrowth||Number.isFinite(lastGrowth.at)&&lastGrowth.at<=Date.now()&&Date.now()-lastGrowth.at>=30000;
 let resetting=false;try{const r=JSON.parse(ns.read('tasks/augmentation-reset-plan.json'));resetting=r.pending===true&&r.augReset===reset.lastAugReset&&r.expiresAt>Date.now()&&r.expiresAt<=Date.now()+180000&&[...ns.ps('home'),...(()=>{try{ns.disableLog?.('scan');return ns.scan('home').filter(h=>h.startsWith('cloud-run')).flatMap(h=>ns.ps(h));}catch{return [];}})()].some(p=>p.pid===r.ownerPid&&p.filename?.replace(/^\//,'')==='autopilot.js');}catch{}
 if(!resetting&&Number.isFinite(reset.lastNodeReset)&&Number.isFinite(reset.lastAugReset)&&investmentScript&&saving>0&&goal?.source!=='augmentation-wait'&&ns.getPlayer().money<saving&&
  investment.at<=Date.now()&&Date.now()-investment.at<5000&&investment.nodeReset===reset.lastNodeReset&&investment.augReset===reset.lastAugReset&&
  Number.isSafeInteger(investment.ownerPid)&&investment.ownerPid>0&&[...ns.ps('home'),...(()=>{try{ns.disableLog?.('scan');return ns.scan('home').filter(h=>h.startsWith('cloud-run')).flatMap(h=>ns.ps(h));}catch{return [];}})()].some(p=>p.pid===investment.ownerPid&&p.filename?.replace(/^\//,'')===investmentScript)&&
  investment.cost===cost&&Number.isFinite(investment.gainPerSecond)&&investment.gainPerSecond>0&&
  Number.isFinite(investment.delaySeconds??0)&&(investment.delaySeconds??0)>=0&&(investment.delaySeconds??0)<=900&&
  Number.isFinite(investment.cashBatchSize??0)&&(investment.cashBatchSize??0)>=0&&(investment.cashBatchSize??0)<=1e6&&
  funding?.nodeReset===reset.lastNodeReset&&funding.augReset===reset.lastAugReset&&Number.isFinite(funding.at)&&funding.at<=Date.now()&&Date.now()-funding.at<=120000&&
  Number.isFinite(funding.rate)&&funding.rate>0&&canCollect){
   const money=ns.getPlayer().money,gain=investment.gainPerSecond*.5,baseline=(saving-money)/funding.rate;
   const delay=investment.delaySeconds??0,batch=investment.cashBatchSize??0;
   const accelerated=(saving-money+cost+batch)/(funding.rate+gain)+delay,payback=cost/gain+delay;
   growthException=cost<=money*.01&&payback<=Math.min(900,baseline*.5)&&baseline-accelerated-30>=Math.max(30,baseline*.1);
 }
 // A cache upgrade required to reach a published corporation capacity need is the only way that research
 // purchase can ever fit the pool, so it may borrow from an ordinary savings goal like a production quote.
 // Ordinary cache purchases pass no capacity investment and stay behind the savings guard.
 let capacityException=false;
 if(category==='hacknet'&&saving>0&&!resetting&&goal?.source!=='augmentation-wait'&&investment?.kind==='hacknet-capacity'){
  const need=corporationHashCapacityNeed(f=>{try{return ns.read(f);}catch{return '';}},reset);
  capacityException=need>0&&investment.capacityNeed===need&&investment.cost===cost&&
   Number.isFinite(investment.capacity)&&investment.capacity<need;
 }
 const homeRamTarget=Math.max(128,Number(plan.signals?.essentialHomeRam?.target)||0,Number(plan.signals?.fullHomeRam?.target)||0,Number(plan.signals?.bootstrapRam)||0);
 const homeBlocked=plan.signals?.activeCategories?.home===false;
 // Bootstrap RAM is exempt from savings/reserve gates at any size, not only below 128 GB: while the
 // daemon has no room to run, no other purchase can generate the money those gates are saving for.
 const bootstrapEssential=!homeBlocked&&category==='home'&&Number.isFinite(plan.homeRam)&&
  (plan.homeRam<128||(Number.isFinite(plan.signals?.bootstrapRam)&&plan.signals.bootstrapRam>plan.homeRam));
 const capacityEssential=!homeBlocked&&category==='home'&&Number.isFinite(plan.homeRam)&&plan.homeRam<homeRamTarget;
 const sleeveExpansion=category==='sleeveExpansion';
 // Explicit collection priority may precede ordinary savings, never a reset or timed wait.
 if(category==='gang'&&!resetting&&goal?.source!=='augmentation-wait'&&investment?.kind==='gang-equipment-priority')try{
  const p=JSON.parse(ns.read('tasks/gang-equipment-priority.json')),now=Date.now();
  if(p.schemaVersion===1&&p.enabled===true&&p.nodeReset===reset.lastNodeReset&&p.augReset===reset.lastAugReset&&p.ownerPid===investment.ownerPid&&
   Number.isFinite(p.at)&&p.at<=now&&now-p.at<=30000&&Number.isSafeInteger(p.remainingCount)&&p.remainingCount>0&&Number.isFinite(p.remainingCost)&&p.remainingCost>0&&
   investment.nodeReset===reset.lastNodeReset&&investment.augReset===reset.lastAugReset&&Number.isFinite(investment.at)&&investment.at<=now&&now-investment.at<=5000&&investment.cost===cost&&
   [...ns.ps('home'),...(()=>{try{ns.disableLog?.('scan');return ns.scan('home').filter(h=>h.startsWith('cloud-run')).flatMap(h=>ns.ps(h));}catch{return [];}})()].some(s=>s.pid===p.ownerPid&&s.filename?.replace(/^\//,'')==='gangs.js')&&
   Array.isArray(p.orders)&&p.orders.some(o=>o.member===investment.member&&o.equipmentName===investment.equipment&&Number.isFinite(o.cost)&&cost<=o.cost))saving=0;
 }catch{}
 // Casino winnings are reserved for the first augmentation basket. Keep this
 // serialized guard self-contained because native purchase workers call it.
 let casinoWindfall=0;
 try{
  const w=JSON.parse(ns.read('tasks/casino-augmentation-windfall.json')),money=ns.getPlayer().money,now=Date.now();
  if(w?.version===1&&w.nodeReset===reset.lastNodeReset&&w.augReset===reset.lastAugReset&&Number.isFinite(w.at)&&w.at<=now&&now-w.at<=2*60*60*1000&&Number.isFinite(w.amount)&&w.amount>0)
   casinoWindfall=Math.min(w.amount,Math.max(0,money));
 }catch{}
 // Post-casino infrastructure (home RAM, TOR, programs, cloud capacity) must be able
 // to spend during the bounded checkpoint even though casino cash is reserved for
 // the first augmentation basket. Otherwise the reservation deadlocks those buys.
 let postCasinoInfrastructure=false;
 try{
  const p=JSON.parse(ns.read('tasks/post-casino-infrastructure.json')),now=Date.now();
  postCasinoInfrastructure=p?.version===1&&p.nodeReset===reset?.lastNodeReset&&p.augReset===reset?.lastAugReset&&
   Number.isFinite(p.at)&&p.at<=now&&now-p.at<=120000&&['pending','running','waiting-for-ram','retry'].includes(p.state);
 }catch{}
 // Casino cash may fund gang equipment, but not broad discretionary spending.
 if(!postCasinoInfrastructure&&category!=='augmentation'&&category!=='gang'&&!sleeveExpansion&&!bootstrapEssential&&casinoWindfall>0&&ns.getPlayer().money<cost+casinoWindfall)return false;
 if(category!=='augmentation'&&!sleeveExpansion&&!bootstrapEssential&&!growthException&&!capacityException&&ns.getPlayer().money<cost+Math.max(Number(ns.read('reserve.txt'))||0,saving))return false;

 let usage;try{usage=JSON.parse(ns.read('tasks/spending-usage.json'));}catch{}
 if(usage?.epoch!==plan.epoch||usage?.nodeReset!==reset.lastNodeReset||usage?.augReset!==reset.lastAugReset||
   !usage.spent||typeof usage.spent!=='object'||Array.isArray(usage.spent))
  usage={epoch:plan.epoch,nodeReset:reset.lastNodeReset,augReset:reset.lastAugReset,spent:{},...(lastGrowth?{growthException:lastGrowth}:{})};
 let limit=Number(plan.allowances[category])||0;
 // Bootstrap home RAM is mandatory to start the enabled manager set. Let it
 // use cash above the absolute reserve even when discretionary home allowance is zero.
 if(capacityEssential)limit=Math.max(limit,Math.max(0,ns.getPlayer().money-Math.max(0,Number(ns.read('reserve.txt'))||0)));
 // A cached emergency allowance ends as soon as native RAM reaches its target.
 if(category==='home'&&Number.isFinite(plan.signals?.essentialHomeRam?.target)&&
   ns.getServerMaxRam('home')>=plan.signals.essentialHomeRam.target&&
   (plan.signals.route==='bladeburner'||plan.signals.augmentationCashTarget))
  limit=Math.min(limit,Math.max(0,ns.getPlayer().money-Math.max(0,Number(ns.read('reserve.txt'))||0))*.02);
 if(category==='home'&&plan.signals?.fullHomeRam?.complete===true&&Number.isFinite(plan.signals.fullHomeRam.target)&&
   ns.getServerMaxRam('home')>=plan.signals.fullHomeRam.target&&plan.signals.route==='bladeburner')
  limit=Math.min(limit,Math.max(0,ns.getPlayer().money-Math.max(0,Number(ns.read('reserve.txt'))||0))*.02);
 // A ledger entry from before a reset (or an implausibly large one) must not block this node: the
 // recorded spend can never exceed the cash that is available right now.
 const freeCash=Math.max(0,ns.getPlayer().money-Math.max(0,Number(ns.read('reserve.txt'))||0));
 const spentRaw=Math.max(0,Number(usage.spent[category])||0);
 const spent=Math.min(spentRaw,freeCash);
 if(cost>limit-spent)return false;
 // This board is advisory: only this call's fresh native quote may consume the grant.
 if(growthException){
  const now=Date.now(),scope=JSON.stringify([reset.lastNodeReset,reset.lastAugReset,plan.ownerPid,goal.name,goal.cost]);
  const file='tasks/growth-investment-auction.json';let board;try{board=JSON.parse(ns.read(file));}catch{}
  const valid=board?.schemaVersion===1&&board.state!=='claimed'&&board.scope===scope&&Number.isFinite(board.startedAt)&&board.startedAt<=now&&
   board.collectUntil===board.startedAt+30000&&board.expiresAt===board.collectUntil+30000&&now<board.expiresAt&&Array.isArray(board.bids);
  if(!valid)board={schemaVersion:1,scope,startedAt:now,collectUntil:now+30000,expiresAt:now+60000,bids:[]};
  const identity=b=>JSON.stringify([b.category,b.ownerPid,b.kind,b.member??null,b.equipment??null,b.upgrade??null,b.index??null]);
  const bid={category,kind:investment.kind,ownerPid:investment.ownerPid,at:investment.at,cost,gainPerSecond:investment.gainPerSecond,
   delaySeconds:investment.delaySeconds??0,cashBatchSize:investment.cashBatchSize??0,member:investment.member,equipment:investment.equipment,upgrade:investment.upgrade,index:investment.index};
  const key=identity(bid),processes=[...ns.ps('home'),...(()=>{try{ns.disableLog?.('scan');return ns.scan('home').filter(h=>h.startsWith('cloud-run')).flatMap(h=>ns.ps(h));}catch{return [];}})()],money=ns.getPlayer().money,hold=Math.max(0,Number(ns.read('reserve.txt'))||0);
  const rows=board.bids.filter(b=>b&&identity(b)!==key).concat(bid).slice(-64),ranked=[];
  for(const b of rows){
   const script=b.category==='gang'&&b.kind==='gang-equipment'?'gangs.js':b.category==='hacknet'&&b.kind==='hacknet-production'?'hacknet-upgrade-manager.js':null;
   if(!script||!Number.isSafeInteger(b.ownerPid)||!processes.some(p=>p.pid===b.ownerPid&&p.filename?.replace(/^\//,'')===script)||ns.read('remote-control/paused/'+script+'.txt').trim()==='true'||
    !Number.isFinite(b.at)||b.at>now||now-b.at>=60000||![b.cost,b.gainPerSecond,b.delaySeconds,b.cashBatchSize].every(Number.isFinite)||
    b.cost<=0||b.cost>money*.01||b.cost>money-hold||b.gainPerSecond<=0||b.delaySeconds<0||b.delaySeconds>900||b.cashBatchSize<0||b.cashBatchSize>1e6)continue;
   const allowance=Number(plan.allowances[b.category])||0,used=Number(usage.spent[b.category])||0;
   if(b.cost>allowance-used)continue;
   const gain=b.gainPerSecond*.5,baseline=(saving-money)/funding.rate;
   const accelerated=(saving-money+b.cost+b.cashBatchSize)/(funding.rate+gain)+b.delaySeconds,saved=baseline-accelerated-30,payback=b.cost/gain+b.delaySeconds;
   if(payback>Math.min(900,baseline*.5)||saved<Math.max(30,baseline*.1))continue;
   ranked.push({...b,savedSeconds:saved});
  }
  ranked.sort((a,b)=>b.savedSeconds-a.savedSeconds||a.cost-b.cost||identity(a).localeCompare(identity(b)));
  // Keep the best sixteen, plus all later callers get a chance to replace an older quote.
  board.bids=ranked.slice(0,16);board.at=now;board.state=now<board.collectUntil?'collecting':'ready';
  board.winner=now<board.collectUntil?null:ranked[0]??null;
  ns.write(file,JSON.stringify(board),'w');
  if(now<board.collectUntil||growthCooling||priorUsage?.epoch===plan.epoch&&priorUsage.growthException||!board.winner||identity(board.winner)!==key)return false;
  investment={...investment,savedSeconds:board.winner.savedSeconds};
 }
 if(growthException)usage.growthException={at:Date.now(),cost,savedSeconds:investment.savedSeconds,category,kind:investment.kind,upgrade:investment.upgrade,index:investment.index,delaySeconds:investment.delaySeconds??0,cashBatchSize:investment.cashBatchSize??0,member:investment.member,equipment:investment.equipment,projectedGainPerSecond:investment.gainPerSecond*.5};
 usage.spent[category]=spent+cost;
 ns.write('tasks/spending-usage.json',JSON.stringify(usage),'w');
 if(growthException){try{const a=JSON.parse(ns.read('tasks/growth-investment-auction.json'));a.state='claimed';a.claimedAt=Date.now();ns.write('tasks/growth-investment-auction.json',JSON.stringify(a),'w');}catch{}}
 return true;
}

export function adaptiveBudgetSignals(ns,corporationStartup=false){
 const read=f=>{try{return JSON.parse(ns.read(f));}catch{return null;}},now=Date.now();
 const fresh=s=>{const at=s?.dataAt===undefined?s?.at:s.dataAt;return Number.isFinite(at)&&at>now-120000&&at<=now&&s.pid&&ns.isRunning(s.pid);};
 const growth=read('tasks/gang-growth.json');
 const gang=read('tasks/gang-status.json'),sleeves=read('tasks/sleeve-status.json'),saved=read('tasks/budget-progress.json'),nodeReset=ns.getResetInfo().lastNodeReset;
 const previous=saved?.nodeReset===nodeReset?saved:null;
 const info=fresh(gang)?gang.info:null,items=fresh(sleeves)&&Array.isArray(sleeves.sleeves)?sleeves.sleeves:[];
 const stable=previous?.nodeReset===ns.getResetInfo().lastNodeReset&&now-previous.at>=20*60000;
 const gangStalled=!!(info&&gang.memberCount===12&&info.territory<.999&&info.territory<=(previous?.territory??-1)+1e-6&&(stable||previous?.gangStalled));
 if(!previous||previous.nodeReset!==ns.getResetInfo().lastNodeReset||stable)ns.write('tasks/budget-progress.json',JSON.stringify({at:now,nodeReset:ns.getResetInfo().lastNodeReset,territory:info?.territory??0,gangStalled}),'w');
 const snapshot=read('/Temp/affordable-augs.txt')?.speedSnapshot,route=read('tasks/node-route-plan.json');
 const ram=read('tasks/essential-home-ram.json'),reset=ns.getResetInfo();
 const essentialHomeRam=ram&&Number.isFinite(ram.at)&&ram.at>=reset.lastAugReset&&ram.at<=now&&now-ram.at<=45000&&
  ram.augReset===reset.lastAugReset&&ram.nodeReset===nodeReset&&Number.isFinite(ram.target)&&ram.target>0&&ram.target<=2**30&&
  [...ns.ps('home'),...(()=>{try{ns.disableLog?.('scan');return ns.scan('home').filter(h=>h.startsWith('cloud-run')).flatMap(h=>ns.ps(h));}catch{return [];}})()].some(p=>p.pid===ram.ownerPid&&p.filename?.replace(/^\//,'')==='autopilot.js')?ram:null;
 const capacity=read('tasks/manager-capacity.json');
 const fullHomeRam=capacity?.complete===true&&capacity.needsUpgrade===true&&Number.isFinite(capacity.at)&&capacity.at>=reset.lastAugReset&&capacity.at<=now&&now-capacity.at<=45000&&
  capacity.augReset===reset.lastAugReset&&capacity.nodeReset===nodeReset&&Number.isFinite(capacity.target)&&capacity.target>0&&capacity.target<=2**30&&
  [...ns.ps('home'),...(()=>{try{ns.disableLog?.('scan');return ns.scan('home').filter(h=>h.startsWith('cloud-run')).flatMap(h=>ns.ps(h));}catch{return [];}})()].some(p=>p.pid===capacity.ownerPid&&p.filename?.replace(/^\//,'')==='autopilot.js')?capacity:null;
 const observation=read('tasks/speed-observation.json'),speed=read('tasks/progression-speed.json');
 const incomeFresh=!!observation&&observation.augReset===reset.lastAugReset&&Number.isFinite(observation.at)&&observation.at<=now&&now-observation.at<=120000&&
  Number.isFinite(observation.rateMeasuredAt)&&observation.rateMeasuredAt<=now&&now-observation.rateMeasuredAt<=120000&&
  observation.cashObservation?.mode==='sources-v1'&&Number.isFinite(observation.cashRate)&&observation.cashRate>0;
 const augmentationFunding=incomeFresh?{rate:observation.cashRate,at:observation.rateMeasuredAt,nodeReset,augReset:reset.lastAugReset}:null;
 const speedFresh=!!speed&&speed.augReset===reset.lastAugReset&&Number.isFinite(speed.at)&&speed.at<=now&&now-speed.at<=120000;
 const development=read('tasks/bladeburner-development.json');
 const combat=!!development&&development.nodeReset===nodeReset&&development.augReset===reset.lastAugReset&&development.chanceBlocked&&
  Number.isFinite(development.at)&&development.at<=now&&now-development.at<30000&&ns.isRunning(development.pid)?
  {metadata:development.metadata,player:ns.getPlayer(),effective:development.effective}:null;
 const economics=incomeFresh&&speedFresh?{cashRate:observation.cashRate,recoveryMs:speed.recoveryMs,rebuildMs:speed.resetEconomics?.rebuildMs,
  remainingMs:route&&route.augReset===reset.lastAugReset&&route.nodeReset===nodeReset&&route.at<=now&&now-route.at<45000&&ns.isRunning(route.ownerPid)?route?.routes?.[route.committed==='hacking'||route.committed==='bladeburner'?route.committed:route.selected]?.etaMs:null,combat}:null;
 const validRoute=!!route&&route.augReset===ns.getResetInfo().lastAugReset&&route?.nodeReset===nodeReset&&route?.at<=now&&now-route.at<45000&&ns.isRunning(route.ownerPid)?route.committed==='hacking'||route.committed==='bladeburner'?route.committed:route.selected:null;
 // A committed completion finish line only counts while it is fresh and not blocked.
 const completionPriority=!!route&&route.completionPriority===true&&route.nodeReset===nodeReset&&route.augReset===reset.lastAugReset&&Number.isFinite(route.at)&&route.at<=now&&now-route.at<=60000&&
  route.availability?.bladeburner!==false&&ns.isRunning(route.ownerPid);
 const collection=read('tasks/gang-equipment-priority.json');
 const gangEquipmentPriority=collection?.schemaVersion===1&&collection.enabled===true&&collection.nodeReset===nodeReset&&collection.augReset===reset.lastAugReset&&
  Number.isFinite(collection.at)&&collection.at<=now&&now-collection.at<=30000&&Number.isSafeInteger(collection.remainingCount)&&collection.remainingCount>0&&Number.isFinite(collection.remainingCost)&&collection.remainingCost>0&&
  [...ns.ps('home'),...(()=>{try{ns.disableLog?.('scan');return ns.scan('home').filter(h=>h.startsWith('cloud-run')).flatMap(h=>ns.ps(h));}catch{return [];}})()].some(p=>p.pid===collection.ownerPid&&p.filename?.replace(/^\//,'')==='gangs.js')?{remainingCount:collection.remainingCount,remainingCost:collection.remainingCost}:null;
 const capitalGrowth=fresh(growth)&&growth.schemaVersion===2&&growth.nodeReset===nodeReset&&growth.augReset===reset.lastAugReset&&growth.at>now-30000&&[...ns.ps('home'),...(()=>{try{ns.disableLog?.('scan');return ns.scan('home').filter(h=>h.startsWith('cloud-run')).flatMap(h=>ns.ps(h));}catch{return [];}})()].some(p=>p.pid===growth.pid&&p.filename?.replace(/^\//,'')==='gangs.js');
 const recoveryHold=read('tasks/gang-ascension-reserve.json');
 const gangRecoveryCash=recoveryHold?.nodeReset===nodeReset&&recoveryHold.augReset===reset.lastAugReset&&recoveryHold.at<=now&&now-recoveryHold.at<=30000&&recoveryHold.expiresAt>now&&[...ns.ps('home'),...(()=>{try{ns.disableLog?.('scan');return ns.scan('home').filter(h=>h.startsWith('cloud-run')).flatMap(h=>ns.ps(h));}catch{return [];}})()].some(p=>p.pid===recoveryHold.ownerPid&&p.filename?.replace(/^\//,'')==='gangs.js')?recoveryHold.cost:0;
 return {gangRecoveryCash,gangEquipmentPriority,gangCapitalQuote:capitalGrowth?growth.equipmentOpportunity:null,gangCapitalHorizon:capitalGrowth?growth.horizon?.seconds:null,route:validRoute,completionPriority,essentialHomeRam,fullHomeRam,bootstrapRam:bootstrapRamTarget(ns),augmentationCashTarget:augmentationCashReserve(ns,true)||augmentationSavingsTarget(snapshot,ns.getResetInfo(),snapshot?ns.getPlayer().money:0,validRoute,now,economics),augmentationFunding,gangEquipmentPayback:fresh(growth)&&growth.schemaVersion===2&&growth.nodeReset===nodeReset&&growth.augReset===ns.getResetInfo().lastAugReset&&growth.equipmentOpportunity?.reason==='production'?growth.equipmentOpportunity.cashPaybackSeconds:null,gangRecruitmentSecondsSaved:fresh(growth)&&growth.schemaVersion===2&&growth.nodeReset===nodeReset&&growth.augReset===ns.getResetInfo().lastAugReset&&growth.equipmentOpportunity?.reason==='recruitment'?growth.equipmentOpportunity.recruitSecondsSaved:null,gangStalled,sleeveShockHigh:items.length>0&&items.reduce((sum,s)=>sum+(Number(s.shock)||0),0)/items.length>25,sleeveExpansionNeeded:items.length>0&&(items.length<8||items.some(s=>s.memory<100)),corporationStartup};
}

/** Self-contained for stock workers. waitGoalOnly returns metadata for the budget planner.
 * Selected wait goals include the entire basket and only additional (not already budgeted) donations. */
/** While no daemon is running and home is small, the next RAM doubling is the single purchase that
 * can start income at all, so it is prioritized ahead of every discretionary category. */
export const BOOTSTRAP_RAM_CEILING = 512;
export function bootstrapRamTarget(ns) {
  try {
    if ([...ns.ps('home'),...(()=>{try{ns.disableLog?.('scan');return ns.scan('home').filter(h=>h.startsWith('cloud-run')).flatMap(h=>ns.ps(h));}catch{return [];}})()].some(p => p.filename?.replace(/^\//, '') === 'daemon.js')) return 0;
    const home = Number(ns.getServerMaxRam('home')) || 0;
    if (!(home > 0) || home >= BOOTSTRAP_RAM_CEILING) return 0;
    return Math.min(BOOTSTRAP_RAM_CEILING, Math.max(64, home * 2));
  } catch { return 0; }
}

/** Cash a RAM-starved node must keep liquid for its next home upgrade. While the daemon is down,
 * stockmaster would otherwise deploy every spare dollar and the upgrade could never be afforded. */
export function homeRamCashReserve(ns) {
  try {
    if ([...ns.ps('home'),...(()=>{try{ns.disableLog?.('scan');return ns.scan('home').filter(h=>h.startsWith('cloud-run')).flatMap(h=>ns.ps(h));}catch{return [];}})()].some(p => p.filename?.replace(/^\//, '') === 'daemon.js')) return 0;
    if (ns.getServerMaxRam('home') >= 2048) return 0;
    const cost = ns.singularity.getUpgradeHomeRamCost();
    return Number.isFinite(cost) && cost > 0 ? Math.ceil(cost * 1.05) : 0;
  } catch { return 0; }
}
export function augmentationCashReserve(ns,waitGoalOnly=false) {
 let waitGoal=null;
 try{
  const now=Date.now(),reset=ns.getResetInfo(),wait=JSON.parse(ns.read('tasks/augmentation-wait-plan.json')),target=wait?.plan;
  if(wait.schemaVersion===1&&wait.active===true&&
   Number.isFinite(reset.lastNodeReset)&&Number.isFinite(reset.lastAugReset)&&
   wait.nodeReset===reset.lastNodeReset&&wait.augReset===reset.lastAugReset&&
   [...ns.ps('home'),...(()=>{try{ns.disableLog?.('scan');return ns.scan('home').filter(h=>h.startsWith('cloud-run')).flatMap(h=>ns.ps(h));}catch{return [];}})()].some(p=>p.pid===wait.ownerPid&&p.filename?.replace(/^\//,'')==='autopilot.js')&&
   Number.isFinite(wait.at)&&wait.at<=now&&now-wait.at<=120000&&
   Number.isFinite(wait.startedAt)&&wait.startedAt>=reset.lastAugReset&&wait.startedAt<=now&&
   Number.isFinite(wait.expiresAt)&&wait.expiresAt>now&&wait.expiresAt-wait.startedAt<=15*60000&&
   target?.worthWaiting===true&&typeof target.name==='string'&&target.name&&
   Number.isFinite(target.at)&&target.at<=now&&now-target.at<=120000&&
   Number.isFinite(target.deadline)&&target.deadline>now&&target.deadline<=wait.expiresAt&&
   Number.isFinite(target.cashTarget)&&target.cashTarget>0)
    waitGoal={name:target.name,cost:target.cashTarget,source:'augmentation-wait',startedAt:wait.startedAt,deadline:target.deadline,nodeReset:wait.nodeReset};
 }catch{}
 if(waitGoalOnly)return waitGoal;
 if(waitGoal)return waitGoal.cost;
 try {
  const plan=JSON.parse(ns.read('tasks/spending-plan.json')),now=Date.now();
  if(plan.reset!==ns.getResetInfo().lastAugReset||!Number.isFinite(plan.epoch)||plan.epoch>now||!Number.isFinite(plan.expiresAt)||plan.expiresAt<=now||plan.expiresAt>now+120000)return 0;
  if(![...ns.ps('home'),...(()=>{try{ns.disableLog?.('scan');return ns.scan('home').filter(h=>h.startsWith('cloud-run')).flatMap(h=>ns.ps(h));}catch{return [];}})()].some(p=>p.pid===plan.ownerPid&&p.filename.replace(/^\//,'')==='autopilot.js'))return 0;
  const goal=plan.signals?.augmentationCashTarget;
  // A cached wait signal must never outlive its current receipt.
  const startup=plan.signals?.corporationGrowthPriority===true&&plan.signals?.corporationStartup===true&&plan.signals?.activeCategories?.corporation!==false&&Number.isFinite(plan.corporationStartupReserve)&&plan.corporationStartupReserve>0?Math.min(150e9,plan.corporationStartupReserve)*1.01:0; // 1% over the cost so trading commissions cannot leave creation just short
  if(goal?.source==='augmentation-wait')return startup;
  return Math.max(startup,typeof goal?.name==='string'&&goal.name&&Number.isFinite(goal.cost)&&goal.cost>0?goal.cost:0);
 }catch{return 0;}
}
