import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as stockPolicy from '../stock-policy.js';

// Port of bitburner 3.1.0 StockMarket.ts / Stock.ts tick process.
// Each entry mirrors InitStockMetadata.ts ranges: [b, otlkMag, marketCap, priceMin, priceMax, mvMin, mvMax, mvDiv, spreadMin, spreadMax, spreadDiv, txMin, txMax].
const STOCK_META = [
 [true,19,2.4e12,17000,28000,40,50,100,1,5,10,30000,90000],
 [true,19,2.4e12,24000,34000,40,50,100,1,5,10,30000,90000],
 [true,13,1.6e12,12000,25000,70,80,100,1,6,10,30000,90000],
 [true,12,1.5e12,10000,25000,65,75,100,1,5,10,30000,90000],
 [true,12,1.8e12,32000,43000,60,70,100,1,6,10,30000,90000],
 [true,17,2.0e12,50000,80000,100,110,100,1,10,10,30000,90000],
 [true,10,1.9e12,16000,28000,75,85,100,1,7,10,30000,90000],
 [true,16,2.0e12,29000,36000,120,130,100,1,10,10,30000,90000],
 [true,7,1.2e12,20000,25000,80,90,100,2,10,10,36000,108000],
 [true,10,9e11,6000,19000,60,70,100,2,10,10,36000,108000],
 [true,9,8.25e11,10000,18000,55,65,100,2,10,10,36000,108000],
 [true,7,1.0e12,8000,14000,70,80,100,2,10,10,36000,108000],
 [true,7.5,8e11,12000,24000,60,70,100,3,10,10,36000,108000],
 [true,10,9e11,16000,29000,50,60,100,2,10,10,36000,108000],
 [true,6,6.4e11,8000,17000,55,65,100,3,10,10,42000,126000],
 [true,4.5,6e11,6000,15000,65,75,100,4,11,10,42000,126000],
 [true,8.5,7.05e11,14000,28000,70,80,100,4,12,10,42000,126000],
 [true,10.5,6.95e11,12000,30000,55,65,100,4,10,10,42000,126000],
 [true,5,6e11,15000,27000,70,80,100,4,11,10,42000,126000],
 [true,1.5,4.5e11,4000,8500,240,260,100,5,12,10,12000,54000],
 [true,6,3e11,4500,8000,115,135,100,5,12,10,36000,108000],
 [true,1,1.8e11,2000,7000,50,70,100,3,10,10,60000,126000],
 [true,10,2.4e11,4000,8500,175,205,100,5,16,10,30000,90000],
 [true,3,2e11,3000,8000,150,170,100,5,12,10,15000,90000],
 [true,4,1.85e11,1000,6000,80,100,100,4,12,10,60000,126000],
 [true,1,5.8e10,1000,5000,200,400,100,5,20,10,18000,54000],
 [true,0.5,6e10,1000,8000,90,110,100,4,13,10,30000,90000],
 [false,1,4.5e10,500,4500,70,80,100,6,10,10,60000,180000],
 [true,1,4.2e10,250,1500,200,350,100,6,14,10,15000,52000],
];
const COMMISSION = 100000;
const TICK_MS = 6000;

