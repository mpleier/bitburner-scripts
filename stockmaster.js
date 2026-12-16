import {augmentationCashReserve,homeRamCashReserve} from './spending-policy.js';
import {stockExitDecision,stockEstimatedExitDecision,stockEstimateForecast,stockDecayedForecast,stockTicksToNextFlip,stockPlanEntries,stockConstants,stockCycleStep,stockForecastUncertainty,stockHistoryCheckpoint,restoreStockHistory,stockManipulationSnapshot,stockOptionsError,stockReserve,holdYoungStock,stockTradeReceipt,stockControlAllowed,stockCycleAgreement,stockHistoryForecast,stockLiquidationLoss,stockSnapshotExpression} from './stock-policy.js';
import {registerAutomation,automationHeartbeat,maintenanceRequested} from './runtime-policy.js';
import {isScriptPaused} from './automation-control.js';
import {achievementActionAllowed} from './achievement-policy.js';
import { stockSignalFile, stockPromotionSignals } from './darknet-stock-policy.js';
import {
    instanceCount, getConfiguration, getNsDataThroughFile, runCommand, getActiveSourceFiles, tryGetBitNodeMultipliers,
    formatMoney, formatNumberShort, formatDuration, getStockSymbols
} from './helpers.js'

let disableShorts = false;
let commission = 100000; // Buy/sell commission. Expected profit must exceed this to buy anything.
let totalProfit = 0.0; // We can keep track of how much we've earned since start.
let lastLog = ""; // We update faster than the stock-market ticks, but we don't log anything unless there's been a change
let allStockSymbols = null; // Stores the set of all symbols collected at start
let mockCash = null;
let mock = false; // If set to true, will "mock" buy/sell but not actually buy/sell anythingorecast
let noisy = false; // If set to true, tprints and announces each time stocks are bought/sold
// Pre-4S configuration for trading from estimated forecasts.
let showMarketSummary = false;  // If set to true, will always generate and display the pre-4s forecast table in a separate tail window
let minTickHistory; // This much history must be gathered before we will offer a stock forecast.
let longTermForecastWindowLength; // This much history will be used to determine the historical probability of the stock (so long as no inversions are detected)
let nearTermForecastWindowLength; // This much history will be used to detect recent negative trends and act on them immediately.
// The following pre-4s constants are hard-coded (not configurable via command line) but may require tweaking
let marketCycleLength = 75; // Every this many ticks, all stocks have a 45% chance of "reversing" their probability. Something we must detect and act on quick to not lose profits.
const maxTickHistory = 151; // This much history will be kept for purposes of detemining volatility and perhaps one day pinpointing the market cycle tick
const inversionDetectionTolerance = 0.10; // If the near-term forecast is within this distance of (1 - long-term forecast), consider it a potential "inversion"
const inversionLagTolerance = 5; // An inversion is "trusted" up to this many ticks after the normal nearTermForecastWindowLength expected detection time
// (Note: 33 total stocks * 45% inversion chance each cycle = ~15 expected inversions per cycle)
// The following pre-4s values are set during the lifetime of the program
let marketCycleDetected = false; // We should not make risky purchasing decisions until the stock market cycle is detected. This can take a long time, but we'll be thanked
let detectedCycleTick = 0; // This will be reset to zero once we've detected the market cycle point.
let inversionAgreementThreshold = 6; // If this many stocks are detected as being in an "inversion", consider this the stock market cycle point
let expectedTickTime = 6000;
let catchUpTickTime = 4000;
const stockDecayHalfLife = 10; // Exponentially decayed up-count half-life (ticks)
const stockFastHalfLife = 3; // Short half-life for quick flip detection / re-evaluation
const stockExitHysteresis = 0.08; // Hold until the estimated forecast clearly crosses the midpoint
let cycleState = {ticksSinceBoundary:0,boundaryDetected:false};
let cycleReevaluateTicks = 0;
let lastTick = 0;
let rapidTickStreak=0,lastRapidTickWarningAt=0;
let pendingStockHistory=null,historyRestoration={restored:false,reason:'no-checkpoint'},lastHistorySaveAt=0;
const readStockConstants = ns => { try { return stockConstants(typeof ns.stock?.getConstants==='function'?ns.stock.getConstants():null); } catch { return stockConstants(null); } };
const applyStockConstants = c => { commission=c.commission; marketCycleLength=c.cycleLength; expectedTickTime=c.tickMs; catchUpTickTime=c.minTickMs; };
const waitForNextStockUpdate = async ns => { try { if(typeof ns.stock?.nextUpdate==='function'){ const ms=await ns.stock.nextUpdate(); if(Number.isFinite(ms)&&ms>=0)return; return; } } catch {} await ns.sleep(sleepInterval); };
const stockHistorySettings=()=>({minHistory:minTickHistory,longWindow:longTermForecastWindowLength,nearWindow:nearTermForecastWindowLength,cycleLength:marketCycleLength,maxHistory:maxTickHistory});
const stockHistoryFile=()=>mock?'tasks/stock-history-mock.json':'tasks/stock-history.json';
let sleepInterval = 1000;
let resetInfo = (/**@returns{ResetInfo}*/() => undefined)(); // Information about the current bitnode
let bitNodeMults = (/**@returns{BitNodeMultipliers}*/() => undefined)();

let options;
const argsSchema = [
    ['l', false], // Stop any other running stockmaster.js instances and sell all stocks
    ['liquidate', false], // Long-form alias for the above flag.
    ['mock', false], // If set to true, will "mock" buy/sell but not actually buy/sell anything
    ['noisy', false], // If set to true, tprints and announces each time stocks are bought/sold
    ['disable-shorts', false], // If set to true, will not short any stocks. Will be set depending on having SF8.2 by default.
    ['reserve', null], // A fixed amount of money to not spend
    ['fracB', 0.4], // Fraction of assets to have as liquid before we consider buying more stock
    ['fracH', 0.2], // Fraction of assets to retain as cash in hand when buying
    ['buy-threshold', 0.0001], // Buy only stocks forecasted to earn better than a 0.01% return (1 Basis Point)
    ['sell-threshold', 0], // Sell stocks forecasted to earn less than this return (default 0% - which happens when prob hits 50% or worse)
    ['diversification', 0.34], // Before we have 4S data, we will not hold more than this fraction of our portfolio as a single stock
    ['disableHud', false], // Disable showing stock value in the HUD panel
    ['disable-purchase-tix-api', false], // Disable purchasing the TIX API if you do not already have it.
    // The following settings are related only to tweaking pre-4s stock-market logic
    ['show-pre-4s-forecast', false], // If set to true, will always generate and display the pre-4s forecast (if false, it's only shown while we hold no stocks)
    ['tail-summary', false], // Explicitly open the optional forecast tail.
    ['show-market-summary', false], // Same effect as "show-pre-4s-forecast", this market summary has become so informative, it's valuable even with 4s
    ['pre-4s-buy-threshold-probability', 0.15], // Before we have 4S data, only buy stocks whose probability is more than this far away from 0.5, to account for imprecision
    ['pre-4s-buy-threshold-return', 0.0015], // Before we have 4S data, Buy only stocks forecasted to earn better than this return (default 0.25% or 25 Basis Points)
    ['pre-4s-sell-threshold-return', 0.0005], // Before we have 4S data, Sell stocks forecasted to earn less than this return (default 0.15% or 15 Basis Points)
    ['pre-4s-min-tick-history', 21], // This much history must be gathered before we will use pre-4s stock forecasts to make buy/sell decisions. (Default 21)
    ['pre-4s-forecast-window', 51], // This much history will be used to determine the historical probability of the stock (so long as no inversions are detected) (Default 76)
    ['pre-4s-inversion-detection-window', 10], // This much history will be used to detect recent negative trends and act on them immediately. (Default 10)
    ['pre-4s-min-blackout-window', 10], // Do not make any new purchases this many ticks before the detected stock market cycle tick, to avoid buying a position that reverses soon after
    ['pre-4s-minimum-hold-time', 10], // A recently bought position must be held for this long before selling, to avoid rash decisions due to noise after a fresh market cycle. (Default 10)
    ['buy-4s-budget', 0.8], // Maximum corpus value we will sacrifice in order to buy 4S. Setting to 0 will never buy 4s.
];

