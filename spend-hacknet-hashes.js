import {rankHashMaintenanceRequired} from './bladeburner-rank-support-policy.js';
import {hashSpendingDecision,spendHashesWithPolicy,fundHashCashGoal,hashReserveFor,spendHashOverflowWithoutCash} from './hash-spending-policy.js';
import {readNodeRoutePlan} from './node-route-policy.js';
import { claimSpending } from './spending-policy.js';
import { hashOptionsError, hashOverflowBuffer, hashCapacityChoice } from './hacknet-policy.js';
import {registerAutomation,automationHeartbeat,maintenanceRequested} from './runtime-policy.js';
import {isScriptPaused} from './automation-control.js';
import {achievementActionAllowed} from './achievement-policy.js';
import { log as log_helper, getConfiguration, disableLogs, formatMoney, formatDuration, formatNumberShort, getErrorInfo } from './helpers.js'

const sellForMoney = 'Sell for Money';

const argsSchema = [
    ['automatic', true], // Apply progression payback checks to this worker's discretionary purchases.
    ['manual', false], // Bypass investment-value estimates for explicitly chosen goals.
    ['ignore-route-priority', false], // Explicitly override the automatic route reserve.
    ['l', false], // Spend hashes as soon as we can afford any --spend-on purchase item. Otherwise, only spends when nearing capacity.
    ['liquidate', false], // Long-form of above flag
    ['interval', 50], // (milliseonds) Interval at which the program wakes up to spends hashes
    ['spend-on', [sellForMoney]], // One or more actions to spend hashes on.
    ['spend-on-server', null], // The server to boost, for spend options that take a server argument: 'Reduce Minimum Security' and 'Increase Maximum Money'
    ['no-capacity-upgrades', false], // By default, we will attempt to upgrade the hacknet node capacity if we cannot afford any purchases. Set to true to disable this.
    ['reserve', null], // The amount of player money to leave unpent when considering buying capacity upgrades (defaults to the amount in reserve.txt on home)
    ['ignore-reserve-if-upgrade-cost-less-than-pct', 0], // Hack to purchase capacity upgrades regardless of the curent global reserve if they cost less than this fraction of player money
    ['reserve-buffer', 1], // To avoid wasting hashes, spend if would be within this many hashes of our max capacity on the next tick.
    ['max-purchases-per-loop', 10000], // When we're producing hashes faster than we can spend them, this keeps things from getting hung up
];

const basicSpendOptions = ['Sell for Money', 'Generate Coding Contract', 'Improve Studying', 'Improve Gym Training',
    'Sell for Corporation Funds', 'Exchange for Corporation Research', 'Exchange for Bladeburner Rank', 'Exchange for Bladeburner SP'];
const parameterizedSpendOptions = ['Reduce Minimum Security', 'Increase Maximum Money'];
const purchaseOptions = basicSpendOptions.concat(parameterizedSpendOptions);
const minTimeBetweenToasts = 5000; // milleconds. If we start buying a lot of things, throttle toast notifications.

export function autocomplete(data, args) {
    data.flags(argsSchema);
    const lastFlag = args.length > 1 ? args[args.length - 2] : null;
    if (lastFlag == "--spend-on") // Provide a couple auto-complete options to facilitate these arguments with spaces in them
        return purchaseOptions.map(f => f.replaceAll(" ", "_"))
            .concat(purchaseOptions.map(f => `'${f}'`));
    return [];
}

/** @param {NS} ns
 * Executes instructions to spend hacknet hashes continuously.
 * NOTE: This script is written to support multiple concurrent instances running with different arguments. **/
