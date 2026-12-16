/** Native stock constants used by install-loss estimates when the controller does not publish its own. */
export const STOCK_PRE4S_MIN_TICK_HISTORY=21;
export const STOCK_DEFAULT_TICK_MS=6000;
export const STOCK_DEFAULT_COMMISSION=100000;
export function stockReserve(override,text){return Math.max(0,Number(override===null||override===undefined||override==='__default__'?text:override)||0);}
export function stockOptionsError(o){
 for(const key of ['fracB','fracH','diversification','buy-4s-budget'])if(!Number.isFinite(o[key])||o[key]<0||o[key]>1)return key+' must be between 0 and 1';
 if(o.fracB<o.fracH)return 'fracB must be at least fracH';
 const reserve=typeof o.reserve==='string'&&o.reserve.trim()!==''?Number(o.reserve):o.reserve;
 if(reserve!==null&&reserve!==undefined&&(!Number.isFinite(reserve)||reserve<0))return 'reserve must be nonnegative and finite';
 for(const key of ['buy-threshold','sell-threshold','pre-4s-buy-threshold-return','pre-4s-sell-threshold-return'])if(!Number.isFinite(o[key])||o[key]<0)return key+' must be nonnegative and finite';
 for(const key of ['pre-4s-min-tick-history','pre-4s-forecast-window','pre-4s-inversion-detection-window'])if(!Number.isInteger(o[key])||o[key]<2)return key+' must be an integer of at least 2';
 if(o['pre-4s-forecast-window']>151||o['pre-4s-inversion-detection-window']>151)return 'history windows cannot exceed 151 stored observations';
 if(o['pre-4s-min-tick-history']>o['pre-4s-forecast-window'])return 'forecast-window must cover min-tick-history';
 for(const key of ['pre-4s-min-blackout-window','pre-4s-minimum-hold-time'])if(!Number.isInteger(o[key])||o[key]<0)return key+' must be a nonnegative integer';
 const probability=o['pre-4s-buy-threshold-probability'];if(!Number.isFinite(probability)||probability<0||probability>.5)return 'pre-4s probability margin must be between 0 and 0.5';
 return null;
}
export function holdYoungStock(stock,minTicks,margin){
 const reversed=(stock.sharesLong>0&&stock.prob<.5)||(stock.sharesShort>0&&stock.prob>.5);
 return stock.ticksHeld<minTicks&&!(reversed&&Math.abs(stock.prob-.5)>=margin);
}
/** Synchronous native trade receipt. No await between guard, quote, trade and cash measurement. */
export function stockTradeReceipt(api,wallet,sym,count,action,reserve,allowed,commission=100000,budget=Number.MAX_VALUE){
 const empty={price:0,shares:0,cash:0};
 if(!allowed()||!Number.isSafeInteger(count)||count<=0||!['buyStock','buyShort','sellStock','sellShort'].includes(action))return empty;
 const buy=action.startsWith('buy'),long=action.endsWith('Stock'),index=long?0:2;
 const before=api.getPosition(sym),money=wallet();
 if(buy){
  if(before[long?2:0]>0)return empty;
  count=Math.min(count,Math.max(0,api.getMaxShares(sym)-before[0]-before[2]));if(!count)return empty;
  const cost=api.getPurchaseCost(sym,count,long?'L':'S');
  if(!Number.isFinite(budget)||budget<0||!Number.isFinite(cost)||cost<=0||cost>Math.min(money-reserve,budget))return empty;
  if(api.has4SDataTixApi()){const forecast=api.getForecast(sym);if(!Number.isFinite(forecast)||(long?forecast<=.5:forecast>=.5))return empty;}
 }else{count=Math.min(count,before[index]);if(!count)return empty;}
 const price=api[action](sym,count);if(!(price>0)||!Number.isFinite(price))return empty;
 const after=api.getPosition(sym),shares=buy?after[index]-before[index]:before[index]-after[index];
 if(!(shares>0))return empty;
 const cash=buy?money-wallet():wallet()-money;
 const fill=buy?(cash-commission)/shares:long?(cash+commission)/shares:2*before[3]-(cash+commission)/shares;
 return {price:fill,shares,cash,entry:before[index+1]};
}