export function autocomplete(data, args) {
    data.flags(argsSchema);
    return [];
}

/** Requires access to the TIX API. Purchases access to the 4S Mkt Data API as soon as it can
 * @param {NS} ns */
export async function main(ns) {
 registerAutomation(ns);
    const runOptions = getConfiguration(ns, argsSchema);
    if (!runOptions) return; // Invalid options, or ran in --help mode.

    const invalid=stockOptionsError(runOptions);if(invalid)return ns.tprint('Stockmaster: '+invalid);
    if(isScriptPaused(ns,ns.getScriptName())&&!runOptions.l&&!runOptions.liquidate)return;
    if(runOptions.mock&&(runOptions.l||runOptions.liquidate))return ns.tprint('Mock mode does not liquidate real positions.');
    // If given the "liquidate" command, try to kill any versions of this script trading in stocks
    // NOTE: We must do this immediately before we start resetting / overwriting global state below (which is shared between script instances)
    const hasTixApiAccess = await getNsDataThroughFile(ns, 'ns.stock.hasTixApiAccess()');
    if (runOptions.l || runOptions.liquidate) {
        if (!hasTixApiAccess) return log(ns, 'ERROR: Cannot liquidate stocks because we do not have Tix Api Access', true, 'error');
        log(ns, 'INFO: Killing any other stockmaster processes...', false, 'info');
        await runCommand(ns, `ns.ps().filter(proc => proc.filename == '${ns.getScriptName()}' && !proc.args.includes('-l') && !proc.args.includes('--liquidate'))` +
            `.forEach(proc => ns.kill(proc.pid))`, '/Temp/kill-stockmarket-scripts.js');
        log(ns, 'INFO: Checking for and liquidating any stocks...', false, 'info');
        await liquidate(ns,true); // Explicit liquidation may override the trading pause
        return;
    } // Otherwise, prevent multiple instances of this script from being started, even with different args.
    if ((await instanceCount(ns)) > 1) return;

    ns.disableLog("ALL");
    applyStockConstants(readStockConstants(ns));
    // Extract various options from the args (globals, purchasing decision factors, pre-4s factors)
    options = runOptions; // We don't set the global "options" until we're sure this is the only running instance
    mock = options.mock;mockCash=null;
    noisy = options.noisy;
    const fracB = options.fracB;
    const fracH = options.fracH;
    const diversification = options.diversification;
    const disableHud = options.disableHud || options.liquidate || options.mock;
    disableShorts = options['disable-shorts'];
    const pre4sBuyThresholdProbability = options['pre-4s-buy-threshold-probability'];
    const pre4sMinBlackoutWindow = options['pre-4s-min-blackout-window'] ?? 1;
    const pre4sMinHoldTime = options['pre-4s-minimum-hold-time'] || 0;
    minTickHistory = options['pre-4s-min-tick-history'] || 21;
    nearTermForecastWindowLength = options['pre-4s-inversion-detection-window'] || 10;
    longTermForecastWindowLength = options['pre-4s-forecast-window'] || (marketCycleLength + 1);
    showMarketSummary = options['show-pre-4s-forecast'] || options['show-market-summary'];
    // Other global values must be reset at start lest they be left in memory from a prior run
    lastTick = 0, totalProfit = 0, lastLog = "", marketCycleDetected = false, detectedCycleTick = 0, inversionAgreementThreshold = 6;
    cycleState = {ticksSinceBoundary:0,boundaryDetected:false}; cycleReevaluateTicks = 0;
    pendingStockHistory=null;historyRestoration={restored:false,reason:'no-checkpoint'};lastHistorySaveAt=0;
    let myStocks = [], allStocks = [];
    let player = await getPlayerInfo(ns);
    resetInfo = await getNsDataThroughFile(ns, 'ns.getResetInfo()');

    if(mock&&!hasTixApiAccess)return log(ns,'Mock trading requires existing TIX access; no access purchase was made.',true);
    if (!hasTixApiAccess) { // You cannot use the stockmaster until you have API access
        if (options['disable-purchase-tix-api'])
            return log(ns, "ERROR: You do not have stock market API access, and --disable-purchase-tix-api is set.", true);
        let success = false;
        log(ns, `INFO: You are missing stock market API access. (NOTE: This is granted for free once you have SF8). ` +
            `Waiting until we have the 5b needed to buy it. (Run with --disable-purchase-tix-api to disable this feature.)`, true);
        do {
            if(isScriptPaused(ns,ns.getScriptName()))return;automationHeartbeat(ns);
            await ns.sleep(sleepInterval);
            try {
                const reserve = Math.max(stockReserve(options['reserve'],ns.read('reserve.txt')),augmentationCashReserve(ns),homeRamCashReserve(ns));
                player = await getPlayerInfo(ns);
                success = await tryGetStockMarketAccess(ns, player.money - reserve);
            } catch (err) {
                log(ns, `WARNING: stockmaster.js Caught (and suppressed) an unexpected error while waiting to buy stock market access:\n` +
                    (typeof err === 'string' ? err : err.message || JSON.stringify(err)), false, 'warning');
            }
        } while (!success);
    }

    const effectiveSourceFiles = await getActiveSourceFiles(ns, true); // Find out what source files the user has unlocked
    if (!disableShorts && (effectiveSourceFiles[8] ?? 0) < 2) {
        log(ns, "INFO: Shorting stocks has been disabled (you have not yet unlocked access to shorting)");
        disableShorts = true;
    }

    allStockSymbols = await getStockSymbols(ns);
    allStocks = await initAllStocks(ns);
    pendingStockHistory=ns.read(stockHistoryFile());
    if(!allStocks.length)return log(ns,"No stock symbols are available; trading stopped.",true);
    bitNodeMults = await tryGetBitNodeMultipliers(ns);

    if (showMarketSummary&&options['tail-summary']) await launchSummaryTail(ns); // Opens a separate script / window to continuously display the Pre4S forecast

    let hudElement = null;
    if (!disableHud) {
        hudElement = initializeHud();
    }
    ns.atExit(()=>{try{hudElement?.parentElement?.parentElement?.remove();}catch{}
        try{const file='/Temp/stock-probabilities.txt';if(JSON.parse(ns.read(file))?.pid===ns.pid)ns.rm(file);}catch{}});

    log(ns, `Welcome! Please note: all stock purchases will initially result in a Net (unrealized) Loss. This is not only due to commission, but because each stock has a 'spread' (difference in buy price and sell price). ` +
        `This script is designed to buy stocks that are most likely to surpass that loss and turn a profit, but it will take a few minutes to see the progress.\n\n` +
        `If you choose to stop the script, make sure you SELL all your stocks (can go 'run ${ns.getScriptName()} --liquidate') to get your money back.\n\nGood luck!\n~ Insight\n\n`)

    let pre4s = true;
    while (!isScriptPaused(ns,ns.getScriptName())) {
 automationHeartbeat(ns);
        if(maintenanceRequested(ns)){await ns.write("tasks/stock-status.json",JSON.stringify({at:Date.now(),pid:ns.pid,state:"waiting",reason:"Automation maintenance"}),"w");await ns.sleep(sleepInterval);continue;}
        try {
            const playerStats = await getPlayerInfo(ns);
            const reserve = Math.max(stockReserve(options['reserve'],ns.read('reserve.txt')),augmentationCashReserve(ns),homeRamCashReserve(ns));
            // Check whether we have 4s access yes (once we do, we can stop checking)
            if (pre4s) pre4s = !(await checkAccess(ns, "has4SDataTixApi"));
            const holdings = await refresh(ns, !pre4s, allStocks, myStocks); // Returns total stock value
            const corpus = holdings + playerStats.money;
            await ns.write('tasks/stock-status.json',JSON.stringify({at:Date.now(),pid:ns.pid,state:pre4s&&allStocks[0].priceHistory.length<minTickHistory?'building-history':'trading',mode:mock?'mock':pre4s?'estimated forecasts':'4S forecasts',pre4s,minTickHistory,tickMs:expectedTickTime,liquidationLoss:stockLiquidationLoss(myStocks,{commission}),nodeReset:resetInfo.lastNodeReset,augReset:resetInfo.lastAugReset,fourSigmaFunding:{enabled:pre4s&&!mock&&!resetInfo.bitNodeOptions?.disable4SData&&achievementActionAllowed(ns,'fourSigma')&&achievementActionAllowed(ns,'cashSpending'),budgetFraction:options['buy-4s-budget']-fracH},historyRestoration,historyLength:allStocks[0].priceHistory.length,forecastUncertainty:pre4s?'Wilson z=1':'native 4S',cash:playerStats.money,reserve,holdings,corpus,realizedProfit:totalProfit,positions:myStocks.map(s=>({symbol:s.sym,long:s.sharesLong,short:s.sharesShort,exit:s.exitDecision}))}),'w'); // Corpus means total stocks + cash
            const maxHoldings = (1 - fracH) * corpus; // The largest value of stock we could hold without violiating fracH (Fraction to keep as cash)
            if (pre4s && !mock && await tryGet4SApi(ns, playerStats, corpus * (options['buy-4s-budget'] - fracH) - reserve))
                continue; // Refresh after access purchases or liquidation change cash/positions
            // Be more conservative with our decisions if we don't have 4S data
            const thresholdToBuy = pre4s ? options['pre-4s-buy-threshold-return'] : options['buy-threshold'];
            const thresholdToSell = pre4s ? options['pre-4s-sell-threshold-return'] : options['sell-threshold'];
            if (myStocks.length > 0)
                doStatusUpdate(ns, allStocks, myStocks, hudElement);
            else if (hudElement) hudElement.innerText = "$0.000 ";
            if (pre4s && allStocks[0].priceHistory.length < minTickHistory) {
                log(ns, `Building a history of stock prices (${allStocks[0].priceHistory.length}/${minTickHistory})...`);
                await waitForNextStockUpdate(ns);
                continue;
            }

            // Sell forecasted-to-underperform shares (worse than some expected return threshold)
            let sales = 0;
            for (let stk of myStocks) {
                if(!Number.isFinite(stk.prob)||!Number.isFinite(stk.vol))continue;
                stk.exitDecision = pre4s
                    ? stockEstimatedExitDecision(stk,{prob:stk.prob,hysteresis:stockExitHysteresis})
                    : stockExitDecision(stk,stk.exitDecision,{estimated:pre4s,tick:lastTick,threshold:thresholdToSell,margin:pre4sBuyThresholdProbability,commission});
                if (stk.exitDecision.sell) {
                    if (pre4s && stk.exitDecision.reason!=='estimated-reversal' && holdYoungStock(stk,pre4sMinHoldTime,pre4sBuyThresholdProbability)) {
                        if (!stk.warnedBadPurchase) log(ns, `INFO: Considering selling ${stk.sym} with ER ${formatBP(stk.absReturn())}, but holding out as it was purchased just ${stk.ticksHeld} ticks ago...`);
                        stk.warnedBadPurchase = true; // Hack to ensure we don't spam this warning
                    } else {
                        const before=stk.ownedShares();await doSellAll(ns,stk);if(stk.ownedShares()<before)sales++;
                        stk.warnedBadPurchase = false;
                    }
                }
            }
            if (sales > 0) continue; // If we sold anything, loop immediately (no need to sleep) and refresh stats immediately before making purchasing decisions.

            // Allocate available cash across all positive-net-edge candidates ranked by edge.
            const liquidityFloor = pre4s ? fracH : fracB;
            if (playerStats.money / corpus > liquidityFloor) {
                let cash = Math.min(playerStats.money - reserve, Math.max(0, maxHoldings - holdings));
                const ticksToFlip = stockTicksToNextFlip(detectedCycleTick, marketCycleLength, marketCycleDetected);
                const candidates = allStocks.map(stk => {
                    if(!Number.isFinite(stk.prob)||!Number.isFinite(stk.vol)||!(stk.ask_price>=stk.bid_price&&stk.bid_price>0)) return null;
                    if(stk.ownedShares() >= stk.maxShares) return null;
                    return {sym:stk.sym,prob:stk.prob,vol:stk.vol,uncertainty:pre4s?(stk.probStdDev||0):0,
                        ask:stk.ask_price,bid:stk.bid_price,maxShares:stk.maxShares,ownedShares:stk.ownedShares(),
                        positionValue:stk.positionValue(),horizon:ticksToFlip};
                }).filter(Boolean);
                const plan = stockPlanEntries(candidates, {maxHoldings,holdings,cash,diversification,commission,
                    margin:thresholdToBuy,horizon:ticksToFlip,disableShorts});
                for (const entry of plan.plans) {
                    if (cash <= 0) break;
                    const stk = allStocks.find(s => s.sym === entry.sym);
                    if (!stk || entry.shares <= 0) continue;
                    const spend = await doBuy(ns, stk, entry.shares, entry.spend + 1e-6);
                    if (spend > 0) cash -= spend;
                }
            }
        } catch (err) {
            await ns.write('tasks/stock-status.json',JSON.stringify({at:Date.now(),pid:ns.pid,state:'recovering',error:String(err)}),'w');
            log(ns, `WARNING: stockmaster.js Caught (and suppressed) an unexpected error in the main loop:\n` +
                (typeof err === 'string' ? err : err.message || JSON.stringify(err)), false, 'warning');
        }
        await waitForNextStockUpdate(ns);
    }
}