function mulberry32(seed) {
 let a = seed >>> 0;
 return () => {
  a |= 0; a = (a + 0x6D2B79F5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
 };
}
const uniformInt = (rng,min,max) => Math.floor(rng()*(Math.floor(max)-Math.ceil(min)+1))+Math.ceil(min);
const rangeValue = (rng,min,max,divisor) => uniformInt(rng,min,max)/(divisor||1);

function cycleForecast(stock, changeAmt, rng) {
 const absolute = stock.b ? 50 + stock.otlkMag : 50 - stock.otlkMag;
 const increaseChance = (50 + Math.min(Math.max(stock.otlkMagForecast - absolute, -45), 45)) / 100;
 if (rng() < increaseChance) {
  if (stock.b) stock.otlkMag += changeAmt; else stock.otlkMag -= changeAmt;
 } else if (stock.b) stock.otlkMag -= changeAmt; else stock.otlkMag += changeAmt;
 if (stock.otlkMag < 0) { stock.otlkMag *= -1; stock.b = !stock.b; }
 stock.otlkMag = Math.min(stock.otlkMag, 50);
}
function cycleForecastForecast(stock, changeAmt, rng) {
 const next = stock.otlkMagForecast + (rng() < 0.5 ? changeAmt : -changeAmt);
 stock.otlkMagForecast = Math.min(100, Math.max(0, next));
}
function gameTick(market, rng) {
 market.ticksUntilCycle--;
 if (market.ticksUntilCycle <= 0) {
  for (const stock of market.stocks) {
   if (rng() < 0.45) { stock.b = !stock.b; stock.otlkMagForecast = 100 - stock.otlkMagForecast; }
  }
  market.ticksUntilCycle = 75;
 }
 const v = rng();
 for (const stock of market.stocks) {
  let av = (v * stock.mv) / 100;
  if (Number.isNaN(av)) av = 0.02;
  let chc = 50;
  if (stock.b) chc = (chc + stock.otlkMag) / 100; else chc = (chc - stock.otlkMag) / 100;
  if (stock.price >= stock.cap) { chc = 0.1; stock.b = false; }
  if (Number.isNaN(chc)) chc = 0.5;
  const c = rng();
  if (c < chc) stock.price *= 1 + av; else stock.price /= 1 + av;
  let otlkChange = stock.otlkMag * av;
  if (stock.otlkMag < 5) { if (stock.otlkMag <= 1) otlkChange = 1; else otlkChange *= 10; }
  cycleForecast(stock, otlkChange, rng);
  cycleForecastForecast(stock, otlkChange / 2, rng);
  stock.shareTxUntilMovement = Math.min(stock.shareTxUntilMovement + 10, stock.shareTxForMovement);
 }
 market.tick++;
}

function askPrice(stock) { return stock.price * (1 + stock.spreadPerc / 100); }
function bidPrice(stock) { return stock.price * (1 - stock.spreadPerc / 100); }

function createRun(seed, initialCash = 1e8) {
 const rng = mulberry32(seed);
 const stocks = STOCK_META.map((m, i) => {
  const [b, otlkMag, marketCap, pmin, pmax, mvMin, mvMax, mvDiv, spMin, spMax, spDiv, txMin, txMax] = m;
  const price = rangeValue(rng, pmin, pmax);
  const mv = rangeValue(rng, mvMin, mvMax, mvDiv);
  const spreadPerc = rangeValue(rng, spMin, spMax, spDiv);
  const cap = uniformInt(rng, price * 1e3, price * 25e3);
  const shareTxForMovement = rangeValue(rng, txMin, txMax);
  const totalShares = Math.round((marketCap / price) / 1e5) * 1e5;
  const maxShares = Math.round((totalShares * 0.2) / 1e5) * 1e5;
  return {
   sym: 'S' + String(i).padStart(2, '0'), b, price, cap, otlkMag, otlkMagForecast: b ? 50 + otlkMag : 50 - otlkMag,
   mv, spreadPerc, shareTxForMovement, shareTxUntilMovement: shareTxForMovement, maxShares,
   sharesLong: 0, avgLong: 0, sharesShort: 0, avgShort: 0,
   priceHistory: [], lastInversion: 0, lastTickProbability: 0.5, prob: 0.5, probStdDev: 1, vol: 0,
   nearTermForecast: 0.5, longTermForecast: 0.5, ticksHeld: 0, exitDecision: null,
  };
 });
 const market = {stocks, ticksUntilCycle: uniformInt(rng, 1, 75), tick: 0};
 const state = {market, rng, cash: initialCash, initialCash, tradedNotional: 0, trades: 0,
  marketCycleDetected: false, detectedCycleTick: 0, inversionAgreementThreshold: 6,
  cycleState: {ticksSinceBoundary: 0, boundaryDetected: false}, cycleReevaluateTicks: 0};
 state.ask = askPrice; state.bid = bidPrice;
 return state;
}

function influenceForecast(stock, change) {
 if (stock.otlkMag > 5) stock.otlkMag = Math.max(5, stock.otlkMag - change);
}
function influenceForecastForecast(stock, change) {
 if (stock.otlkMagForecast > 50) stock.otlkMagForecast = Math.max(50, stock.otlkMagForecast - change);
 else if (stock.otlkMagForecast < 50) stock.otlkMagForecast = Math.min(50, stock.otlkMagForecast + change);
}
function processTransactionForecastMovement(stock, shares) {
 if (!(shares > 0)) return;
 const firstShares = stock.shareTxUntilMovement;
 if (shares <= firstShares) {
  stock.shareTxUntilMovement -= shares;
  if (stock.shareTxUntilMovement <= 0) {
   stock.shareTxUntilMovement = stock.shareTxForMovement;
   influenceForecast(stock, 0.006);
   influenceForecastForecast(stock, 0.006 * (stock.mv / 100));
  }
  return;
 }
 const remainingShares = shares - firstShares;
 let numIterations = 1 + Math.ceil(remainingShares / stock.shareTxForMovement);
 stock.shareTxUntilMovement = stock.shareTxForMovement - ((shares - stock.shareTxUntilMovement) % stock.shareTxForMovement);
 if (stock.shareTxUntilMovement === stock.shareTxForMovement || stock.shareTxUntilMovement <= 0) {
  ++numIterations; stock.shareTxUntilMovement = stock.shareTxForMovement;
 }
 const forecastChange = 0.006 * (numIterations - 1);
 influenceForecast(stock, forecastChange);
 influenceForecastForecast(stock, forecastChange * (stock.mv / 100));
}
function owned(stock) { return stock.sharesLong + stock.sharesShort; }
function positionValue(stock) {
 return stock.sharesLong * bidPrice(stock) + stock.sharesShort * (2 * stock.avgShort - askPrice(stock));
}
function holdingsValue(state) { return state.market.stocks.reduce((s, x) => s + positionValue(x), 0); }
function equity(state) { return state.cash + holdingsValue(state); }

function buyShares(state, stock, shares, side) {
 if (!Number.isSafeInteger(shares) || shares <= 0) return 0;
 const capacity = stock.maxShares - owned(stock);
 const count = Math.min(shares, capacity);
 if (count <= 0) return 0;
 const price = side === 'long' ? askPrice(stock) : bidPrice(stock);
 const cost = count * price + COMMISSION;
 if (state.cash < cost) return 0;
 state.cash -= cost;
 if (side === 'long') {
  const total = stock.sharesLong * stock.avgLong + count * price;
  stock.sharesLong += count;
  stock.avgLong = total / stock.sharesLong;
 } else {
  const total = stock.sharesShort * stock.avgShort + count * price;
  stock.sharesShort += count;
  stock.avgShort = total / stock.sharesShort;
 }
 processTransactionForecastMovement(stock, count);
 state.tradedNotional += count * price;
 state.trades++;
 return cost;
}
function sellAll(state, stock) {
 const long = stock.sharesLong > 0;
 const count = long ? stock.sharesLong : stock.sharesShort;
 if (count <= 0) return 0;
 let gift;
 if (long) {
  gift = count * bidPrice(stock) - COMMISSION;
  stock.sharesLong = 0; stock.avgLong = 0;
 } else {
  const avg = stock.avgShort;
  gift = count * avg + count * (avg - askPrice(stock)) - COMMISSION;
  stock.sharesShort = 0; stock.avgShort = 0;
 }
 state.cash += gift;
 state.tradedMarket = (state.tradedMarket || 0) + count * (long ? bidPrice(stock) : askPrice(stock));
 state.tradedNotional += count * (long ? bidPrice(stock) : askPrice(stock));
 processTransactionForecastMovement(stock, count);
 state.trades++;
 stock.exitDecision = null;
 return gift;
}

// ---------- Baseline: prior pre-4S stockmaster logic ----------
const forecast = stockPolicy.stockHistoryForecast;
const detectInversion = (p1, p2) => ((p1 >= 0.55) && (p2 <= 0.45) && p2 <= (1 - p1) + 0.10) || ((p1 <= 0.45) && (p2 >= 0.55) && p2 >= (1 - p1) - 0.10);
function baselineUpdate(state) {
 const st = state;
 const currentHistory = st.market.stocks[0].priceHistory.length;
 const inversions = [];
 st.detectedCycleTick = (st.detectedCycleTick + 1) % 75;
 for (const stock of st.market.stocks) {
  const ask = askPrice(stock), bid = bidPrice(stock), price = (ask + bid) / 2;
  stock.ask_price = ask; stock.bid_price = bid; stock.price_mid = price;
  stock.spread = ask - bid; stock.spread_pct = stock.spread / ask;
  stock.priceHistory.unshift(price);
  if (stock.priceHistory.length > 151) stock.priceHistory.splice(151, 1);
  stock.vol = stock.priceHistory.reduce((max, p, idx) => Math.max(max, idx === 0 ? 0 : Math.abs(stock.priceHistory[idx - 1] - p) / p), 0);
  stock.nearTermForecast = forecast(stock.priceHistory.slice(0, 10));
  const preNear = forecast(stock.priceHistory.slice(10, 10 + 75));
  stock.possibleInversionDetected = detectInversion(preNear, stock.nearTermForecast);
  stock.lastTickProbability = stock.prob;
  if (stock.possibleInversionDetected) inversions.push(stock);
  stock._currentHistory = currentHistory;
 }
 if (inversions.length >= st.inversionAgreementThreshold && currentHistory >= 21) {
  st.marketCycleDetected = true; st.detectedCycleTick = 10;
  st.inversionAgreementThreshold = Math.min(14, Math.max(st.inversionAgreementThreshold, inversions.length));
 }
 for (const stock of st.market.stocks) {
  if (stock.possibleInversionDetected && st.detectedCycleTick >= 5 && st.detectedCycleTick <= 15) stock.lastInversion = st.detectedCycleTick;
  else stock.lastInversion++;
  const probWindowLength = Math.min(51, stock.lastInversion);
  stock.longTermForecast = forecast(stock.priceHistory.slice(0, probWindowLength));
  stock.prob = stock.longTermForecast;
  stock.probStdDev = stockPolicy.stockForecastUncertainty(stock.prob, Math.max(0, Math.min(probWindowLength, stock.priceHistory.length) - 1));
  stock.expectedReturn = function () {
   const normalized = this.prob - 0.5;
   const conservative = normalized < 0 ? Math.min(0, normalized + this.probStdDev) : Math.max(0, normalized - this.probStdDev);
   return this.vol * conservative;
  };
  stock.absReturn = function () { return Math.abs(this.expectedReturn()); };
  stock.bullish = function () { return this.prob > 0.5; };
  stock.ownedShares = function () { return this.sharesLong + this.sharesShort; };
  stock.owned = function () { return this.ownedShares() > 0; };
  stock.positionValue = function () { return positionValue(this); };
  stock.timeToCoverTheSpread = function () { return Math.log(this.ask_price / this.bid_price) / Math.log(1 + this.absReturn()); };
  stock.blackoutWindow = function () { return Math.ceil(this.timeToCoverTheSpread()); };
 }
}
function baselineTrade(state, tick) {
 const st = state;
 const stocks = st.market.stocks;
 // sell loop
 let sales = 0;
 for (const stock of stocks) {
  if (!owned(stock)) { stock.ticksHeld = 0; stock.exitDecision = null; continue; }
  stock.ticksHeld++;
  if (!Number.isFinite(stock.prob) || !Number.isFinite(stock.vol)) continue;
  stock.exitDecision = stockPolicy.stockExitDecision(stock, stock.exitDecision, {estimated: true, tick, threshold: 0.0005, margin: 0.15, commission: COMMISSION});
  if (stock.exitDecision.sell) {
   if (stockPolicy.holdYoungStock(stock, 10, 0.15)) continue;
   const before = stock.ownedShares();
   sellAll(st, stock);
   if (stock.ownedShares() < before) sales++;
  }
 }
 if (sales > 0) return;
 const holdings = holdingsValue(st);
 const corpus = holdings + st.cash;
 const maxHoldings = 0.8 * corpus; // --fracH 0.2 default / live overridden below by caller config
 const reserve = 0;
 // Caller sets st.fracH/fracB; live evidence uses fracH .001, reserve 0.
 const fracH = st.fracH ?? 0.2, fracB = st.fracB ?? 0.4;
 const maxH = (1 - fracH) * corpus;
 if (st.cash / corpus <= fracB) return;
 let cash = Math.min(st.cash - reserve, maxH - holdings);
 const estTick = Math.max(st.detectedCycleTick, 75 - (!st.marketCycleDetected ? 10 : st.inversionAgreementThreshold <= 8 ? 20 : st.inversionAgreementThreshold <= 10 ? 30 : 75));
 const sorted = stocks.slice().sort((a, b) => (Math.ceil(a.timeToCoverTheSpread()) - Math.ceil(b.timeToCoverTheSpread())) || (b.absReturn() - a.absReturn()));
 for (const stock of sorted) {
  if (cash <= 0) break;
  if (stock.blackoutWindow() >= 75 - estTick) continue;
  if (Math.max(10, 10) >= 75 - estTick) continue;
  if (!Number.isFinite(stock.prob) || !Number.isFinite(stock.vol) || !(stock.ask_price >= stock.bid_price && stock.bid_price > 0)) continue;
  if (stock.ownedShares() === stock.maxShares || stock.absReturn() <= 0.0015) continue;
  if (stock.lastInversion < 21 || Math.abs(stock.prob - 0.5) < 0.15) continue;
  const spread_pct = stock.spread_pct;
  let budget = Math.min(cash, maxH * (0.34 + spread_pct) - stock.positionValue() * (1.01 + spread_pct));
  const purchasePrice = stock.bullish() ? stock.ask_price : stock.bid_price;
  const affordableShares = Math.floor((budget - COMMISSION) / purchasePrice);
  const numShares = Math.min(stock.maxShares - stock.ownedShares(), affordableShares);
  if (numShares <= 0) continue;
  const ticksBeforeCycleEnd = 75 - estTick - stock.timeToCoverTheSpread();
  if (ticksBeforeCycleEnd < 1) continue;
  const estEndOfCycleValue = numShares * purchasePrice * ((stock.absReturn() + 1) ** ticksBeforeCycleEnd - 1);
  if (estEndOfCycleValue <= 2 * COMMISSION) continue;
  const cost = buyShares(st, stock, numShares, stock.bullish() ? 'long' : 'short');
  if (cost > 0) cash -= cost;
 }
}

// ---------- New: spread-aware, calibrated, cycle-aware logic ----------
function newUpdate(state) {
 const st = state;
 const currentHistory = st.market.stocks[0].priceHistory.length;
 const quick = [];
 st.detectedCycleTick = (st.detectedCycleTick + 1) % 75;
 if (st.cycleReevaluateTicks > 0) st.cycleReevaluateTicks--;
 for (const stock of st.market.stocks) {
  const ask = askPrice(stock), bid = bidPrice(stock), price = (ask + bid) / 2;
  stock.ask_price = ask; stock.bid_price = bid; stock.price_mid = price;
  stock.spread = ask - bid; stock.spread_pct = stock.spread / ask;
  stock.priceHistory.unshift(price);
  if (stock.priceHistory.length > 151) stock.priceHistory.splice(151, 1);
  stock.vol = stock.priceHistory.reduce((max, p, idx) => Math.max(max, idx === 0 ? 0 : Math.abs(stock.priceHistory[idx - 1] - p) / p), 0);
  const fastForecast = stockPolicy.stockDecayedForecast(stock.priceHistory, 3);
  const slowForecast = stockPolicy.stockDecayedForecast(stock.priceHistory, 10);
  stock.nearTermForecast = fastForecast;
  const reversal = Number.isFinite(slowForecast) && Math.abs(slowForecast - 0.5) >= 0.04 && Math.abs(fastForecast - 0.5) >= 0.04 && (slowForecast > 0.5) !== (fastForecast > 0.5);
  stock.possibleInversionDetected = reversal;
  quick.push({previousProb: slowForecast, fastProb: fastForecast, minEdge: 0.04, reversalMargin: 0.04});
 }
 const step = stockPolicy.stockCycleStep(st.cycleState, quick, {cycleLength: 75, threshold: 0.2, minReversals: 4, detectionLag: 10});
 const canDetect = !st.marketCycleDetected || step.ticksSinceBoundary >= 75 - 20 || st.cycleState.ticksSinceBoundary >= 75 - 20;
 st.cycleState = {...step, boundaryDetected: step.boundaryDetected && canDetect};
 if (st.cycleState.boundaryDetected && (currentHistory >= 21 || st.marketCycleDetected)) {
  st.marketCycleDetected = true;
  st.detectedCycleTick = 10;
  st.cycleReevaluateTicks = 3;
 }
 for (const stock of st.market.stocks) {
  const fast = st.cycleState.boundaryDetected || st.cycleReevaluateTicks > 0;
  const estimate = stockPolicy.stockEstimateForecast(stock.priceHistory, {halfLife: fast ? 3 : 10, fastHalfLife: 3});
  stock.longTermForecast = estimate.prob;
  stock.prob = estimate.prob;
  stock.nearTermForecast = estimate.nearTermForecast;
  const samples = Math.max(1, Math.round(estimate.samples));
  if (stock.possibleInversionDetected && st.detectedCycleTick >= 5 && st.detectedCycleTick <= 15) stock.lastInversion = st.detectedCycleTick;
  else stock.lastInversion++;
  stock.probStdDev = stockPolicy.stockForecastUncertainty(stock.prob, samples);
  stock.lastTickProbability = stock.prob;
  stock.expectedReturn = function () { return this.vol * Math.max(0, Math.abs(this.prob - 0.5) - this.probStdDev); };
  stock.absReturn = function () { return this.expectedReturn(); };
  stock.bullish = function () { return this.prob > 0.5; };
  stock.ownedShares = function () { return this.sharesLong + this.sharesShort; };
  stock.owned = function () { return this.ownedShares() > 0; };
  stock.positionValue = function () { return positionValue(this); };
 }
}
function newTrade(state, tick) {
 const st = state;
 const stocks = st.market.stocks;
 for (const stock of stocks) {
  if (!owned(stock)) { stock.ticksHeld = 0; stock.exitDecision = null; continue; }
  stock.ticksHeld++;
  if (!Number.isFinite(stock.prob) || !Number.isFinite(stock.vol)) continue;
  stock.exitDecision = stockPolicy.stockEstimatedExitDecision(stock, {prob: stock.prob, hysteresis: 0.08});
  if (stock.exitDecision.sell) sellAll(st, stock);
 }
 const holdings = holdingsValue(st);
 const corpus = holdings + st.cash;
 const fracH = st.fracH ?? 0.001;
 const maxHoldings = (1 - fracH) * corpus;
 if (st.cash / corpus <= fracH) return;
 const cash = Math.min(st.cash, Math.max(0, maxHoldings - holdings));
 const ticksToFlip = stockPolicy.stockTicksToNextFlip(st.detectedCycleTick, 75, st.marketCycleDetected);
 const candidates = stocks.map(stock => {
  if (!Number.isFinite(stock.prob) || !Number.isFinite(stock.vol) || !(stock.ask_price >= stock.bid_price && stock.bid_price > 0)) return null;
  if (stock.ownedShares() >= stock.maxShares) return null;
  return {sym: stock.sym, prob: stock.prob, vol: stock.vol, uncertainty: stock.probStdDev, ask: stock.ask_price, bid: stock.bid_price,
   maxShares: stock.maxShares, ownedShares: stock.ownedShares(), positionValue: stock.positionValue(), horizon: ticksToFlip};
 }).filter(Boolean);
 const plan = stockPolicy.stockPlanEntries(candidates, {maxHoldings, holdings, cash, diversification: 0.34, commission: COMMISSION, margin: 0.0015, horizon: ticksToFlip, disableShorts: false});
 let remainingCash = cash;
 for (const entry of plan.plans) {
  if (remainingCash <= 0) break;
  const stock = stocks.find(s => s.sym === entry.sym);
  if (!stock || entry.shares <= 0) continue;
  const cost = buyShares(st, stock, entry.shares, entry.side);
  if (cost > 0) remainingCash -= cost;
 }
}

function runSimulation(seed, strategy, ticks = 600, config = {}) {
 const state = createRun(seed, config.initialCash ?? 1e8);
 state.fracH = config.fracH;
 state.fracB = config.fracB;
 for (let tick = 1; tick <= ticks; tick++) {
  gameTick(state.market, state.rng);
  if (strategy === 'baseline') { baselineUpdate(state); if (tick >= 21) baselineTrade(state, tick); }
  else { newUpdate(state); if (tick >= 21) newTrade(state, tick); }
 }
 // Mark-to-market equity. Final profit is reported per simulated hour.
 const profit = equity(state) - state.initialCash;
 const hours = ticks * TICK_MS / 3600000;
 const turnover = state.tradedNotional / state.initialCash;
 return {profit, hourly: profit / hours, turnover, trades: state.trades, finalEquity: equity(state)};
}

function averageMetrics(seeds, strategy, ticks, config) {
 const results = seeds.map(seed => runSimulation(seed, strategy, ticks, config));
 return {
  hourly: results.reduce((s, r) => s + r.hourly, 0) / results.length,
  turnover: results.reduce((s, r) => s + r.turnover, 0) / results.length,
  trades: results.reduce((s, r) => s + r.trades, 0) / results.length,
  results,
 };
}

test('spread-aware entry requires net edge over the intended hold to beat spread and commission plus margin', () => {
 assert.equal(typeof stockPolicy.stockExpectedNetReturn, 'function');
 const base = {prob: 0.72, uncertainty: 0.04, vol: 0.004, horizon: 20, spreadPct: 0.006, commission: 100000, notional: 100e6};
 const good = stockPolicy.stockExpectedNetReturn(base);
 const bad = stockPolicy.stockExpectedNetReturn({...base, horizon: 2});
 assert.ok(good.edge > 0);
 assert.ok(good.net > 0);
 assert.ok(bad.net < 0, 'short hold cannot pay spread/commission');
 assert.equal(stockPolicy.stockConservativeEdge(0.55, 0.06, 0.004), 0, 'single uncertainty removes edge once');
});

test('faster decayed estimator reacts quickly and cycle tracking resets at aggregate reversals', () => {
 assert.equal(typeof stockPolicy.stockDecayedForecast, 'function');
 assert.equal(typeof stockPolicy.stockCycleStep, 'function');
 const old = [110, 108, 106, 104, 102, 100, 98, 96, 94, 92, 90, 88, 86, 84, 82, 80];
 assert.ok(stockPolicy.stockDecayedForecast(old, 4) > 0.9);
 const reversed = [100, 101, 102, 103, 105, 106, 108, 110, ...old.slice(1)];
 const estimate = stockPolicy.stockEstimateForecast(reversed, {halfLife: 6, fastHalfLife: 3});
 assert.ok(estimate.nearTermForecast < 0.5, 'fast estimator reacts to reversal');
 assert.ok(estimate.nearTermForecast < stockPolicy.stockHistoryForecast(reversed), 'decayed estimator reacts faster than unwindowed count');
 const observations = Array.from({length: 10}, (_, i) => ({previousProb: 0.7, fastProb: i < 4 ? 0.3 : 0.7}));
 const before = stockPolicy.stockCycleStep({ticksSinceBoundary: 40, boundaryDetected: false}, observations, {cycleLength: 75, threshold: 0.2, minReversals: 5});
 assert.equal(before.boundaryDetected, false);
 assert.equal(before.ticksSinceBoundary, 41);
 const boundary = stockPolicy.stockCycleStep({ticksSinceBoundary: 70, boundaryDetected: false}, observations, {cycleLength: 75, threshold: 0.2, minReversals: 4, detectionLag: 10});
 assert.equal(boundary.boundaryDetected, true);
 assert.equal(boundary.ticksSinceBoundary, 10);
 assert.equal(stockPolicy.stockTicksToNextFlip(69, 75, true), 6);
});

test('hysteresis exit holds through small dips and exits on a clear reversal', () => {
 assert.equal(typeof stockPolicy.stockEstimatedExitDecision, 'function');
 const long = {sharesLong: 10, sharesShort: 0};
 assert.equal(stockPolicy.stockEstimatedExitDecision({...long, prob: 0.52}, {prob: 0.52, hysteresis: 0.04}).sell, false);
 assert.equal(stockPolicy.stockEstimatedExitDecision({...long, prob: 0.49}, {prob: 0.49, hysteresis: 0.04}).sell, false);
 assert.equal(stockPolicy.stockEstimatedExitDecision({...long, prob: 0.44}, {prob: 0.44, hysteresis: 0.04}).sell, true);
 const short = {sharesLong: 0, sharesShort: 10};
 assert.equal(stockPolicy.stockEstimatedExitDecision({...short, prob: 0.53}, {prob: 0.53, hysteresis: 0.04}).sell, false);
 assert.equal(stockPolicy.stockEstimatedExitDecision({...short, prob: 0.57}, {prob: 0.57, hysteresis: 0.04}).sell, true);
});

test('allocation ranks positive-net-edge names by edge, uses dynamic caps and reduces idle cash', () => {
 assert.equal(typeof stockPolicy.stockPlanEntries, 'function');
 const candidates = [
  {sym: 'A', prob: 0.7, vol: 0.004, uncertainty: 0.05, ask: 100.5, bid: 99.5, maxShares: 1e7, ownedShares: 0, positionValue: 0, horizon: 60},
  {sym: 'B', prob: 0.65, vol: 0.004, uncertainty: 0.05, ask: 100.5, bid: 99.5, maxShares: 1e7, ownedShares: 0, positionValue: 0, horizon: 60},
  {sym: 'C', prob: 0.51, vol: 0.004, uncertainty: 0.05, ask: 100.5, bid: 99.5, maxShares: 1e7, ownedShares: 0, positionValue: 0, horizon: 60},
 ];
 const plan = stockPolicy.stockPlanEntries(candidates, {maxHoldings: 100e6, holdings: 0, cash: 100e6, diversification: 0.34, commission: COMMISSION, margin: 0.0015, horizon: 60});
 assert.deepEqual(plan.plans.map(p => p.sym), ['A', 'B']);
 assert.ok(plan.plans.every(p => p.spend > COMMISSION));
 assert.ok(plan.plans[0].edge >= plan.plans[1].edge);
 assert.ok(plan.plans.reduce((s, p) => s + p.spend, 0) > 90e6, 'idle cash is deployed across qualifying names');
 const single = stockPolicy.stockPlanEntries([candidates[0]], {maxHoldings: 100e6, holdings: 0, cash: 100e6, diversification: 0.34, commission: COMMISSION, margin: 0.0015, horizon: 60});
 assert.ok(single.plans[0].spend > 90e6, 'single qualifying name is not left capped at 34%');
});

test('stockmaster uses native constants and nextUpdate and keeps 4S untouched', () => {
 const source = readFileSync(new URL('../stockmaster.js', import.meta.url), 'utf8');
 assert.ok(source.includes('ns.stock.getConstants()'));
 assert.ok(source.includes('ns.stock.nextUpdate()'));
 assert.ok(source.includes('stockEstimatedExitDecision'));
 assert.ok(source.includes('stockPlanEntries'));
 assert.ok(source.includes('stockCycleStep'));
 assert.ok(source.includes('if (!has4s) {'));
 assert.ok(source.includes('stk.probStdDev = stockForecastUncertainty('));
 assert.ok(source.includes('if(resetInfo?.bitNodeOptions?.disable4SData||!achievementActionAllowed(ns,"fourSigma"))return false;'));
});

test('seeded game-price simulation improves hourly return and turnover over multiple seeds (pre-4S, fracH .001)', () => {
 for (const name of ['stockPlanEntries', 'stockEstimatedExitDecision', 'stockDecayedForecast', 'stockCycleStep', 'stockEstimateForecast', 'stockTicksToNextFlip']) {
  assert.equal(typeof stockPolicy[name], 'function', 'new strategy export missing: ' + name);
 }
 const seeds = [1, 2, 3, 4, 5, 6];
 const ticks = 600;
 const config = {fracH: 0.001, fracB: 0.4, initialCash: 1e8};
 const baseline = averageMetrics(seeds, 'baseline', ticks, config);
 const improved = averageMetrics(seeds, 'new', ticks, config);
 const perSeed = seeds.map((seed, i) => ({seed, baseline: baseline.results[i], improved: improved.results[i]}));
 assert.ok(improved.hourly > baseline.hourly, `expected improved hourly return > baseline: ${improved.hourly} vs ${baseline.hourly}`);
 assert.ok(improved.hourly > 0, `expected positive simulated hourly return: ${improved.hourly}`);
 assert.ok(improved.turnover < baseline.turnover, `expected lower churn: ${improved.turnover} vs ${baseline.turnover}`);
 for (const row of perSeed) assert.ok(row.improved.turnover < row.baseline.turnover, `seed ${row.seed} turnover`);
});
