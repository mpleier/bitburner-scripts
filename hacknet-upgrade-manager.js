import {readRankHashUpgradeContext,rankHashUpgradeValue} from './bladeburner-rank-support-policy.js';
import { achievementActionAllowed } from './achievement-policy.js';
import { isScriptPaused } from './automation-control.js';
import { registerAutomation, automationHeartbeat, maintenanceRequested } from './runtime-policy.js';
import { quoteHacknetInvestment, hacknetProduction, hacknetServerMode, hacknetOptionsError, hacknetPayoffLimit, hacknetTierEligible, corporationHashCapacityNeed } from './hacknet-policy.js';
import { claimSpending } from './spending-policy.js';
import { getConfiguration, disableLogs, formatDuration, formatMoney, tryGetBitNodeMultipliers, } from './helpers.js'

const argsSchema = [
    ['adaptive-tiers', false], // Single-worker equivalent of the former four spending tiers.
    ['max-payoff-time', '4h'], // Controls how far to upgrade hacknets. Can be a number of seconds, or an expression of minutes/hours (e.g. '123m', '4h')
    ['time', null], // alias for max-payoff-time
    ['c', false], // Set to true to run continuously, otherwise, it runs once
    ['continuous', false],
    ['interval', 1000], // Rate at which the program purchases upgrades when running continuously
    ['max-spend', Number.MAX_VALUE], // The maximum amount of money to spend on upgrades
    ['toast', false], // Set to true to toast purchases
    ['disable-adaptive-spending', false], // Keep the requested payoff horizon even during an autopilot cash bottleneck.
    ['reserve', null], // Reserve this much cash (defaults to contents of reserve.txt if not specified)

];

export function autocomplete(data, _) {
    data.flags(argsSchema);
    return [];
}

/** @param {NS} ns **/
export async function main(ns) {
    if(isScriptPaused(ns,ns.getScriptName()))return;
    const options = getConfiguration(ns, argsSchema);
    if (!options) return; // Invalid options, or ran in --help mode.
    const continuous = options.c || options.continuous;
    const interval = options.interval;
    let maxSpend = options["max-spend"];
    let maxPayoffTime = options['time'] ?? options['max-payoff-time'];
    // A little string parsing to be more user friendly
    if (maxPayoffTime && String(maxPayoffTime).endsWith("m"))
        maxPayoffTime = Number.parseFloat(maxPayoffTime.replace("m", "")) * 60
    else if (maxPayoffTime && String(maxPayoffTime).endsWith("h"))
        maxPayoffTime = Number.parseFloat(maxPayoffTime.replace("h", "")) * 3600
    else
        maxPayoffTime = Number.parseFloat(maxPayoffTime);
    const invalid=hacknetOptionsError(options,maxPayoffTime);if(invalid)return ns.tprint('Hacknet: '+invalid);
    options.productionMultiplier=(await tryGetBitNodeMultipliers(ns)).HacknetNodeMoney;
    lastUpgradeLog="";lastUpgradeStatusAt=0;upgradeStatusHistory=new Map();
    registerAutomation(ns);
    disableLogs(ns, ['sleep', 'getServerUsedRam', 'getServerMoneyAvailable']);
    setStatus(ns, `Starting hacknet-upgrade-manager with purchase payoff time limit of ${formatDuration(maxPayoffTime * 1000)} and ` +
        (maxSpend == Number.MAX_VALUE ? 'no spending limit' : `a spend limit of ${formatMoney(maxSpend)}`) +
        `. Current fleet: ${ns.hacknet.numNodes()} nodes...`);
    do {
        if(isScriptPaused(ns,ns.getScriptName()))return;
        automationHeartbeat(ns);
        if(maintenanceRequested(ns)){if(!continuous)return;await ns.sleep(Math.max(100,interval));continue;}
        try {
            for(let purchase=0;purchase<(options['adaptive-tiers']?10:1);purchase++){
                const moneySpent = upgradeHacknet(ns, maxSpend, maxPayoffTime, options);
                if (moneySpent === false) {
                    setStatus(ns, `Spending limit reached. Breaking...`);
                    maxSpend=0;
                    break; // No upgrade can satisfy the requested finite spending/payoff limits.
                }
                maxSpend -= moneySpent;
                if(moneySpent<=0)break;
            }
            if(maxSpend<=0)break;
        }
        catch (err) {
            setStatus(ns, `WARNING: hacknet-upgrade-manager.js Caught (and suppressed) an unexpected error in the main loop:\n` +
                (typeof err === 'string' ? err : err.message || JSON.stringify(err)), false, 'warning');
        }
        if (continuous) await ns.sleep(interval);
    } while (continuous);
}