/** Ram-dodge getting updated player info. Note that this is the only async routine called in the main loop.
 * If latency or ram instability is an issue, you may wish to try uncommenting the direct request.
 * @param {NS} ns
 * @returns {Promise<Player>} */
async function getPlayerInfo(ns) {
    const player = await getNsDataThroughFile(ns, `ns.getPlayer()`);
    if(mock){mockCash??=player.money;player.money=mockCash;}
    return player;
}

function getTimeInBitnode() { return Date.now() - resetInfo.lastNodeReset; }

/* A sorting function to put stocks in the order we should prioritize investing in them */
let purchaseOrder = (a, b) => (Math.ceil(a.timeToCoverTheSpread()) - Math.ceil(b.timeToCoverTheSpread())) || (b.absReturn() - a.absReturn());

/** @param {NS} ns
 * Generic helper for dodging the hefty RAM requirements of stock functions by spawning a temporary script to collect info for us. */
async function getStockInfoDict(ns, stockFunction) {
    allStockSymbols ??= await getStockSymbols(ns);
    if (allStockSymbols == null) throw new Error(`No WSE API Access yet, this call to ns.stock.${stockFunction} is premature.`);
    return await getNsDataThroughFile(ns,
        `Object.fromEntries(ns.args.map(sym => [sym, ns.stock.${stockFunction}(sym)]))`,
        `/Temp/stock-${stockFunction}.txt`, allStockSymbols);
};