export async function main(ns) {
    let lastToast = 0, lastStatusAt = 0, lastStatusState = "", lastProduction = 0,lastDecision=null,lastDecisionLog='',lastDecisionAt=0;
    const report = async (state,extra={}) => { const now=Date.now();if(now-lastStatusAt<5000&&state===lastStatusState)return;lastStatusAt=now;lastStatusState=state;const receipt=extra.cashReceipt||extra.contractReceipt;if(receipt)lastDecision=receipt;const record={at:now,pid:ns.pid,state:state==="spending"?(receipt?.success?"purchased":lastDecision?.allowed===false?"blocked":"checking"):state,nodeReset:ns.getResetInfo().lastNodeReset,augReset:ns.getResetInfo().lastAugReset,decision:lastDecision,...extra};
      await ns.write("tasks/hacknet-hash-status.json",JSON.stringify(record),"w");await ns.write('tasks/hash-worker-status-'+ns.pid+'.json',JSON.stringify(record),'w'); };
 registerAutomation(ns);
    if(isScriptPaused(ns,ns.getScriptName()))return;
    // One spender per hash pool. Two instances each read ns.hacknet.numHashes() in the same pass, both pass the
    // reserve check, and both spend — the pool is debited twice. Live evidence: pid 40123 with the configured
    // --automatic/--liquidate/--spend-on-server flags beside pid 420903 with no arguments at all. Keep the earliest
    // launch whatever the arguments were, and let the newer copy say why it left.
    // Keep the instance that carries an explicit configuration: an argument-less copy spends with defaults
    // (Sell for Money only) and would silently replace the configured --spend-on-server intent if it won.
    // Evaluated again inside the loop: the first copy in a generation sees only itself at launch, so a configured
    // instance that arrives later can only take the pool if the established one re-checks and stands down.
    const selfName=ns.getScriptName();
    const poolOwner=()=>{
        const copies=(typeof ns.ps==='function'?[...ns.ps('home'),...(()=>{try{ns.disableLog?.('scan');return ns.scan('home').filter(h=>h.startsWith('cloud-run')).flatMap(h=>ns.ps(h));}catch{return [];}})()]:[]).filter(p=>p.filename.replace(/^\//,'')===selfName);
        if(copies.length<2||!Number.isSafeInteger(ns.pid))return null;
        return [...copies].sort((a,b)=>(b.args?.length||0)-(a.args?.length||0)||a.pid-b.pid)[0].pid;
    };
    const ownerAtStart=poolOwner();
    // Record why a copy stopped, so the supervisor can tell a stand-down from a crash (tasks/<name>-exit.json).
    const noteExit=(reason,extra={})=>{try{ns.write('tasks/spend-hacknet-hashes-exit.json',JSON.stringify({at:Date.now(),pid:ns.pid,reason,args:ns.args,...extra}),'w');}catch{}};
    if(ownerAtStart!==null&&ns.pid!==ownerAtStart){noteExit('superseded-owner',{ownerPid:ownerAtStart});return ns.print(`WARN: another spend-hacknet-hashes.js (pid ${ownerAtStart}) already owns the hash pool; this copy exits.`);}
    const options = getConfiguration(ns, argsSchema);
    if (!options) return; // Invalid options, or ran in --help mode.
    const invalid=hashOptionsError(options);if(invalid)return log(ns,'ERROR: '+invalid,true,'error');
    const liquidate = options.l || options.liquidate;
    const interval = options.interval;
    const toBuy = options['spend-on'].map(s => s.replaceAll("_", " "));
    const spendOnServer = options['spend-on-server']?.replaceAll("_", " ") ?? undefined;
    const maxPurchasesPerLoop = options['max-purchases-per-loop'];
    const observeRank=()=>{try{return {rank:ns.bladeburner.getRank(),points:ns.bladeburner.getSkillPoints()};}catch{return null;}};
    const policyOptions={observeRank,ownerPid:ns.pid,script:'spend-hacknet-hashes.js',automatic:options.automatic&&!options.manual,ignoreRoute:options['ignore-route-priority']};
    const routeBudget = (action,buffer) => {
        lastDecision=hashSpendingDecision(ns,action,{...policyOptions,target:spendOnServer});
        const key=JSON.stringify([lastDecision.preferred,lastDecision.priorityCost,lastDecision.reason,lastDecision.priorityReason]);
        if(key!==lastDecisionLog&&Date.now()-lastDecisionAt>5000){lastDecisionLog=key;lastDecisionAt=Date.now();
            ns.print('Hash policy: '+lastDecision.reason+'; priority '+lastDecision.preferred+' at '+lastDecision.priorityCost+' hashes; '+lastDecision.priorityReason+'; rank-derived SP '+lastDecision.rankSpGain+'; rank/SP costs '+lastDecision.rankHashCost+'/'+lastDecision.spHashCost+'.');}
        return lastDecision.allowed?lastDecision.budget:0;
    };

    // Validate arguments
    if (toBuy.length == 0)
        return log(ns, "ERROR: You must specify at least one thing to spend hashes on via the --spend-on argument.", true, 'error');
    const unrecognized = toBuy.filter(p => !purchaseOptions.includes(p));
    if (unrecognized.length > 0)
        return log(ns, `ERROR: One or more --spend-on arguments are not recognized: ${unrecognized.join(", ")}`, true, 'error');
    if(toBuy.some(p=>parameterizedSpendOptions.includes(p))&&(!spendOnServer||!ns.serverExists(spendOnServer)))return log(ns,'ERROR: A valid --spend-on-server is required for server upgrades.',true,'error');
    // Operate in "low-priority" mode if our only job is to sell for money when nearing our hash capacity
    const lowPriority = !liquidate && toBuy.length == 1 && toBuy[0] == sellForMoney;

    disableLogs(ns, ['ALL']);
    ns.print(`Starting spend-hacknet-hashes.js... Will check in every ${formatDuration(interval)}`);
    ns.print(liquidate ? `-l --liquidate mode active! Will spend all hashes as soon as possible.` :
        `Saving up hashes, only spending hashes when near capacity to avoid wasting them.`);

    // Set up a helper to log but limit how often we generate a toast notification when making many purchases in a short time
    function log(ns, message, printToTerminal, toastStyle, maxLength) {
        if (toastStyle != undefined) {
            const shouldToast = Date.now() - lastToast > minTimeBetweenToasts;
            if (shouldToast)
                lastToast = Date.now();
            else
                toastStyle = undefined;
        }
        log_helper(ns, message, printToTerminal, toastStyle, maxLength);
    }


    let lastHashBalance = -1; // Balance of hashes last time we woke up. If unchanged, we go back to sleep quickly (game hasn't ticked)
    let notifiedMaxCapacity = false; // Flag indicating we've maxed our hash capacity, to avoid repeatedly logging this fact.
    let lastEmptyHacknetWarnAt = 0; // Throttles the no-nodes notice, which would otherwise print on every 50 ms wake-up.
    // Function determines the current cheapest upgrade of all the upgrades we wish to keep purchasing
    const getMinCost = spendActions => Math.min(...spendActions.map(p => ns.hacknet.hashCost(p)));
    // Hash buffer that nothing else claims -> coding contracts. Only *asking* for the action is new:
    // the shared policy still gates it on a verified solver, an empty network backlog and the cash
    // opportunity cost, so a blocked sink is not requoted more than once every five minutes.
    const contractAction = 'Generate Coding Contract';
    let nextContractAsk = 0;
    const askForContract = () => {
        const now = Date.now();
        if (now < nextContractAsk || options.automatic === false || isScriptPaused(ns, ns.getScriptName()) ||
            maintenanceRequested(ns) || !achievementActionAllowed(ns, 'hashSpending')) return false;
        nextContractAsk = now + 30000;
        const receipt = spendHashesWithPolicy(ns, contractAction, undefined, 1, policyOptions, hashSpendingDecision);
        if (receipt.success) { nextContractAsk = now + 5000; return receipt; }
        nextContractAsk = now + (/solver|backlog|cash/i.test(String(receipt.reason || '')) ? 300000 : 60000);
        return false;
    };
    // Helper to format hashes in log message
    const formatHashes = (hashes) => formatNumberShort(hashes, 6, 3);
    while (!isScriptPaused(ns,ns.getScriptName())) {
 automationHeartbeat(ns);
        // Stand down mid-loop when a better-configured copy appears: the guard at launch cannot see one that starts
        // afterwards, and two spenders read the same numHashes() and can both clear the reserve.
        const currentOwner=poolOwner();
        if(currentOwner!==null&&ns.pid!==currentOwner){
            await report('idle',{reason:'Another spend-hacknet-hashes.js owns the hash pool (pid '+currentOwner+')'});
            noteExit('superseded-owner',{ownerPid:currentOwner});
            return ns.print(`WARN: yielding the hash pool to pid ${currentOwner}; this copy exits.`);
        }
        if(!options['ignore-route-priority']&&toBuy.every(name=>name==='Exchange for Bladeburner Rank'||name==='Exchange for Bladeburner SP')&&readNodeRoutePlan(ns)?.selected==='hacking') {
            await report('waiting',{reason:'Route planner prioritizes World Daemon; retain hashes for other spenders'});
            await ns.sleep(Math.max(1000,interval));continue;
        }
        if(!achievementActionAllowed(ns,"hashSpending")){await report("waiting",{reason:"Hash spending reserved for achievements"});await ns.sleep(Math.max(50,interval));continue;}
        await ns.sleep(interval);
        if (lowPriority && ns.hacknet.numHashes() > 0) // Low priority mode means any competing scripts should get to spend hashes first.
            await ns.sleep(interval); // Yeild for an additional interval to give competing scripts a chance to spend first. 
        if(isScriptPaused(ns,ns.getScriptName()))break;
        if(rankHashMaintenanceRequired(ns,toBuy)){await report("waiting",{reason:"Automation maintenance"});await ns.sleep(Math.max(50,interval));continue;}
        try {
            let capacity = ns.hacknet.hashCapacity() || 0;
            let currentHashes = ns.hacknet.numHashes();
            await report('spending',{hashes:currentHashes,capacity,production:lastProduction,actions:toBuy,target:spendOnServer??null});
            // Go back to sleep if the game hasn't ticket yet (given us more hashes) since our last loop.
            if (lastHashBalance != capacity && lastHashBalance == currentHashes) continue;
            //log(ns, `INFO: Waking up, last hash balance has changed from ${lastHashBalance} to ${currentHashes}`);
            // Compute the total income rate of all hacknet nodes. We have to spend faster than this when near capacity.
            const nodes = ns.hacknet.numNodes();
            if (nodes == 0) {
                // A fresh reset starts with no nodes, and this loop wakes every 50 ms: warn once a minute at
                // most, otherwise the same "waiting for nodes" line fills the whole log buffer.
                if (Date.now() - lastEmptyHacknetWarnAt > 60000) {
                    lastEmptyHacknetWarnAt = Date.now();
                    log(ns, 'INFO: No hacknet nodes yet; hashes will be spent once the first node is purchased.');
                }
                continue; // Nothing to do until at least one node is purchased.
            } else if (capacity == 0)
                return log(ns, 'INFO: You have hacknet nodes, not hacknet servers, so spending hashes is not applicable.');
            // Helper function to get total hash production across all nodes
            let globalProduction = Array.from({ length: nodes }, (_, i) => ns.hacknet.getNodeStats(i))
                .reduce((total, node) => total + node.production, 0);
            const hashesEarnedNextTick = hashOverflowBuffer(globalProduction,interval,options['reserve-buffer']); // If we are this far from our capacity, start spending
            let purchasesThisLoop = 0;
            // Define the spend hash loop as a local function, since we may need to call it twice.
            lastProduction = globalProduction;
            const fnSpendHashes = async (purchases, spendAllHashes) => {
                if(isScriptPaused(ns,ns.getScriptName())||rankHashMaintenanceRequired(ns,toBuy)||!achievementActionAllowed(ns,'hashSpending'))return;
                purchases=purchases.filter(action=>action!==sellForMoney||achievementActionAllowed(ns,'hacknetMoney'));
                const startingHashes = ns.hacknet.numHashes() || 0;
                capacity = ns.hacknet.hashCapacity() || 0;
                // Spend every hash we can if so instructed, otherwise, spend only hashes that would be wasted on next tick.
                // A staged corporation milestone holds part of the pool back. Clamp here as well as in the policy:
                // the policy judges one purchase at a time, so a bulk Sell-for-Money of the whole pool would sit
                // just inside the reservation guard and leave the corporation nothing to take.
                const reserve = hashReserveFor(ns);
                let maxHashSpend = () => ns.hacknet.numHashes() - (spendAllHashes ? 0 : Math.max(0, capacity - hashesEarnedNextTick)) - reserve;
                let lastPurchaseSucceeded = true; // Additional mechanism to break out of the while loop if any purchase fails
                // Make purchases in a loop until we hit our purchase-per-loop limit, or we've spent enough to avoid hashes being wasted next tick
                while (lastPurchaseSucceeded && purchasesThisLoop < maxPurchasesPerLoop && getMinCost(purchases) <= maxHashSpend()) {
                    lastPurchaseSucceeded = false; // Safety mechanism to avoid looping if we don't enter the for-loop below for some reason
                    // Loop over all requested purchases and try to buy each one once (TODO: Figure out in advance how many we can buy of each and buy in bulk)
                    for (const spendAction of purchases) {
                        if(purchasesThisLoop>=maxPurchasesPerLoop||isScriptPaused(ns,ns.getScriptName())||rankHashMaintenanceRequired(ns,toBuy)||!achievementActionAllowed(ns,'hashSpending'))return;
                        if(spendAction===sellForMoney&&!achievementActionAllowed(ns,'hacknetMoney'))continue;
                        const cost = ns.hacknet.hashCost(spendAction); // What's the cost of making this purchase
                        const budget = Math.min(maxHashSpend(),routeBudget(spendAction,hashesEarnedNextTick));
                        if (!Number.isFinite(cost)||cost<=0||cost > budget) continue; // Skip this purchase if if costs more than we have left
                        const quantity = spendAction == sellForMoney ? Math.min(maxPurchasesPerLoop-purchasesThisLoop,Math.floor(budget / cost)) : 1; // We can easily buy money in bulk, because the cost doesn't scale.
                        const totalCost = cost * quantity;
                        lastPurchaseSucceeded = spendHashesWithPolicy(ns,spendAction,parameterizedSpendOptions.includes(spendAction)?spendOnServer:undefined,quantity,policyOptions,hashSpendingDecision).success;
                        if (!lastPurchaseSucceeded) { // Note: Even if we had enough hashes, we may fail if another script spends them first
                            log(ns, `WARN: Failed to spend hashes on ${quantity}x '${spendAction}'. Cost was: ${formatHashes(totalCost)} of ${formatHashes(budget)} ` +
                                `budgeted hashes. Have: ${formatHashes(ns.hacknet.numHashes())} of ${formatHashes(capacity)} (capacity) hashes.`);
                            break; // Break out of for-loop (should also break out of the while since lastPurchaseSucceeded == false)
                        }
                        purchasesThisLoop+=quantity;
                        if (purchasesThisLoop < 10) { // If we purchase more than 10 things, don't even bother logging each one, it'll slow us down
                            log(ns, `SUCCESS: ${purchasesThisLoop == 1 ? '' : `(${purchasesThisLoop}) `}Spent ${formatHashes(totalCost)} hashes on ` +
                                `${quantity}x '${spendAction}'. Next upgrade will cost ${formatHashes(ns.hacknet.hashCost(spendAction))}.`, false, 'success');
                        }
                        if (purchasesThisLoop % 100 == 0)
                            await ns.sleep(1); // Periodically yield to the game briefly if we're making many purchases at once.
                    }
                }
                if (purchasesThisLoop > 10)
                    log(ns, `SUCCESS: Made ${purchasesThisLoop} purchases this loop (but silenced logs to speed things up)`);
                if (ns.hacknet.numHashes() < startingHashes)
                    log(ns, `INFO: Summary: Spent ${formatHashes(startingHashes - ns.hacknet.numHashes())} hashes on ${purchasesThisLoop} purchases ` +
                        (spendAllHashes ? '' : `to avoid reaching capacity (${formatHashes(capacity)}) `) + `while earning ${formatHashes(globalProduction)} hashes per second.`);
            };
            // Cash milestones are immediate demand, independent of this worker's normal actions.
            const cashReceipt=fundHashCashGoal(ns,policyOptions,maxPurchasesPerLoop-purchasesThisLoop);
            if(cashReceipt?.success){purchasesThisLoop+=cashReceipt.quantity;lastDecision=cashReceipt;await report('spending',{cashReceipt});}
            // Spend hashes normally on any/all user-specified purchases
            await fnSpendHashes(toBuy, liquidate);
            // No worker ever *asks* for contracts, so the best-value hash sink never fires. Ask whenever
            // this worker's own purchases leave hashes unclaimed; the shared policy still refuses on an
            // unverified solver, a non-empty backlog or a cash opportunity cost it cannot repay.
            const contractReceipt=!toBuy.includes(contractAction)?askForContract():null;
            if(contractReceipt){
                purchasesThisLoop++;
                await report('spending',{contractReceipt});
            }
            // With Hacknet money forbidden, overflow would be converted to cash by the game: sink it first.
            if(!achievementActionAllowed(ns,'hacknetMoney')&&achievementActionAllowed(ns,'hashSpending')&&!isScriptPaused(ns,ns.getScriptName())){
                const overflowSinks=spendHashOverflowWithoutCash(ns,hashesEarnedNextTick,policyOptions);
                if(overflowSinks.length){purchasesThisLoop+=overflowSinks.length;await report('spending',{overflowSinks});}
            }
            currentHashes = lastHashBalance = ns.hacknet.numHashes();

            // Determine if we should try to upgrade our hacknet capacity
            const remaining = capacity - currentHashes;
            let capacityMessage;
            const demand=hashSpendingDecision(ns,'__capacity__',policyOptions);
            const requestedCost=toBuy.includes(demand.preferred)&&Number.isFinite(demand.priorityCost)?demand.priorityCost:getMinCost(toBuy);
            if (requestedCost > capacity - options['reserve-buffer'])
                capacityMessage = `Our hash capacity is ${formatHashes(capacity)}, but the cheapest upgrade we wish to purchase ` +
                    `costs ${formatHashes(requestedCost)} hashes. More capacity is needed for this goal (${toBuy.includes(demand.preferred)?demand.preferred:toBuy.join(", ")})`;
            else if (hashesEarnedNextTick > capacity)
                capacityMessage = `We're earning hashes faster than we can spend them (${formatHashes(globalProduction)} hashes/sec > capacity: ${formatHashes(capacity)}).`;
            else if (remaining < hashesEarnedNextTick)
                capacityMessage = `We're still at or near our hash capacity (${formatHashes(capacity)}) after spending hashes as instructed. ` +
                    `We currently have ${formatHashes(currentHashes)} hashes. This means we are ${formatHashes(remaining)} hashes ` +
                    `from capacity, but were only looking to reserve ${formatHashes(hashesEarnedNextTick)} hashes (earning ${formatHashes(globalProduction)} hashes/sec).`;
            else
                continue; // Current hash capacity suffices, go back to sleep

            const capacityNeed=hashSpendingDecision(ns,'__capacity__',policyOptions);
            const explicitNeed=!policyOptions.automatic&&toBuy.some(a=>a!==sellForMoney)&&getMinCost(toBuy)>capacity;
            if(!capacityNeed.allowed&&!explicitNeed){
                // Nothing needs extra capacity, but the hashes still overflow this tick: convert them to money
                // instead of parking them at the cap, which is what the old early-continue did (17,020/17,024
                // hashes idle while production kept running).
                if (remaining < hashesEarnedNextTick) {
                    purchasesThisLoop = 0;
                    await fnSpendHashes([sellForMoney], false);
                    currentHashes = lastHashBalance = ns.hacknet.numHashes();
                }
                await report('saving',{reason:'Overflow becomes cash automatically; no useful purchase needs extra capacity',decision:capacityNeed});continue;
            }
            // If we aren't allowed to purchase capacity upgrades by configuration (or can't afford it),
            // we may need to warn the player via toast notification so that they can intervene.
            // Don't create a toast notification unless we're nearing our capacity limit and at risk of wasting hashes.
            const warnToast = remaining < hashesEarnedNextTick ? 'warning' : undefined;
            if (options['no-capacity-upgrades']) { // If we aren't allowed to purchase capacity upgrades by configuration, warn the user so they can intervene
                log(ns, `WARNING: Upgrade your hacknet cache! spend-hacknet-hashes.js --no-capacity-upgrades is set, ` +
                    `so we cannot increase our hash capacity. ${capacityMessage}`, false, warnToast);
            } else { // Otherwise, try to upgrade hacknet capacity so we can save up for more upgrades
                if (!notifiedMaxCapacity) // Log that we want to increase hash capacity (unless we've previously seen that we are maxed out)
                    log(ns, `INFO: ${capacityMessage}`);
                if(isScriptPaused(ns,ns.getScriptName())||maintenanceRequested(ns)||!achievementActionAllowed(ns,'hacknetExpense'))continue;
                const reservedMoney = options['reserve'] ?? Number(ns.read("reserve.txt") || 0);
                const playerMoney = ns.getServerMoneyAvailable('home');
                const spendableMoney = Math.max(0, playerMoney - reservedMoney,
                    playerMoney * options['ignore-reserve-if-upgrade-cost-less-than-pct']);
                const capacityBudget=Math.min(spendableMoney,policyOptions.automatic?Math.max(0,playerMoney-reservedMoney)*.01:Infinity);
                const choice=hashCapacityChoice(ns.hacknet,capacityBudget);
                const quote=choice||hashCapacityChoice(ns.hacknet); // Preserve finite quotes when only the budget blocks a purchase.
                const lowestIndex=quote?.kind==='cache'?quote.index:null;
                const nextCacheUpgradeCost=lowestIndex===null?Infinity:quote.cost;
                const nextNodeCost = quote?.kind==='node'?quote.cost:Infinity;
                // If it's cheaper to buy a new hacknet node than to upgrade the cache of an existing one, do so
                if (choice?.kind==='node' && nextNodeCost < nextCacheUpgradeCost && nextNodeCost < spendableMoney) {
                    if (!claimSpending(ns,"hacknet",nextNodeCost)) {
                        await report('saving',{reason:'Hash capacity purchase deferred by the shared cash budget',capacityBudget,cost:nextNodeCost});
                        continue;
                    }
                    if (ns.hacknet.purchaseNode()>=0)
                        log(ns, `SUCCESS: spend-hacknet-hashes.js spent ${formatMoney(nextNodeCost)} to purchase a new hacknet node ${nodes + 1} ` +
                            `in order to increase hash capacity and afford further purchases (${toBuy.join(", ")}). (You can disable this with --no-capacity-upgrades)`, false, 'success');
                    else
                        log(ns, `WARNING: spend-hacknet-hashes.js attempted to spend ${formatMoney(nextNodeCost)} to purchase hacknet node ${nodes + 1}, ` +
                            `but the native purchase failed after budget approval (available after reserves: ${formatMoney(spendableMoney)} to spend after reserves.)`, false, 'warning');
                } // Otherwise, try upgrading the cache level of an existing hash node 
                else if (choice?.kind==='cache' && lowestIndex !== null && nextCacheUpgradeCost < spendableMoney) {
                    if (!claimSpending(ns,"hacknet",nextCacheUpgradeCost)) {
                        await report('saving',{reason:'Hash capacity purchase deferred by the shared cash budget',capacityBudget,cost:nextCacheUpgradeCost});
                        continue;
                    }
                    if (ns.hacknet.upgradeCache(lowestIndex, 1))
                        log(ns, `SUCCESS: spend-hacknet-hashes.js spent ${formatMoney(nextCacheUpgradeCost)} to upgrade hacknet node ${lowestIndex} hash capacity ` +
                            `in order to afford further purchases (${toBuy.join(", ")}). (You can disable this with --no-capacity-upgrades)`, false, 'success');
                    else
                        log(ns, `WARNING: spend-hacknet-hashes.js attempted to spend ${formatMoney(nextCacheUpgradeCost)} to upgrade hacknet node ${lowestIndex} hash capacity, ` +
                            `but the native purchase failed after budget approval (available after reserves: ${formatMoney(spendableMoney)} to spend after reserves.)`, false, 'warning');
                } else if (nodes > 0) {
                    // Prepare a message about our inability to upgrade hash capacity
                    let message = `Cannot upgrade hash capacity (currently ${formatHashes(capacity)} hashes max). `;
                    const nextCheapestCacheIncreaseCost = Math.min(nextCacheUpgradeCost, nextNodeCost);
                    const nextCheapestCacheIncrease = nextNodeCost < nextCacheUpgradeCost ? `buy hacknet node ${nodes + 1}` : `upgrade hacknet node ${lowestIndex} hash capacity`;
                    if (!Number.isFinite(nextCheapestCacheIncreaseCost))
                        message += `Hash Capacity is at its maximum and hacknet server limit is reached.`;
                    else
                        message += ` We cannot afford to increase our hash capacity (${formatMoney(nextCheapestCacheIncreaseCost)} to ${nextCheapestCacheIncrease})` +
                            (playerMoney < nextCheapestCacheIncreaseCost ? '' : // Don't bother mentioning budget if the cost exceeds all player money
                                ` on our capacity budget of ${formatMoney(capacityBudget)}` + (reservedMoney > 0 ? ` (after respecting reserve of ${formatMoney(reservedMoney)}).` : '.'));
                    // Include in the message information about what we are trying to spend hashes on
                    const nextPurchaseCost = getMinCost(toBuy);
                    if (nextPurchaseCost > capacity)
                        message += ` We have insufficient hashes to buy any of the desired upgrades (${toBuy.join(", ")}) at our current hash capacity. ` +
                            `The next cheapest purchase costs ${formatHashes(nextPurchaseCost)} hashes.`;
                    // If we don't have the budget for the upgrade, toast a warning so the user can decide whether they think it worth manually intervening
                    if (Number.isFinite(nextCheapestCacheIncreaseCost)) {
                        if (playerMoney > nextCheapestCacheIncreaseCost)
                            message += ' Feel free to manually purchase this upgrade (despite the reserve/budget) if you deem it worthwhile.'
                        await report('saving',{reason:message,capacityBudget,cost:nextCheapestCacheIncreaseCost});
                        log(ns, `INFO: spend-hacknet-hashes.js ${message}`);

                    } else if (nextPurchaseCost > capacity) // If we can't afford anything, and have maxed our hash capacity, we may as well shut down.
                        return log(ns, `SUCCESS: We've maxed all purchases. ${message}`); // Shut down, because we will never be able to buy anything further.
                    else if (!notifiedMaxCapacity) { // The first time we discover we are at max hash capacity (infinite cost) notify the user
                        log(ns, `INFO: spend-hacknet-hashes.js ${message}`, false, 'info'); // Only inform the user of this the first time it happens.
                        notifiedMaxCapacity = true; // Set the flag to avoid repeated notifications
                    }
                }
            }
            // If for any of the above reasons, we weren't able to upgrade capacity, calling 'SpendHashes' once more
            // with these arguments will only convert enough hashes to money to ensure they aren't wasted before the next tick.
            purchasesThisLoop = 0;
            await fnSpendHashes([sellForMoney], false);
            currentHashes = lastHashBalance = ns.hacknet.numHashes();
        }
        catch (err) {
            await report('recovering',{error:String(err)});
            log(ns, `WARNING: spend-hacknet-hashes.js Caught (and suppressed) an unexpected error in the main loop:\n` +
                getErrorInfo(err), false, 'warning');
        }
    }
}