export function stockControlAllowed(ns,parent,explicit=false) {
 if(!ns.isRunning(parent))return false;
 if(explicit)return true;
 if(ns.read('remote-control/paused/stockmaster.js.txt').trim()==='true')return false;
 try{const r=JSON.parse(ns.read('tasks/automation-maintenance.json'));if(r.expiresAt>Date.now()&&ns.isRunning(r.ownerPid))return false;}catch{}
 return true;
}
export function stockCycleAgreement(previous,detected) {return Math.min(14,Math.max(previous,detected));}
export function stockHistoryForecast(history) {
 if(history.length<2)return .5;
 return history.reduce((ups,price,idx)=>idx===0?0:history[idx-1]>price?ups+1:ups,0)/(history.length-1);
}
export function stockSnapshotExpression(has4s,mock) {
 return `Object.fromEntries(ns.args.map(sym=>[sym,{ask:ns.stock.getAskPrice(sym),bid:ns.stock.getBidPrice(sym),vol:${has4s?'ns.stock.getVolatility(sym)':'null'},prob:${has4s?'ns.stock.getForecast(sym)':'null'},position:${mock?'null':'ns.stock.getPosition(sym)'}}]))`;
}

/** A producer-owned, reset-scoped signal contract. Mock holdings cannot drive real hacks. */
export function stockManipulationDirections(positions,symbols) {
 const grow={},hack={};
 for(const server of Object.keys(symbols)){
  const pos=positions?.[symbols[server]];
  if(!pos)continue;
  const long=pos.sharesLong>0,short=pos.sharesShort>0;
  grow[server]=long||(!short&&pos.prob>=0.5);
  hack[server]=short||(!long&&pos.prob<0.5);
 }
 return {grow,hack};
}
export function stockManipulationSnapshot(stocks,pid,reset,mock=false,at=Date.now()) {
 return {schemaVersion:1,pid,at,nodeReset:reset.lastNodeReset,augReset:reset.lastAugReset,mock,
  positions:Object.fromEntries(stocks.map(s=>[s.sym,{prob:s.prob,sharesLong:s.sharesLong,sharesShort:s.sharesShort}]))};
}
export function readStockManipulationSnapshot(raw,reset,processes,symbols,now=Date.now(),maxAge=60000) {
 const invalid=reason=>({positions:null,reason});let data;
 try{data=JSON.parse(raw);}catch{return invalid('missing-or-malformed');}
 if(data?.schemaVersion!==1)return invalid('unsupported-schema');
 if(data.mock!==false)return invalid('mock-signal');
 if(data.nodeReset!==reset.lastNodeReset||data.augReset!==reset.lastAugReset)return invalid('reset-mismatch');
 if(!Number.isFinite(data.at)||data.at>now||now-data.at>maxAge)return invalid('stale-signal');
 if(!processes.some(p=>p.pid===data.pid&&p.filename.replace(/^\//,'')==='stockmaster.js'))return invalid('producer-exited');
 const positions={};
 for(const symbol of symbols){
  const p=data.positions?.[symbol];
  if(!p||!Number.isFinite(p.prob)||p.prob<0||p.prob>1||![p.sharesLong,p.sharesShort].every(n=>Number.isSafeInteger(n)&&n>=0))return invalid('invalid-or-missing-symbol');
  positions[symbol]={prob:p.prob,sharesLong:p.sharesLong,sharesShort:p.sharesShort};
 }
 return {positions,reason:'valid'};
}

/** Persist only forecast state; cash, positions and native 4S quotes remain authoritative. */
export function stockHistoryCheckpoint(stocks,{pid,reset,settings,mock,has4s,lastTick,marketCycleDetected,detectedCycleTick,inversionAgreementThreshold,at=Date.now()}) {
 return {schemaVersion:1,pid,at,nodeReset:reset.lastNodeReset,augReset:reset.lastAugReset,settings,mock,has4s,
  lastTick,marketCycleDetected,detectedCycleTick,inversionAgreementThreshold,
  stocks:Object.fromEntries(stocks.map(s=>[s.sym,{ask:s.ask_price,bid:s.bid_price,priceHistory:s.priceHistory.slice(0,settings.maxHistory),
   lastInversion:s.lastInversion,lastTickProbability:s.lastTickProbability??s.prob,prob:s.prob,probStdDev:s.probStdDev,vol:s.vol,
   nearTermForecast:s.nearTermForecast,longTermForecast:s.longTermForecast,ticksHeld:s.ticksHeld||0,
   position:[s.sharesLong||0,s.boughtPrice||0,s.sharesShort||0,s.boughtPriceShort||0]}]))};
}

/** Unchanged fresh quotes demonstrate continuity; changed quotes cannot reveal missed ticks. */
export function restoreStockHistory(raw,{reset,settings,mock,has4s,quotes,pid,processes=[],now=Date.now(),maxAge=15000}) {
 const reject=reason=>({state:null,reason});let saved;
 if(typeof raw!=='string'||raw.length>1000000)return reject('missing-or-oversized');
 try{saved=JSON.parse(raw);}catch{return reject('missing-or-malformed');}
 if(saved?.schemaVersion!==1)return reject('unsupported-schema');
 if(saved.nodeReset!==reset.lastNodeReset||saved.augReset!==reset.lastAugReset)return reject('reset-mismatch');
 if(saved.mock!==mock||saved.has4s!==has4s)return reject('mode-mismatch');
 if(!Number.isFinite(saved.at)||saved.at>now||now-saved.at>maxAge)return reject('expired');
 if(processes.some(p=>p.pid===saved.pid&&p.pid!==pid))return reject('producer-still-running');
 if(!settings||JSON.stringify(saved.settings)!==JSON.stringify(settings))return reject('settings-mismatch');
 const integer=(n,min,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
 const probability=n=>Number.isFinite(n)&&n>=0&&n<=1;
 if(!integer(saved.pid,1)||!Number.isFinite(saved.lastTick)||saved.lastTick<=0||saved.lastTick>saved.at||typeof saved.marketCycleDetected!=='boolean'||
  !integer(saved.detectedCycleTick,0,settings.cycleLength-1)||!integer(saved.inversionAgreementThreshold,1,14))return reject('invalid-phase');
 const symbols=Object.keys(quotes||{});
 if(!symbols.length||!saved.stocks||Object.keys(saved.stocks).length!==symbols.length)return reject('symbol-mismatch');
 const restored={};
 for(const symbol of symbols){
  const s=saved.stocks[symbol],q=quotes[symbol];
  if(!s||!q||![s.ask,s.bid,q.ask,q.bid].every(n=>Number.isFinite(n)&&n>0)||s.ask<s.bid||q.ask<q.bid)return reject('invalid-quote');
  if(s.ask!==q.ask||s.bid!==q.bid)return reject('quote-changed');
  if(!Array.isArray(s.priceHistory)||!s.priceHistory.length||s.priceHistory.length>settings.maxHistory||
   !s.priceHistory.every(n=>Number.isFinite(n)&&n>0)||s.priceHistory[0]!==(s.ask+s.bid)/2)return reject('invalid-history');
  if(!integer(s.lastInversion,0)||!integer(s.ticksHeld,0)||!probability(s.prob)||!probability(s.lastTickProbability)||
   !probability(s.nearTermForecast)||!probability(s.longTermForecast)||!Number.isFinite(s.vol)||s.vol<0||!Number.isFinite(s.probStdDev)||s.probStdDev<0)return reject('invalid-forecast');
  const position=q.position;
  const samePosition=Array.isArray(position)&&Array.isArray(s.position)&&position.length===4&&s.position.length===4&&position.every((n,i)=>Number.isFinite(n)&&n>=0&&n===s.position[i]);
  const history=s.priceHistory.slice(),longTermForecast=stockHistoryForecast(history.slice(0,Math.min(settings.longWindow,s.lastInversion))),nearTermForecast=stockHistoryForecast(history.slice(0,settings.nearWindow));
  const vol=history.reduce((max,price,i)=>Math.max(max,i===0?0:Math.abs(history[i-1]-price)/price),0);
  const probStdDev=stockForecastUncertainty(longTermForecast,Math.max(0,Math.min(settings.longWindow,s.lastInversion,history.length)-1));
  restored[symbol]={...s,priceHistory:history,longTermForecast,nearTermForecast,...has4s?{}:{prob:longTermForecast,vol,probStdDev},ticksHeld:samePosition?s.ticksHeld:0};
 }
 return {state:{...saved,stocks:restored},reason:'restored'};
}

/** One-sigma Wilson interval keeps uncertainty at all-up/all-down endpoints. */
export function stockForecastBounds(prob,samples,z=1) {
 if(!Number.isFinite(prob)||prob<0||prob>1||!Number.isFinite(samples)||samples<=0||!Number.isFinite(z)||z<=0)return {lower:0,upper:1};
 const z2=z*z,denom=1+z2/samples,center=(prob+z2/(2*samples))/denom;
 const half=z*Math.sqrt(prob*(1-prob)/samples+z2/(4*samples*samples))/denom;
 return {lower:Math.max(0,center-half),upper:Math.min(1,center+half)};
}
export function stockForecastUncertainty(prob,samples) {
 const bounds=stockForecastBounds(prob,samples);
 return Number.isFinite(prob)&&prob>=0&&prob<=1?Math.max(0,prob>=.5?prob-bounds.lower:bounds.upper-prob):1;
}

/** Normalized game constants with safe live defaults. */
export function stockConstants(raw) {
 const c=raw&&typeof raw==='object'?raw:{};
 const positive=(v,f)=>Number.isFinite(v)&&v>0?v:f;
 return {
  commission:positive(c.StockMarketCommission,100000),
  tickMs:positive(c.msPerStockUpdate,6000),
  minTickMs:positive(c.msPerStockUpdateMin,4000),
  cycleLength:positive(c.TicksPerCycle,75)
 };
}

/** Dollar cost of liquidating open positions: commission, bid/ask spread and unrealized shortfall. */
export function stockLiquidationLoss(stocks,{commission=STOCK_DEFAULT_COMMISSION}={}){
 let commissionCost=0,spread=0,belowValue=0;
 for(const stk of Array.isArray(stocks)?stocks:[]){
  if(!stk)continue;
  const long=Number.isFinite(stk.sharesLong)?Math.max(0,stk.sharesLong):0;
  const short=Number.isFinite(stk.sharesShort)?Math.max(0,stk.sharesShort):0;
  const ask=Number.isFinite(stk.ask_price)?stk.ask_price:null,bid=Number.isFinite(stk.bid_price)?stk.bid_price:null;
  if(long>0){
   commissionCost+=commission;
   if(ask!==null&&bid!==null)spread+=Math.max(0,ask-bid)*long;
   const basis=Number.isFinite(stk.boughtPrice)?long*stk.boughtPrice:0;
   const value=bid!==null?long*bid:0;
   belowValue+=Math.max(0,basis-value);
  }
  if(short>0){
   commissionCost+=commission;
   if(ask!==null&&bid!==null)spread+=Math.max(0,ask-bid)*short;
   const basis=Number.isFinite(stk.boughtPriceShort)?short*stk.boughtPriceShort:0;
   const value=ask!==null&&Number.isFinite(stk.boughtPriceShort)?short*(2*stk.boughtPriceShort-ask):0;
   belowValue+=Math.max(0,basis-value);
  }
 }
 const total=commissionCost+spread+belowValue;
 return {commission:commissionCost,spread,belowValue,total};
}

/** Time to re-earn what an install costs in stock liquidation plus the pre-4S history rebuild. */
export function stockInstallLossMs({stock,observation=null,reset=null,now=Date.now(),commission=STOCK_DEFAULT_COMMISSION,
 tickMs=STOCK_DEFAULT_TICK_MS,minTickHistory=STOCK_PRE4S_MIN_TICK_HISTORY}={}){
 const empty={stockLossMs:0,lossValue:0,positionsValue:0,liquidationLoss:{commission:0,spread:0,belowValue:0,total:0},historyRebuildMs:0,stockRate:0};
 if(!stock||typeof stock!=='object'||!Number.isFinite(stock.at)||stock.at>now||now-stock.at>5*60*1000)return empty;
 if(reset&&(Number.isFinite(reset.lastAugReset)&&Number.isFinite(stock.augReset)&&stock.augReset!==reset.lastAugReset||
  Number.isFinite(reset.lastNodeReset)&&Number.isFinite(stock.nodeReset)&&stock.nodeReset!==reset.lastNodeReset))return empty;
 const positions=Array.isArray(stock.positions)?stock.positions:[];
 const legs=Number.isFinite(stock.openLegs)?Math.max(0,stock.openLegs):positions.reduce((sum,position)=>{
  if(!position||typeof position!=='object')return sum;
  return sum+(Number.isFinite(position.long)&&position.long>0?1:0)+(Number.isFinite(position.short)&&position.short>0?1:0);
 },0);
 const liquidationLoss=stock.liquidationLoss&&typeof stock.liquidationLoss==='object'&&Number.isFinite(stock.liquidationLoss.total)?
  {commission:Number.isFinite(stock.liquidationLoss.commission)?stock.liquidationLoss.commission:0,
   spread:Number.isFinite(stock.liquidationLoss.spread)?stock.liquidationLoss.spread:0,
   belowValue:Number.isFinite(stock.liquidationLoss.belowValue)?stock.liquidationLoss.belowValue:0,
   total:stock.liquidationLoss.total}:stockLiquidationLoss(positions,{commission});
 const positionsValue=Number.isFinite(stock.holdings)&&stock.holdings>0?stock.holdings:0;
 if(legs>0&&liquidationLoss.commission===0)liquidationLoss.commission=legs*commission;
 if(legs>0&&liquidationLoss.total===0)liquidationLoss.total=liquidationLoss.commission+liquidationLoss.spread+liquidationLoss.belowValue;
 const lossValue=liquidationLoss.total+positionsValue;
 const stockRate=Number.isFinite(observation?.cashObservation?.stockRate)?Math.max(0,observation.cashObservation.stockRate):0;
 const moneyMs=lossValue<=0?0:stockRate>0?lossValue/stockRate*1000:Infinity;
 const pre4s=stock.pre4s===true||stock.pre4s!==false&&stock.mode!=='4S forecasts';
 const historyRebuildMs=pre4s?Math.max(0,minTickHistory)*tickMs:0;
 const stockLossMs=Number.isFinite(moneyMs)?moneyMs+historyRebuildMs:Infinity;
 return {stockLossMs,lossValue,positionsValue,liquidationLoss,historyRebuildMs,stockRate};
}

/** Exponentially decayed up-count over newest-first price history. */
export function stockDecayedForecast(history,halfLife=10) {
 if(!Array.isArray(history)||history.length<2)return .5;
 const rate=Number.isFinite(halfLife)&&halfLife>0?Math.pow(.5,1/halfLife):.5;
 let weight=1,up=0,down=0;
 for(let i=1;i<history.length;i++){
  const newer=history[i-1],older=history[i];
  if(!Number.isFinite(newer)||!Number.isFinite(older)||newer<=0||older<=0)continue;
  if(newer>older)up+=weight;else if(newer<older)down+=weight;
  weight*=rate;
 }
 const total=up+down;
 return total>0?up/total:.5;
}

/** Effective sample size for a decayed count with the given half-life. */
export function stockEffectiveSamples(halfLife=10) {
 if(!Number.isFinite(halfLife)||halfLife<=0)return 1;
 const rate=Math.pow(.5,1/halfLife);
 return (1+rate)/(1-rate);
}

/** Fast decayed estimate with a single calibrated Wilson uncertainty. */
export function stockEstimateForecast(history,{halfLife=10,fastHalfLife=3}={}) {
 const prob=stockDecayedForecast(history,halfLife);
 const nearTermForecast=stockDecayedForecast(history,fastHalfLife);
 const samples=stockEffectiveSamples(halfLife);
 const probStdDev=stockForecastUncertainty(prob,samples);
 const conservativeEdge=Math.max(0,Math.abs(prob-.5)-probStdDev);
 return {prob,nearTermForecast,longTermForecast:prob,samples,probStdDev,conservativeEdge};
}

/** Conservative per-tick return using one uncertainty subtraction. */
export function stockConservativeEdge(prob,uncertainty,vol) {
 if(!Number.isFinite(prob)||!Number.isFinite(vol)||vol<0)return 0;
 const u=Number.isFinite(uncertainty)&&uncertainty>=0?uncertainty:1;
 return vol*Math.max(0,Math.abs(prob-.5)-u);
}

/** Expected net return over the intended hold after spread and round-trip commission. */
export function stockExpectedNetReturn({prob,uncertainty=0,vol,horizon,spreadPct=0,commission=100000,notional=Infinity,commissionSides=2}={}) {
 const edge=stockConservativeEdge(prob,uncertainty,vol);
 const h=Math.max(0,Number.isFinite(horizon)?horizon:0);
 const spread=Number.isFinite(spreadPct)?Math.min(.999999,Math.max(0,spreadPct)):1;
 const long=!(prob<.5);
 const directional=long?Math.pow(1+edge,h)*(1-spread)-1:1-Math.pow(Math.max(0,1-edge),h)/(1-spread);
 const commissionCost=Number.isFinite(notional)&&notional>0?commissionSides*commission/notional:0;
 return {edge,gross:directional,spread,commissionCost,net:directional-commissionCost};
}

/** Tracks ticks since the last detected cycle boundary and detects aggregate reversals. */
export function stockCycleStep(state,observations,{cycleLength=75,threshold=.18,minReversals=3,detectionLag=0}={}) {
 const previous=state&&Number.isFinite(state.ticksSinceBoundary)?state:{ticksSinceBoundary:0,boundaryDetected:false};
 let reversals=0,total=0;
 for(const o of observations||[]){
  if(!o||!Number.isFinite(o.previousProb)||!Number.isFinite(o.fastProb))continue;
  total++;
  const prevSide=o.previousProb>.5?1:o.previousProb<.5?-1:0;
  const fastSide=o.fastProb>.5?1:o.fastProb<.5?-1:0;
  const strong=Math.abs(o.previousProb-.5)>=(Number.isFinite(o.minEdge)?o.minEdge:.03);
  const crossed=Math.abs(o.fastProb-.5)>=(Number.isFinite(o.reversalMargin)?o.reversalMargin:.03);
  if(strong&&crossed&&prevSide&&fastSide&&prevSide!==fastSide)reversals++;
 }
 const needed=Math.max(minReversals,Math.ceil(total*threshold));
 const boundaryDetected=total>0&&reversals>=needed;
 const lag=Math.max(0,Math.min(cycleLength-1,Math.floor(detectionLag)||0));
 const ticksSinceBoundary=boundaryDetected?lag:((previous.ticksSinceBoundary||0)+1)%cycleLength;
 return {ticksSinceBoundary,boundaryDetected,reversals,needed};
}

/** Expected ticks to the next cycle boundary. */
export function stockTicksToNextFlip(cycleTick,cycleLength=75,detected=true) {
 if(!Number.isFinite(cycleLength)||cycleLength<1)return 1;
 if(!detected)return Math.max(1,Math.floor(cycleLength/2));
 const phase=((Math.floor(Number.isFinite(cycleTick)?cycleTick:0)%cycleLength)+cycleLength)%cycleLength;
 return Math.max(1,cycleLength-phase);
}

/** Hysteresis exit: hold on the same side and exit only on an estimated reversal. */
export function stockEstimatedExitDecision(stock,{prob=stock.prob,hysteresis=.04}={}) {
 if(!Number.isFinite(prob))return {sell:false,reason:'invalid-forecast',band:hysteresis};
 const long=stock.sharesLong>0,short=stock.sharesShort>0;
 const sell=long?prob<.5-hysteresis:short?prob>.5+hysteresis:false;
 return {sell,reason:sell?'estimated-reversal':long||short?'forecast-supports-position':'no-position',side:long?'long':short?'short':'none',prob,band:hysteresis};
}

/** Rank positive-net-edge candidates by edge and allocate across all of them with dynamic per-name caps. */
export function stockPlanEntries(candidates,{maxHoldings=0,holdings=0,cash=0,diversification=.34,commission=100000,margin=0,horizon=1,disableShorts=false}={}) {
 const investable=Math.max(0,Math.min(cash,Math.max(0,maxHoldings-holdings)));
 const items=[];
 for(const raw of candidates||[]){
  if(!raw||!Number.isFinite(raw.prob)||!Number.isFinite(raw.vol)||raw.vol<0)continue;
  const side=raw.prob>.5?'long':'short';
  if(side==='short'&&(disableShorts||raw.shortAllowed===false))continue;
  if(side==='long'&&raw.longAllowed===false)continue;
  const ask=raw.ask,bid=raw.bid;
  if(!(ask>=bid&&bid>0))continue;
  const spreadPct=(ask-bid)/ask;
  const uncertainty=Number.isFinite(raw.uncertainty)?raw.uncertainty:Number.isFinite(raw.probStdDev)?raw.probStdDev:0;
  const edge=stockConservativeEdge(raw.prob,uncertainty,raw.vol);
  if(!(edge>0))continue;
  const h=Math.max(0,Number.isFinite(raw.horizon)?raw.horizon:horizon);
  if(h<=0)continue;
  const gross=side==='long'?Math.pow(1+edge,h)*(1-spreadPct)-1:1-Math.pow(Math.max(0,1-edge),h)/(1-spreadPct);
  if(!(gross>margin))continue;
  const price=side==='long'?ask:bid;
  const maxShares=Number.isFinite(raw.maxShares)?Math.max(0,raw.maxShares):0;
  const ownedShares=Number.isFinite(raw.ownedShares)?Math.max(0,raw.ownedShares):0;
  const capacityShares=Math.max(0,maxShares-ownedShares);
  const positionValue=Number.isFinite(raw.positionValue)?Math.max(0,raw.positionValue):0;
  const minNotional=2*commission/Math.max(1e-9,gross-margin);
  items.push({raw,sym:raw.sym,side,edge,gross,spreadPct,price,uncertainty,capacityShares,positionValue,horizon:h,minNotional});
 }
 items.sort((a,b)=>(b.gross-a.gross)||(b.edge-a.edge)||String(a.sym).localeCompare(String(b.sym)));
 if(!items.length||investable<=commission)return {candidates:items,plans:[],investable,cash:investable};
 const maxFraction=Math.min(1,Math.max(diversification,1/items.length));
 const rooms=new Map(items.map((it,i)=>[i,Math.max(0,Math.min(maxHoldings*maxFraction-it.positionValue,it.capacityShares*it.price))]));
 const waterfill=pending=>{
  const budgets=new Map(pending.map(i=>[i,0]));
  let active=pending.filter(i=>rooms.get(i)-budgets.get(i)>commission);
  let remaining=investable,guard=0;
  while(remaining>commission&&active.length&&guard++<20){
   const totalWeight=active.reduce((s,i)=>s+items[i].edge,0)||active.length;
   let consumed=0;
   for(const i of active){
    const it=items[i];
    const share=remaining*(it.edge/totalWeight);
    const allocated=budgets.get(i);
    const room=Math.max(0,rooms.get(i)-allocated);
    const add=Math.min(share,room);
    budgets.set(i,allocated+add);consumed+=add;
    if(add>0&&remaining-consumed<=1e-6)break;
   }
   if(consumed<=1e-9)break;
   remaining-=consumed;
   active=active.filter(i=>rooms.get(i)-budgets.get(i)>commission);
  }
  return budgets;
 };
 let pending=items.map((_,i)=>i).filter(i=>items[i].capacityShares>0&&rooms.get(i)>=items[i].minNotional+commission);
 let plans=[];
 let guard=0;
 while(pending.length&&guard++<Math.max(1,items.length)){
  const budgets=waterfill(pending),nextPending=[],roundPlans=[];
  for(const i of pending){
   const it=items[i],budget=budgets.get(i);
   const shares=Math.min(it.capacityShares,Math.floor((budget-commission)/it.price));
   if(!Number.isSafeInteger(shares)||shares<=0){nextPending.push(i);continue;}
   const notional=shares*it.price;
   const net=stockExpectedNetReturn({prob:it.raw.prob,uncertainty:it.uncertainty,vol:it.raw.vol,horizon:it.horizon,spreadPct:it.spreadPct,commission,notional}).net;
   if(notional<it.minNotional||!(net>margin)){nextPending.push(i);continue;}
   roundPlans.push({...it,sym:it.raw.sym,shares,notional,budget:notional,spend:notional+commission,net});
  }
  if(!nextPending.length){plans=roundPlans;break;}
  // Drop the lowest-ranked candidate that failed and redistribute its cash to stronger names.
  const worst=nextPending[nextPending.length-1];
  pending=pending.filter(i=>i!==worst);
 }
 const spy=plans.reduce((s,p)=>s+p.spend,0);
 return {candidates:items,plans,investable,cash:Math.max(0,investable-spy)};
}

export function stockExitDecision(stock,previous,{estimated,tick,threshold=0,margin=.1,commission=100000}={}) {
 const signature=JSON.stringify([stock.sharesLong,stock.boughtPrice,stock.sharesShort,stock.boughtPriceShort]);
 const reverse=stock.sharesLong>0?stock.prob<.5:stock.sharesShort>0&&stock.prob>.5;
 const candidate=stock.absReturn()<=threshold||reverse;
 const state={signature,tick,count:0,side:reverse?'reversed':'weak'};
 if(!candidate)return {...state,sell:false,reason:'forecast-supports-position'};
 if(!estimated||reverse&&Math.abs(stock.prob-.5)>=margin)return {...state,sell:true,reason:'native-or-strong-reversal'};
 const same=previous?.signature===signature&&previous.side===state.side;
 state.count=same?previous.count+(tick>previous.tick?1:0):1;
 const edge=Math.max(0,Math.abs(stock.prob-.5)-Math.max(0,stock.probStdDev||0));
 const notional=(stock.sharesLong||stock.sharesShort)*((stock.ask_price+stock.bid_price)/2);
 const expectedLoss=reverse?notional*stock.vol*edge*3:0;
 const required=expectedLoss>=commission?2:3;
 return {...state,expectedLoss,commission,sell:state.count>=required,reason:state.count>=required?'confirmed-estimated-exit':'awaiting-market-confirmation'};
}