/** @param {NS} ns **/
async function initAllStocks(ns) {
    let dictMaxShares = await getStockInfoDict(ns, 'getMaxShares'); // Only need to get this once, it never changes
    return allStockSymbols.map(s => ({
        sym: s,
        maxShares: dictMaxShares[s], // Value never changes once retrieved
        expectedReturn: function () { // How much holdings are expected to appreciate (or depreciate) in the future
            // For estimated forecasts, use the toward-neutral Wilson bound without crossing the midpoint
            let normalizedProb = (this.prob - 0.5);
            let conservativeProb = normalizedProb < 0 ? Math.min(0, normalizedProb + this.probStdDev) : Math.max(0, normalizedProb - this.probStdDev);
            return this.vol * conservativeProb;
        },
        absReturn: function () { return Math.abs(this.expectedReturn()); }, // Appropriate to use when can just as well buy a short position as a long position
        bullish: function () { return this.prob > 0.5 },
        bearish: function () { return !this.bullish(); },
        ownedShares: function () { return this.sharesLong + this.sharesShort; },
        owned: function () { return this.ownedShares() > 0; },
        positionValueLong: function () { return this.sharesLong * this.bid_price; },
        positionValueShort: function () { return this.sharesShort * (2 * this.boughtPriceShort - this.ask_price); }, // Shorts work a bit weird
        positionValue: function () { return this.positionValueLong() + this.positionValueShort(); },
        // How many stock market ticks must occur at the current expected return before we regain the value lost by the spread between buy and sell prices.
        // This can be derived by taking the compound interest formula (future = current * (1 + expected_return) ^ n) and solving for n
        timeToCoverTheSpread: function () { return Math.log(this.ask_price / this.bid_price) / Math.log(1 + this.absReturn()); },
        // We should not buy this stock within this many ticks of a Market cycle, or we risk being forced to sell due to a probability inversion, and losing money due to the spread
        blackoutWindow: function () { return Math.ceil(this.timeToCoverTheSpread()); },
        // Pre-4s properties used for forecasting
        priceHistory: [],
        lastInversion: 0,
    }));
}