let lastUpgradeLog = "", lastUpgradeStatusAt=0, upgradeStatusHistory=new Map();
function setStatus(ns, logMessage) {
    if(typeof ns.write==='function'&&Date.now()-lastUpgradeStatusAt>=5000){lastUpgradeStatusAt=Date.now();ns.write('tasks/hacknet-upgrade-status.json',JSON.stringify({at:Date.now(),pid:ns.pid,state:logMessage.startsWith('Purchased')?'upgrading':'waiting',reason:logMessage}),'w');}
    // Alternating waiting reasons should not flood logs as the spending plan changes.
    const now=Date.now(),purchase=logMessage.startsWith('Purchased'),failure=/WARNING:|ERROR:|purchase failed/.test(logMessage);
    if(purchase||failure||now-(upgradeStatusHistory.get(logMessage)??-Infinity)>=300000){
        ns.print(logMessage);upgradeStatusHistory.delete(logMessage);upgradeStatusHistory.set(logMessage,now);
        if(upgradeStatusHistory.size>16)upgradeStatusHistory.delete(upgradeStatusHistory.keys().next().value);
    }
    lastUpgradeLog=logMessage;
}

// Will buy the most effective hacknet upgrade, so long as it will pay for itself in the next {payoffTimeSeconds} seconds.
/** @param {NS} ns **/
export function upgradeHacknet(ns,maxSpend,maxPayoffTimeSeconds=3600,options={}) {
 if(isScriptPaused(ns,ns.getScriptName())||maintenanceRequested(ns)||!achievementActionAllowed(ns,'hacknetExpense'))return 0;
 const reset=ns.getResetInfo();
 let maxOut=false;
 try{
  const m=JSON.parse(ns.read('tasks/hacknet-maxout.json'));
  maxOut=m?.version===1&&m.active===true&&m.nodeReset===reset.lastNodeReset&&m.augReset===reset.lastAugReset&&Number.isFinite(m.expiresAt)&&m.expiresAt>Date.now();
 }catch{}
 const count=ns.hacknet.numNodes(),servers=hacknetServerMode(reset,count?ns.hacknet.getNodeStats(0):null);
 const multiplier=ns.getPlayer().mults.hacknet_node_money*(options.productionMultiplier??1);
 let hashValue=1;
 if(servers){
  // Convert hashes/second to dollars/second using the live Sell-for-Money
  // price. The old hardcoded 250k/hash is only correct while the hash cost is 4.
  try{const hashCost=ns.hacknet.hashCost('Sell for Money');hashValue=Number.isFinite(hashCost)&&hashCost>0?1e6/hashCost:250000;}catch{hashValue=250000;}
 }
 const reserve=maxOut?0:Math.max(0,Number(options.reserve??ns.read('reserve.txt'))||0),funds=Math.min(maxSpend,ns.getPlayer().money-reserve);
 const candidates=[];
 const add=(candidate,gain)=>{if(Number.isFinite(candidate.cost)&&candidate.cost>0&&Number.isFinite(gain)&&gain>0){candidate.payoff=candidate.cost/(gain*hashValue);candidate.gain=gain;candidates.push(candidate);}};
 for(let i=0;i<count;i++){
  const stats=ns.hacknet.getNodeStats(i),current=hacknetProduction(stats,servers,multiplier);
  add({kind:'level',index:i,cost:ns.hacknet.getLevelUpgradeCost(i,1)},hacknetProduction({...stats,level:stats.level+1},servers,multiplier)-current);
  // Keep the RAM utilisation when pricing a RAM doubling. With ramUsed held fixed, a full server (whose production is
  // scaled by 1 - ramUsed/ram) looked like it would multiply its hash rate, but daemon refills the new RAM at once:
  // BN6 spent $29b in under two hours doubling hacknet-server-0 to 1 TB while 4 servers made ~0.46 hashes/s.
  add({kind:'ram',index:i,cost:ns.hacknet.getRamUpgradeCost(i,1)},hacknetProduction({...stats,ram:stats.ram*2,ramUsed:(stats.ramUsed||0)*2},servers,multiplier)-current);
  add({kind:'cores',index:i,cost:ns.hacknet.getCoreUpgradeCost(i,1)},hacknetProduction({...stats,cores:stats.cores+1},servers,multiplier)-current);
 }
 if(count<ns.hacknet.maxNumNodes())add({kind:'node',cost:ns.hacknet.getPurchaseNodeCost()},hacknetProduction({level:1,ram:1,cores:1,ramUsed:0},servers,multiplier));
 // Corporation research waits on one hash purchase larger than the whole pool (corporation-manager.js capacityNeed).
 // Production upgrades cannot help it, so cache upgrades go first, cheapest first, until the pool can hold it.
 const capacityNeed=servers?corporationHashCapacityNeed(f=>ns.read(f),reset):0;
 if(capacityNeed>0&&capacityNeed>ns.hacknet.hashCapacity())for(let i=0;i<count;i++){
  const cost=ns.hacknet.getCacheUpgradeCost(i,1);
  if(Number.isFinite(cost)&&cost>0)candidates.push({kind:'cache',index:i,cost,payoff:0,gain:0,capacity:true});
 }
 const capacityFirst=(a,b)=>Number(!!b.capacity)-Number(!!a.capacity)||(a.capacity&&b.capacity?a.cost-b.cost:0);
 let payoffLimit=maxPayoffTimeSeconds,isCashBottleneck=false;
 if(!options['disable-adaptive-spending']) {
  let plan;try{plan=JSON.parse(ns.read('tasks/spending-plan.json'));}catch{}
  const reset=ns.getResetInfo(), now=Date.now(), ownerAlive=!!plan?.ownerPid&&[...ns.ps('home'),...(()=>{try{ns.disableLog?.('scan');return ns.scan('home').filter(h=>h.startsWith('cloud-run')).flatMap(h=>ns.ps(h));}catch{return [];}})()].some(p=>p.pid===plan.ownerPid);
  payoffLimit=hacknetPayoffLimit(maxPayoffTimeSeconds,plan,reset,now,ownerAlive);
  isCashBottleneck=payoffLimit<maxPayoffTimeSeconds||(reset.currentNode!==9&&ownerAlive&&plan?.reset===reset.lastAugReset&&plan?.expiresAt>now&&plan?.epoch<=now&&plan?.signals?.bottleneck==='cash');
 }
 if(maxOut){payoffLimit=Infinity;isCashBottleneck=false;}
 const useful=candidates.filter(c=>(maxOut||c.payoff<=payoffLimit)&&(maxOut||!options['adaptive-tiers']||hacknetTierEligible(c,ns.getPlayer().money)))
  .sort((a,b)=>capacityFirst(a,b)||(maxOut?(Number(b.kind==='node')-Number(a.kind==='node')):0)||a.payoff-b.payoff);
 const affordable=useful.filter(c=>c.cost<=funds);
 // Preserve financial eligibility and wallet limits; rank value only orders eligible upgrades.
 const rankContext=!maxOut&&servers&&!isCashBottleneck?readRankHashUpgradeContext(ns):null;
 if(rankContext){
  for(const c of affordable)c.rankValue=rankHashUpgradeValue(c,rankContext);
  affordable.sort((a,b)=>capacityFirst(a,b)||(b.rankValue?.secondsSavedPerDollar??0)-(a.rankValue?.secondsSavedPerDollar??0)||a.payoff-b.payoff);
 }
 let best=affordable[0];
 if(!best){setStatus(ns,useful.length?'Hacknet waiting for funds or spending limit.':`No production upgrades meet the ${formatDuration(payoffLimit*1000)} payoff limit${isCashBottleneck?' (cash bottleneck)':''}.`);return options['adaptive-tiers']&&options.productionMultiplier!==0?0:useful.some(c=>c.cost<=maxSpend)?0:false;}
 // Check a bounded set: a reserved wallet can reject the best ratio while a smaller upgrade fits.
 best=null;
 for(const candidate of affordable.slice(0,8)){
  const price=candidate.kind==='cache'?ns.hacknet.getCacheUpgradeCost(candidate.index,1):candidate.kind==='node'?ns.hacknet.getPurchaseNodeCost():candidate.kind==='level'?ns.hacknet.getLevelUpgradeCost(candidate.index,1):candidate.kind==='ram'?ns.hacknet.getRamUpgradeCost(candidate.index,1):ns.hacknet.getCoreUpgradeCost(candidate.index,1);
  if(price!==candidate.cost)continue;
  let investment=null;
  if(candidate.capacity&&achievementActionAllowed(ns,'hacknetMoney'))investment={kind:'hacknet-capacity',at:Date.now(),ownerPid:ns.pid,nodeReset:reset.lastNodeReset,augReset:reset.lastAugReset,cost:candidate.cost,capacityNeed,capacity:ns.hacknet.hashCapacity()};
  else if(!candidate.capacity&&achievementActionAllowed(ns,'hacknetMoney')&&(!servers||achievementActionAllowed(ns,'hashSpending')))investment=quoteHacknetInvestment(ns,candidate);
  if(claimSpending(ns,'hacknet',candidate.cost,investment)){best=candidate;break;}
 }
 if(!best)return 0;
 const success=best.kind==='cache'?ns.hacknet.upgradeCache(best.index,1):best.kind==='node'?ns.hacknet.purchaseNode()>=0:best.kind==='level'?ns.hacknet.upgradeLevel(best.index,1):best.kind==='ram'?ns.hacknet.upgradeRam(best.index,1):ns.hacknet.upgradeCore(best.index,1);
 const message=success?`Purchased Hacknet ${best.kind} for ${formatMoney(best.cost)}; payoff ${formatDuration(best.payoff*1000)}${best.rankValue?`; next rank exchange ~${best.rankValue.secondsSaved.toFixed(2)}s sooner (production estimate)`:""}`:'Hacknet purchase failed; will recheck costs and funds.';
 setStatus(ns,message);if(success&&options.toast)ns.toast(message,'success');
 return success?best.cost:0;
}