/** @param {NS} ns **/
async function refresh(ns, has4s, allStocks, myStocks) {
    let holdings = 0;

    // Dodge hefty RAM requirements by spawning a sequence of temporary scripts to collect info for us one function at a time
    const snapshot = await getNsDataThroughFile(ns,stockSnapshotExpression(has4s,mock),'/Temp/stock-snapshot.txt',allStockSymbols);
    const map = key => Object.fromEntries(allStockSymbols.map(sym=>[sym,snapshot[sym][key]]));
    const dictAskPrices=map('ask'),dictBidPrices=map('bid'),dictVolatilities=map('vol'),dictForecasts=map('prob'),dictPositions=map('position');
    if(pendingStockHistory!==null){
        const saved=restoreStockHistory(pendingStockHistory,{reset:resetInfo,settings:stockHistorySettings(),mock,has4s,quotes:snapshot,pid:ns.pid,processes:[...ns.ps('home'),...(()=>{try{ns.disableLog?.('scan');return ns.scan('home').filter(h=>h.startsWith('cloud-run')).flatMap(h=>ns.ps(h));}catch{return [];}})()]});
        pendingStockHistory=null;historyRestoration={restored:!!saved.state,reason:saved.reason,at:Date.now()};
        if(saved.state){
            const state=saved.state;
            lastTick=state.lastTick;marketCycleDetected=state.marketCycleDetected;detectedCycleTick=state.detectedCycleTick;inversionAgreementThreshold=state.inversionAgreementThreshold;
            cycleState={ticksSinceBoundary:detectedCycleTick,boundaryDetected:marketCycleDetected};cycleReevaluateTicks=0;
            for(const stock of allStocks){const old=state.stocks[stock.sym];
                Object.assign(stock,{ask_price:old.ask,bid_price:old.bid,priceHistory:old.priceHistory,lastInversion:old.lastInversion,
                    lastTickProbability:old.lastTickProbability,prob:old.prob,probStdDev:old.probStdDev,vol:old.vol,
                    nearTermForecast:old.nearTermForecast,longTermForecast:old.longTermForecast,ticksHeld:old.ticksHeld});
            }
        }
    }
    const ticked = allStocks.some(stk => stk.ask_price != dictAskPrices[stk.sym] || stk.bid_price != dictBidPrices[stk.sym]); // If any price has changed since our last update, the stock market has "ticked"

    if (ticked) {
        if (Date.now() - lastTick < expectedTickTime - sleepInterval) {
            if (Date.now() - lastTick < catchUpTickTime - sleepInterval) {
                let changedPrices = allStocks.filter(stk => stk.ask_price != dictAskPrices[stk.sym] || stk.bid_price != dictBidPrices[stk.sym]);
                rapidTickStreak++;
                const repeated=rapidTickStreak>=5&&Date.now()-lastRapidTickWarningAt>=60000;
                if(repeated)lastRapidTickWarningAt=Date.now();
                log(ns, `${repeated?'WARNING':'INFO'}: Detected a stock market tick after only ${formatDuration(Date.now() - lastTick)}, but expected ~${formatDuration(expectedTickTime)}. ` +
                    (changedPrices.length >= 33 ? '(All stocks updated)' : `The following ${changedPrices.length} stock prices changed: ${changedPrices.map(stk =>
                        `${stk.sym} ${formatMoney(stk.ask_price)} -> ${formatMoney(dictAskPrices[stk.sym])}`).join(", ")}`), false, repeated?'warning':null);
            } else {
                rapidTickStreak=0;
                log(ns, `INFO: Detected a rapid stock market tick (${formatDuration(Date.now() - lastTick)}), likely to make up for lag / offline time.`);
            }
        } else rapidTickStreak=0;
        lastTick = Date.now()
    }

    myStocks.length = 0;
    for (const stk of allStocks) {
        const sym = stk.sym;
        stk.ask_price = dictAskPrices[sym]; // The amount we would pay if we bought the stock (higher than 'price')
        stk.bid_price = dictBidPrices[sym]; // The amount we would recieve if we sold the stock (lower than 'price')
        stk.spread = stk.ask_price - stk.bid_price;
        stk.spread_pct = stk.spread / stk.ask_price; // The percentage of value we lose just by buying the stock
        stk.price = (stk.ask_price + stk.bid_price) / 2; // = ns.stock.getPrice(sym);
        stk.vol = has4s ? dictVolatilities[sym] : stk.vol;
        stk.prob = has4s ? dictForecasts[sym] : stk.prob;
        stk.probStdDev = has4s ? 0 : stk.probStdDev; // Standard deviation around the est. probability
        // Update our current portfolio of owned stock
        let [priorLong, priorShort] = [stk.sharesLong, stk.sharesShort];
        stk.position = mock ? null : dictPositions[sym];
        stk.sharesLong = mock ? (stk.sharesLong || 0) : stk.position[0];
        stk.boughtPrice = mock ? (stk.boughtPrice || 0) : stk.position[1];
        stk.sharesShort = mock ? (stk.sharesShort || 0) : stk.position[2];
        stk.boughtPriceShort = mock ? (stk.boughtPriceShort || 0) : stk.position[3];
        holdings += stk.positionValue();
        if (stk.owned()) myStocks.push(stk); else {stk.ticksHeld = 0;stk.exitDecision=null;}
        if (ticked) // Increment ticksHeld, or reset it if we have no position in this stock or reversed our position last tick.
            stk.ticksHeld = !stk.owned() || (priorLong > 0 && stk.sharesLong == 0) || (priorShort > 0 && stk.sharesShort == 0) ? 0 : 1 + (stk.ticksHeld || 0);
    }
    if (ticked) await updateForecast(ns, allStocks, has4s); // Logic below only required on market tick
    await ns.write('/Temp/stock-probabilities.txt',JSON.stringify(stockManipulationSnapshot(allStocks,ns.pid,resetInfo,mock)),'w');
    if(Date.now()-lastHistorySaveAt>=1000){
        await ns.write(stockHistoryFile(),JSON.stringify(stockHistoryCheckpoint(allStocks,{pid:ns.pid,reset:resetInfo,settings:stockHistorySettings(),mock,has4s,lastTick,marketCycleDetected,detectedCycleTick,inversionAgreementThreshold})),'w');
        lastHistorySaveAt=Date.now();
    }
    await ns.write(stockSignalFile, JSON.stringify(stockPromotionSignals(allStocks, has4s && !mock)), 'w');
    return holdings;
}

// Historical probability can be inferred from the number of times the stock was recently observed increasing over the total number of observations
const forecast = stockHistoryForecast;
// An "inversion" can be detected if two probabilities are far enough apart and are within "tolerance" of p1 being equal to 1-p2
const tol2 = inversionDetectionTolerance / 2;
const detectInversion = (p1, p2) => ((p1 >= 0.5 + tol2) && (p2 <= 0.5 - tol2) && p2 <= (1 - p1) + inversionDetectionTolerance)
        /* Reverse Condition: */ || ((p1 <= 0.5 - tol2) && (p2 >= 0.5 + tol2) && p2 >= (1 - p1) - inversionDetectionTolerance);

/** @param {NS} ns **/
async function updateForecast(ns, allStocks, has4s) {
    const currentHistory = allStocks[0].priceHistory.length;
    const prepSummary = showMarketSummary || mock || (!has4s && (currentHistory < minTickHistory || allStocks.filter(stk => stk.owned()).length == 0)); // Decide whether to display the market summary table.
    const inversionsDetected = []; // Keep track of individual stocks whose probability has inverted (45% chance of happening each "cycle")
    const quickObservations = [];
    detectedCycleTick = (detectedCycleTick + 1) % marketCycleLength; // Keep track of stock market cycle (which occurs every 75 ticks)
    if (cycleReevaluateTicks > 0) cycleReevaluateTicks--;
    for (const stk of allStocks) {
        stk.priceHistory.unshift(stk.price);
        if (stk.priceHistory.length > maxTickHistory) // Limit the rolling window size
            stk.priceHistory.splice(maxTickHistory, 1);
        // Volatility is easy - the largest observed % movement in a single tick
        if (!has4s) stk.vol = stk.priceHistory.reduce((max, price, idx) => Math.max(max, idx == 0 ? 0 : Math.abs(stk.priceHistory[idx - 1] - price) / price), 0);
        const previousProb = Number.isFinite(stk.lastTickProbability) ? stk.lastTickProbability : stk.prob;
        if (!has4s) {
            const fastForecast = stockDecayedForecast(stk.priceHistory, stockFastHalfLife);
            const slowForecast = stockDecayedForecast(stk.priceHistory, stockDecayHalfLife);
            stk.nearTermForecast = fastForecast;
            const reversal = Number.isFinite(slowForecast) && Math.abs(slowForecast-.5) >= .04 && Math.abs(fastForecast-.5) >= .04 && (slowForecast > .5) !== (fastForecast > .5);
            stk.possibleInversionDetected = reversal;
            if (reversal) inversionsDetected.push(stk);
            quickObservations.push({previousProb:slowForecast, fastProb:fastForecast, minEdge:.04, reversalMargin:.04});
        } else {
            // With 4S, the native forecast is authoritative; only keep a near-term window for display.
            stk.nearTermForecast = forecast(stk.priceHistory.slice(0, nearTermForecastWindowLength));
            stk.possibleInversionDetected = detectInversion(stk.prob, stk.lastTickProbability || stk.prob);
            if (stk.possibleInversionDetected) inversionsDetected.push(stk);
        }
    }
    let summary = "";
    if (!has4s) {
        const step = stockCycleStep(cycleState, quickObservations, {cycleLength:marketCycleLength, threshold:.2, minReversals:4, detectionLag:nearTermForecastWindowLength});
        const canDetectBoundary = !marketCycleDetected || step.ticksSinceBoundary >= marketCycleLength - Math.max(15, nearTermForecastWindowLength * 2) || cycleState.ticksSinceBoundary >= marketCycleLength - Math.max(15, nearTermForecastWindowLength * 2);
        cycleState = {...step, boundaryDetected: step.boundaryDetected && canDetectBoundary};
        if (inversionsDetected.length > 0) summary += `${inversionsDetected.length} Stocks appear to be reversing their outlook: ${inversionsDetected.map(s => s.sym).join(', ')} (threshold: ${step.needed})\n`;
        if (cycleState.boundaryDetected && (currentHistory >= minTickHistory || marketCycleDetected)) { // Cycle boundary detected from aggregate reversals
            marketCycleDetected = true;
            detectedCycleTick = Math.max(0, Math.min(marketCycleLength - 1, nearTermForecastWindowLength));
            inversionAgreementThreshold = stockCycleAgreement(inversionAgreementThreshold, Math.max(inversionAgreementThreshold, step.reversals));
            cycleReevaluateTicks = Math.max(1, Math.floor(stockFastHalfLife));
            log(ns, `Detected stock market cycle boundary (${step.reversals} reversals >= ${step.needed}); re-evaluating forecasts with a faster window.`);
        }
    } else if (inversionsDetected.length > 0) {
        summary += `${inversionsDetected.length} Stocks appear to be reversing their outlook: ${inversionsDetected.map(s => s.sym).join(', ')} (threshold: ${inversionAgreementThreshold})\n`;
        if (inversionsDetected.length >= inversionAgreementThreshold) { // We believe we have detected the stock market cycle!
            const newPredictedCycleTick = 0;
            if (detectedCycleTick != newPredictedCycleTick)
                log(ns, `Threshold for changing predicted market cycle met (${inversionsDetected.length} >= ${inversionAgreementThreshold}). ` +
                    `Changing current market tick from ${detectedCycleTick} to ${newPredictedCycleTick}.`);
            marketCycleDetected = true;
            detectedCycleTick = newPredictedCycleTick;
            inversionAgreementThreshold = stockCycleAgreement(inversionAgreementThreshold, inversionsDetected.length);
        }
    }
    // Act on any inversions (if trusted), compute the probability, and prepare the stock summary
    for (const stk of allStocks) {
        let probWindowLength;
        if (!has4s) {
            // Re-evaluate quickly right after a detected cycle boundary or a per-stock reversal.
            const fast = cycleState.boundaryDetected || cycleReevaluateTicks > 0;
            const halfLife = fast ? stockFastHalfLife : stockDecayHalfLife;
            const estimate = stockEstimateForecast(stk.priceHistory, {halfLife, fastHalfLife:stockFastHalfLife});
            stk.longTermForecast = estimate.prob;
            stk.prob = estimate.prob;
            stk.nearTermForecast = estimate.nearTermForecast;
            stk.decayedForecast = estimate.prob;
            probWindowLength = Math.max(1, Math.round(estimate.samples));
            // Keep lastInversion as a monotonic phase/checkpoint field without gating probability on stale history.
            if (stk.possibleInversionDetected && (detectedCycleTick >= nearTermForecastWindowLength / 2) && (detectedCycleTick <= nearTermForecastWindowLength + inversionLagTolerance))
                stk.lastInversion = detectedCycleTick;
            else
                stk.lastInversion++;
            if (!has4s) {
                stk.probStdDev = stockForecastUncertainty(stk.prob, probWindowLength);
            }
            stk.lastTickProbability = stk.prob;
        } else {
            if (stk.possibleInversionDetected && (has4s && detectedCycleTick == 0))
                stk.lastInversion = detectedCycleTick;
            else
                stk.lastInversion++;
            probWindowLength = Math.min(longTermForecastWindowLength, stk.lastInversion);
            stk.longTermForecast = forecast(stk.priceHistory.slice(0, probWindowLength));
            stk.lastTickProbability = stk.prob;
        }
        const signalStrength = 1 + (stk.bullish() ? (stk.nearTermForecast > stk.prob ? 1 : 0) + (stk.prob > 0.8 ? 1 : 0) : (stk.nearTermForecast < stk.prob ? 1 : 0) + (stk.prob < 0.2 ? 1 : 0));
        if (prepSummary) { // Example: AERO  ++   Prob: 54% (t51: 54%, t10: 67%) tLast⇄:190 Vol:0.640% ER: 2.778BP Spread:1.784% ttProfit: 65 Pos: 14.7M long  (held 189 ticks)
            stk.debugLog = `${stk.sym.padEnd(5, ' ')} ${(stk.bullish() ? '+' : '-').repeat(signalStrength).padEnd(3)} ` +
                `Prob:${(stk.prob * 100).toFixed(0).padStart(3)}% (t${probWindowLength.toFixed(0).padStart(2)}:${(stk.longTermForecast * 100).toFixed(0).padStart(3)}%, ` +
                `t${Math.min(stk.priceHistory.length, nearTermForecastWindowLength).toFixed(0).padStart(2)}:${(stk.nearTermForecast * 100).toFixed(0).padStart(3)}%) ` +
                `tLast⇄:${(stk.lastInversion + 1).toFixed(0).padStart(3)} Vol:${(stk.vol * 100).toFixed(2)}% ER:${formatBP(stk.expectedReturn()).padStart(8)} ` +
                `Spread:${(stk.spread_pct * 100).toFixed(2)}% ttProfit:${stk.blackoutWindow().toFixed(0).padStart(3)}`;
            if (stk.owned()) stk.debugLog += ` Pos: ${formatNumberShort(stk.ownedShares(), 3, 1)} (${stk.ownedShares() == stk.maxShares ? 'max' :
                ((100 * stk.ownedShares() / stk.maxShares).toFixed(0).padStart(2) + '%')}) ${stk.sharesLong > 0 ? 'long ' : 'short '} (held ${stk.ticksHeld} ticks)`;
            if (stk.possibleInversionDetected) stk.debugLog += ' ⇄⇄⇄';
        }
    }
    // Print a summary of stocks as of this most recent tick (if enabled)
    if (prepSummary) {
        summary += `Market day ${detectedCycleTick + 1}${marketCycleDetected ? '' : '?'} of ${marketCycleLength} (${marketCycleDetected ? (100 * inversionAgreementThreshold / 19).toPrecision(2) : '0'}% certain) ` +
            `Current Stock Summary and Pre-4S Forecasts (by best payoff-time):\n` + allStocks.sort(purchaseOrder).map(s => s.debugLog).join("\n")
        if (showMarketSummary) await updateForecastFile(ns, summary); else log(ns, summary);
    }
}

// Helpers to display the stock market summary in a separate window.
let summaryFile = '/Temp/stockmarket-summary.txt';
let updateForecastFile = async (ns, summary) => await ns.write(summaryFile, summary, 'w');
let launchSummaryTail = async ns => {
    let summaryTailScript = summaryFile.replace('.txt', '-tail.js');
    if (await getNsDataThroughFile(ns, `ns.scriptRunning('${summaryTailScript}', ns.getHostname())`, '/Temp/stockmarket-summary-is-running.txt'))
        return;
    //await getNsDataThroughFile(ns, `ns.scriptKill('${summaryTailScript}', ns.getHostname())`, summaryTailScript.replace('.js', '-kill.js')); // Only needed if we're changing the script below
    await runCommand(ns, `ns.disableLog('sleep'); tail(ns); let lastRead = '';
        while (true) {
            let read = ns.read('${summaryFile}');
            if (lastRead != read) ns.print(lastRead = read);
            await ns.sleep(1000);
        }`, summaryTailScript);
}

// Each receipt records actual filled shares and synchronous cash movement.
async function transactStock(ns,sym,count,action,liquidating=false,budget=Number.MAX_VALUE){
 return await getNsDataThroughFile(ns,`(${stockTradeReceipt.toString()})({getPosition:(...a)=>ns.stock.getPosition(...a),getMaxShares:(...a)=>ns.stock.getMaxShares(...a),getPurchaseCost:(...a)=>ns.stock.getPurchaseCost(...a),has4SDataTixApi:()=>ns.stock.has4SDataTixApi(),getForecast:(...a)=>ns.stock.getForecast(...a),${action}:(...a)=>ns.stock.${action}(...a)},()=>ns.getPlayer().money,ns.args[0],ns.args[1],"${action}",Math.max((${stockReserve.toString()})(ns.args[4],ns.read("reserve.txt")),(${augmentationCashReserve.toString()})(ns)),()=>(${stockControlAllowed.toString()})(ns,ns.args[2],ns.args[3])&&(${action.startsWith('buy')?'('+achievementActionAllowed.toString()+')(ns,"stockInvesting")':'true'}),100000,ns.args[5])`,null,[sym,count,ns.pid,liquidating,options?.reserve??'__default__',budget]);
}
async function doBuy(ns,stk,count,budget=Number.MAX_VALUE){
 if(!achievementActionAllowed(ns,'stockInvesting')||isScriptPaused(ns,ns.getScriptName()))return 0;
 const long=stk.bullish(),expected=long?stk.ask_price:stk.bid_price,owned=stk.owned();
 const r=mock?{price:expected,shares:count,cash:count*expected+commission}:await transactStock(ns,stk.sym,count,long?'buyStock':'buyShort',false,budget);
 if(mock&&r.cash>Math.min(budget,mockCash-Math.max(stockReserve(options.reserve,ns.read("reserve.txt")),augmentationCashReserve(ns))))return 0;
 if(!r.shares){log(ns,'Purchase deferred or rejected: '+stk.sym);return 0;}
 if(mock)mockCash-=r.cash;
 if(owned)totalProfit-=commission;
 if(long){stk.boughtPrice=((stk.boughtPrice||0)*stk.sharesLong+r.price*r.shares)/(stk.sharesLong+r.shares);stk.sharesLong+=r.shares;}
 else{stk.boughtPriceShort=((stk.boughtPriceShort||0)*stk.sharesShort+r.price*r.shares)/(stk.sharesShort+r.shares);stk.sharesShort+=r.shares;}
 log(ns,`Bought ${r.shares} ${stk.sym} ${long?'long':'short'} shares for ${formatMoney(r.cash)}`,noisy);
 return r.cash;
}
async function doSellAll(ns,stk){
 const long=stk.sharesLong>0,count=long?stk.sharesLong:stk.sharesShort,entry=long?stk.boughtPrice:stk.boughtPriceShort,expected=long?stk.bid_price:stk.ask_price;
 const r=mock?{price:expected,shares:count,cash:count*(long?expected:2*entry-expected)-commission,entry}:await transactStock(ns,stk.sym,count,long?'sellStock':'sellShort');
 if(!r.shares){log(ns,'Sale deferred or rejected: '+stk.sym);return 0;}
 if(mock)mockCash+=r.cash;
 const profit=r.cash-r.shares*r.entry-commission;
 totalProfit+=profit;if(long)stk.sharesLong-=r.shares;else stk.sharesShort-=r.shares;
 log(ns,`Sold ${r.shares} ${stk.sym} ${long?'long':'short'} shares: cash ${formatMoney(r.cash)}, profit ${formatMoney(profit)}`,noisy);
 return r.cash;
}

let formatBP = fraction => formatNumberShort(fraction * 100 * 100, 3, 2) + " BP";

/** Log / tprint / toast helper.
 * @param {NS} ns */
let log = (ns, message, tprint = false, toastStyle = "") => {
    if (message == lastLog) return;
    ns.print(message);
    if (tprint) ns.tprint(message);
    if (toastStyle) ns.toast(message, toastStyle);
    return lastLog = message;
}

function doStatusUpdate(ns, stocks, myStocks, hudElement = null) {
    let maxReturnBP = 10000 * Math.max(...myStocks.map(s => s.absReturn())); // The largest return (in basis points) in our portfolio
    let minReturnBP = 10000 * Math.min(...myStocks.map(s => s.absReturn())); // The smallest return (in basis points) in our portfolio
    let est_holdings_cost = myStocks.reduce((sum, stk) => sum + (stk.owned() ? commission : 0) +
        stk.sharesLong * stk.boughtPrice + stk.sharesShort * stk.boughtPriceShort, 0);
    let liquidation_value = myStocks.reduce((sum, stk) => sum - (stk.owned() ? commission : 0) + stk.positionValue(), 0);
    let status = `Long ${myStocks.filter(s => s.sharesLong > 0).length}, Short ${myStocks.filter(s => s.sharesShort > 0).length} of ${stocks.length} stocks ` +
        (myStocks.length == 0 ? '' : `(ER ${minReturnBP.toFixed(1)}-${maxReturnBP.toFixed(1)} BP) `) +
        `Profit: ${formatMoney(totalProfit, 3)} Holdings: ${formatMoney(liquidation_value, 3)} (Cost: ${formatMoney(est_holdings_cost, 3)}) ` +
        `Net: ${formatMoney(totalProfit + liquidation_value - est_holdings_cost, 3)}`
    log(ns, status);
    if (hudElement) hudElement.innerText = formatMoney(liquidation_value, 6, 3);
}

/** @param {NS} ns **/
async function liquidate(ns,explicit=false) {
    allStockSymbols ??= await getStockSymbols(ns);
    if (allStockSymbols == null) return; // Nothing to liquidate, no API Access
    let totalStocks=0,totalSharesLong=0,totalSharesShort=0,totalRevenue=0,failed=0;
    const positions=await getStockInfoDict(ns,'getPosition');
    for(const sym of allStockSymbols){
      const [long,,short]=positions[sym];if(!long&&!short)continue;totalStocks++;
      for(const [count,action]of [[long,'sellStock'],[short,'sellShort']])if(count){const r=await transactStock(ns,sym,count,action,explicit);if(r.shares<count)failed++;if(!r.shares)continue;totalRevenue+=r.cash;if(action==='sellStock')totalSharesLong+=r.shares;else totalSharesShort+=r.shares;}
    }
    log(ns,`Liquidated ${totalSharesLong} long and ${totalSharesShort} short shares in ${totalStocks} stocks; cash ${formatMoney(totalRevenue)}; failed positions ${failed}`,explicit||failed>0,failed?'warning':'success');
    return failed===0;
}

/** @param {NS} ns **/
/** @param {Player} playerStats **/
async function tryGet4SApi(ns, playerStats, budget) {
    if(resetInfo?.bitNodeOptions?.disable4SData||!achievementActionAllowed(ns,"fourSigma"))return false;
    if (await checkAccess(ns, 'has4SDataTixApi')) return false; // No portfolio/cash refresh needed when access was already present
    const cost4sData = 1E9 * bitNodeMults.FourSigmaMarketDataCost;
    const cost4sApi = 25E9 * bitNodeMults.FourSigmaMarketDataApiCost;
    const has4S = await checkAccess(ns, 'has4SData');
    const totalCost = (has4S ? 0 : cost4sData) + cost4sApi;
    // Liquidate shares if it would allow us to afford 4S API data
    if (totalCost > budget) /* Need to reserve some money to invest */
        return false;
    let changed=false;
    if (playerStats.money < totalCost+Math.max(stockReserve(options['reserve'],ns.read('reserve.txt')),augmentationCashReserve(ns))) {
        changed=true;
        if(!await liquidate(ns)){await ns.sleep(sleepInterval);return true;}
    }
    if (!has4S) {
        if (await tryBuy(ns, 'purchase4SMarketData',cost4sData)) {
            changed=true;
            log(ns, `SUCCESS: Purchased 4SMarketData for ${formatMoney(cost4sData)} ` +
                `(At ${formatDuration(getTimeInBitnode())} into BitNode)`, true, 'success');
        } else
            log(ns, 'ERROR attempting to purchase 4SMarketData!', false, 'error');
    }
    if (await tryBuy(ns, 'purchase4SMarketDataTixApi',cost4sApi)) {
        log(ns, `SUCCESS: Purchased 4SMarketDataTixApi for ${formatMoney(cost4sApi)} ` +
            `(At ${formatDuration(getTimeInBitnode())} into BitNode)`, true, 'success');
        return true;
    } else {
        log(ns, 'ERROR attempting to purchase 4SMarketDataTixApi!', false, 'error');
    }
    return changed;
}

/** @param {NS} ns
 * @param {"hasWseAccount"|"hasTixApiAccess"|"has4SData"|"has4SDataTixApi"} stockFn
 * Helper to check for one of the stock access functions */
async function checkAccess(ns, stockFn) {
    return await getNsDataThroughFile(ns, `ns.stock.${stockFn}()`)
}

/** @param {NS} ns
 * @param {"purchaseWseAccount"|"purchaseTixApi"|"purchase4SMarketData"|"purchase4SMarketDataTixApi"} stockFn
 * Helper to try and buy a stock access. Yes, the code is the same as above, but I wanted to be explicit. */
async function tryBuy(ns, stockFn,cost) {
    return await getNsDataThroughFile(ns, `(${stockControlAllowed.toString()})(ns,ns.args[0])&&(${achievementActionAllowed.toString()})(ns,ns.args[3])&&ns.getPlayer().money>=ns.args[1]+Math.max((${stockReserve.toString()})(ns.args[2],ns.read('reserve.txt')),(${augmentationCashReserve.toString()})(ns))?ns.stock.${stockFn}():false`,null,[ns.pid,cost,options['reserve']??'__default__',stockFn.includes('4S')?'fourSigma':'stockInvesting']);
}

/** @param {NS} ns
 * @param {number} budget - The amount we are willing to spend on WSE and API access
 * Tries to purchase access to the stock market **/
async function tryGetStockMarketAccess(ns, budget) {
    if (await checkAccess(ns, 'hasTixApiAccess')) return true; // Already have access
    const costWseAccount = 200E6;
    const costTixApi = 5E9;
    const hasWSE = await checkAccess(ns, 'hasWseAccount');
    const totalCost = (hasWSE ? 0 : costWseAccount) + costTixApi;
    if (totalCost > budget) return false;
    if (!hasWSE) {
        if (await tryBuy(ns, 'purchaseWseAccount',costWseAccount))
            log(ns, `SUCCESS: Purchased a WSE (stockmarket) account for ${formatMoney(costWseAccount)} ` +
                `(At ${formatDuration(getTimeInBitnode())} into BitNode)`, true, 'success');
        else
            log(ns, 'ERROR attempting to purchase WSE account!', false, 'error');
    }
    if (await tryBuy(ns, 'purchaseTixApi',costTixApi)) {
        log(ns, `SUCCESS: Purchased Tix (stockmarket) Api access for ${formatMoney(costTixApi)} ` +
            `(At ${formatDuration(getTimeInBitnode())} into BitNode)`, true, 'success');
        return true;
    } else
        log(ns, 'ERROR attempting to purchase Tix Api!', false, 'error');
    return false;
}

function initializeHud() {
    const d=globalThis['document'];if(!d)return null;
    let htmlDisplay = d.getElementById("stock-display-1");
    if (htmlDisplay !== null) return htmlDisplay;
    // Get the custom display elements in HUD.
    const hook=d.getElementById('overview-extra-hook-0');if(!hook?.parentElement?.parentElement)return null;
    let customElements=hook.parentElement.parentElement;
    // Make a clone of the hook for extra hud elements, and move it up under money
    let stockValueTracker = customElements.cloneNode(true);
    // Remove any nested elements created by stats.js
    stockValueTracker.querySelectorAll("p > p").forEach(el => el.parentElement.removeChild(el));
    // Change ids since duplicate id's are invalid
    stockValueTracker.querySelectorAll("p").forEach((el, i) => el.id = "stock-display-" + i);
    // Get out output element
    htmlDisplay = stockValueTracker.querySelector("#stock-display-1");
    // Display label and default value
    stockValueTracker.querySelectorAll("p")[0].innerText = "Stock";
    htmlDisplay.innerText = "$0.000 "
    // Insert our element right after Money
    customElements.parentElement.insertBefore(stockValueTracker, customElements.parentElement.childNodes[2]);
    return htmlDisplay;
}
