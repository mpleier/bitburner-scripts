export const researchParents = {
 'Go-Juice':'Automatic Drug Administration','CPH4 Injections':'Automatic Drug Administration',
 'Drones - Assembly':'Drones','Drones - Transport':'Drones','HRBuddy-Training':'HRBuddy-Recruitment',
 'Market-TA.II':'Market-TA.I','Sti.mu':'Overclock','uPgrade: Capacity.I':'uPgrade: Fulcrum',
 'uPgrade: Capacity.II':'uPgrade: Capacity.I','uPgrade: Dashboard':'uPgrade: Fulcrum',
};
export const extraResearch = ['Automatic Drug Administration','Go-Juice','CPH4 Injections','HRBuddy-Recruitment','HRBuddy-Training'];
// Default 4 h product lifetime when no finished product duration is recorded.
export const defaultProductLifetimeSeconds=4*3600;
export function productLifetimeSeconds(history){
 const entries=history&&typeof history==='object'?Object.values(history):[],durations=[];
 for(const entry of entries){
  if(!entry||typeof entry!=='object')continue;
  const recorded=Number(entry.developmentMs);
  if(Number.isFinite(recorded)&&recorded>0){durations.push(recorded);continue;}
  const finished=Number(entry.finishedAt),started=Number(entry.startedAt);
  if(Number.isFinite(finished)&&Number.isFinite(started)&&finished>started)durations.push(finished-started);
 }
 if(durations.length)return Math.max(600,durations.reduce((a,b)=>a+b,0)/durations.length/1000);
 const starts=entries.map(entry=>Number(entry?.startedAt)).filter(value=>Number.isFinite(value)&&value>0).sort((a,b)=>a-b);
 const gaps=starts.slice(1).map((value,index)=>value-starts[index]).filter(value=>value>0);
 if(gaps.length)return Math.max(600,gaps.reduce((a,b)=>a+b,0)/gaps.length/1000);
 return defaultProductLifetimeSeconds;
}
export function expectedProductRevenue({divisionRevenue=0,cycleSeconds=10,products=1,history=null}={}){
 const revenue=Number(divisionRevenue),cycle=Number(cycleSeconds),count=Number(products);
 if(!Number.isFinite(revenue)||revenue<0||!Number.isFinite(cycle)||cycle<=0)return 0;
 return revenue/cycle/Math.max(1,Number.isFinite(count)?Math.floor(count):1)*productLifetimeSeconds(history);
}
export function productInvestment(cash,reserve,budget=Infinity,revenue=Infinity) {
 if(!Number.isFinite(cash)||!Number.isFinite(reserve)||cash<0||reserve<0||!(Number.isFinite(budget)||budget===Infinity)||budget<0)return 0;
 if(!(revenue===Infinity||Number.isFinite(revenue)&&revenue>=0))return 0;
 const free=Math.max(0,cash-reserve);
 if(!(free>20e6))return 0;
 const ceiling=Math.min(Math.max(0,budget)*.25,free/2);
 if(revenue===Infinity)return Math.min(Math.max(0,budget)*.25,Math.max(10e6,free*0.005));
 if(!(ceiling>0))return 0;
 const floor=10e6,marginal=i=>revenue*0.002*(1+Math.pow(i,.1)/100)*Math.pow(i,-.9);
 if(marginal(floor)<=2)return Math.min(ceiling,floor);
 if(marginal(ceiling)>=2)return Math.min(ceiling,Math.max(floor,ceiling));
 let low=floor,high=ceiling;
 for(let n=0;n<80;n++){const mid=Math.sqrt(low*high);if(marginal(mid)>2)low=mid;else high=mid;}
 return Math.min(ceiling,Math.max(floor,high));
}
/** The offer must beat 300 s of profit and min($1b, current funds, floored at $100m). A fixed $1b floor blocked every
 *  round-1 offer in BN6 (valuation x0.2): $632m against $627m of funds on 2026-11-29, with the corp losing money. */
export function acceptVentureOffer(info,offer,minOwnership=0.5) {
 const profit=Math.max(0,(Number(info.revenue)||0)-(Number(info.expenses)||0));
 // Relative floor for round 1 only: on 2026-11-30 it also let rounds 2-4 through within minutes, leaving 10% ownership.
 const floor=offer?.round===1?Math.min(1e9,Math.max(100e6,Number(info.funds)||0)):1e9;
 return !info.public&&Number.isInteger(offer?.round)&&offer.round>=1&&offer.round<=4&&
  [offer.funds,offer.shares,info.numShares,info.totalShares,minOwnership].every(Number.isFinite)&&
  offer.funds>Math.max(floor,profit*300)&&offer.shares>0&&info.totalShares>0&&minOwnership>0&&minOwnership<=1&&
  (info.numShares-offer.shares)/info.totalShares>=minOwnership;
}
/** Allow valuation's ten-cycle average to settle; do not wait indefinitely for peaks. */
export function investmentDecision(info,offer,previous,minOwnership=.5,{now=Date.now(),cycleSeconds=10,reserve=0,stageReady=true,stageCapital=null,stageDivision=null,stageWaitMs=2*3600000}={}){
 if(!info.public&&(!offer||!Number.isInteger(offer.round)))return {accept:false,holdIPO:true,reason:'Investment offer unavailable',history:previous};
 const remaining=!info.public&&offer?.round>=1&&offer.round<=4&&offer.shares>0&&offer.funds>0;
 const floorBlocked=remaining&&(info.numShares-offer.shares)/info.totalShares<minOwnership;
 const same=!!previous&&previous.round===offer?.round&&Number.isFinite(previous.since)&&previous.since<=now;
 const anchor=same?(Number(previous.growthAnchor)||Number(previous.peak)||offer.funds):offer?.funds;
 const grew=same&&offer.funds>anchor*1.02;
 const history={round:offer?.round,since:same?previous.since:now,peak:Math.max(same?previous.peak||0:0,offer?.funds||0),growthAnchor:!same||grew?offer?.funds:anchor,lastGrowthAt:!same||grew?now:previous.lastGrowthAt??previous.since};
 if(!remaining)return {accept:false,holdIPO:false,reason:'No private investment rounds remain',history};
 if(floorBlocked)return {accept:false,holdIPO:false,reason:'Next round violates the configured ownership floor',history};
 if(!acceptVentureOffer(info,offer,minOwnership))return {accept:false,holdIPO:true,reason:'Offer is too small relative to funds and operating profit',history};
 const emergency=Number.isFinite(info.funds)&&info.funds<=1e6||Number.isFinite(info.expenses)&&info.expenses>info.revenue&&info.funds<info.expenses*cycleSeconds*2;
 const settled=now-history.lastGrowthAt>=cycleSeconds*1000*10;
 const timeout=now-history.since>=30*60000;
 const profit=Math.max(0,(Number(info.revenue)||0)-(Number(info.expenses)||0));
 const capitalBlocked=offer.round<=2&&Number.isFinite(stageCapital)&&stageCapital>Math.max(0,info.funds-reserve)+profit*1800;
 // A missing stage division must actually be funded by the sale; Agri-only expansion keeps its prior rule.
 const stageFunded=stageDivision&&Number.isFinite(stageCapital)&&stageCapital>0?(Number(offer.funds)||0)+Math.max(0,(Number(info.funds)||0)-Math.max(0,Number(reserve)||0))>=stageCapital:null;
 const fallbackReady=!stageReady&&capitalBlocked&&timeout&&settled;
 // The stage division is this script's plan, not a game rule. BN6 round 2 offered $43b against an $88b Chemical
 // stage (its $70b start plus one city) and $0.4b of funds; waiting for an offer that covers it may never end.
 const stageAbandoned=fallbackReady&&stageDivision&&stageFunded!==true&&now-history.since>=stageWaitMs;
 // Rounds 3-4 wait for completed products, but the product division may itself be waiting for this cash: BN6.2's
 // Agri-only corporation held a $106b round 4 for 12 h because Tobacco needs a sixth Agri city it could not afford.
 const productWaitAbandoned=!stageReady&&offer.round>=3&&settled&&now-history.since>=stageWaitMs;
 const fallback=fallbackReady&&(!stageDivision||stageFunded===true)||stageAbandoned||productWaitAbandoned;
 const accept=emergency||stageReady&&(timeout||settled)||fallback;
 const reason=accept
  ?(emergency?'Operating capital needed':stageAbandoned?'Stage division unfundable after bounded wait; accepting for growth':
   productWaitAbandoned?'No completed products after bounded wait; accepting to fund the product stage':fallback?'Expansion capital blocked after bounded funding wait':timeout?'Bounded funding wait elapsed':'Offer growth has settled')
  :(fallbackReady&&stageDivision&&stageFunded!==true?'Waiting for the offer to fund the missing stage division':!stageReady?'Waiting for supply chain or completed products':'Waiting for improving valuation');
 return {accept,holdIPO:true,capitalBlocked,stageFunded,stageCapital,reason,history};
}
/**
 * Private valuation is a 10-cycle average of 10e9 + funds/3 + 315e3 x (asset growth per second)
 * (src/Corporation/Corporation.ts determineCycleValuation). Capital spending (offices, warehouses, upgrades, products,
 * adverts) cuts that cycle's asset growth to nothing or below, so an offer accepted mid-spending is priced from an
 * average with holes in it. Before accepting, stop such spending until a full window of clean cycles has passed.
 * Emergencies accept at once. @returns {{hold:boolean, until:number|null}}
 */
export function investmentQuietHold({accept=false,emergency=false,lastSpendAt=0,now=Date.now(),cycleSeconds=10,valuationLength=10}={}){
 if(!accept||emergency||![lastSpendAt,now,cycleSeconds,valuationLength].every(Number.isFinite))return {hold:false,until:null};
 const until=lastSpendAt+(valuationLength+1)*cycleSeconds*1000;
 return now<until?{hold:true,until}:{hold:false,until:null};
}
/** Growth budget after accepting an investment round: the previous bank plus everything the round raised. */
export function investmentGrowthBank({bank=0,raised=0,free=0}={}){
 const b=Number.isFinite(bank)&&bank>0?bank:0,r=Number.isFinite(raised)&&raised>0?raised:0,f=Number.isFinite(free)&&free>0?free:0;
 return Math.min(f,b+r);
}
/** Source share sales reprice by at most -0.5% per million shares. Lower-bound proceeds. */
export function estimateShareProceeds(info,count){
 if(!(info.sharePrice>0)||!Number.isFinite(info.sharePrice)||!Number.isSafeInteger(count)||count<0)return 0;
 const step=1e6,q=.995,full=Math.floor(count/step),part=count%step;
 return info.sharePrice*(step*q*(-Math.expm1(full*Math.log(q)))/(1-q)+part*Math.pow(q,full+1));
}
export function rescueShareIssue(info,reserve,minOwnership=0.5) {
 if(!info.public||info.issueNewSharesCooldown>0||info.funds>=reserve*1.5||info.revenue>info.expenses||!(info.sharePrice>0)||!Number.isFinite(info.sharePrice)||!(minOwnership>0&&minOwnership<=1)||![info.totalShares,info.numShares,reserve,info.funds].every(Number.isFinite))return 0;
 const cap=Math.min(info.totalShares*.2,info.numShares/minOwnership-info.totalShares,1e14);
 const units=Math.max(0,Math.floor(cap/10e6));if(!units)return 0;
 const needed=Math.max(0,reserve*1.5-info.funds);
 const proceeds=count=>{
  const target=info.valuation>0?info.valuation*(.5+Math.sqrt(info.numShares/(info.totalShares+count)))/info.totalShares:info.sharePrice*.6;
  return count*(info.sharePrice+target)/2;
 };
 let low=1,high=units;while(low<high){const mid=Math.floor((low+high)/2);if(proceeds(mid*10e6)>=needed)high=mid;else low=mid+1;}
 return low*10e6;
}
export function shareSale(info,wallet,playerReserve,minOwnership=0.5,targetCash=playerReserve+1e9) {
 if(!info.public||info.shareSaleCooldown>0||!(info.sharePrice>0)||!Number.isFinite(info.sharePrice)||![wallet,playerReserve,targetCash,info.numShares,info.totalShares,minOwnership].every(Number.isFinite)||!(minOwnership>0&&minOwnership<=1))return 0;
 const gap=Math.max(0,targetCash-wallet);if(!gap)return 0;
 const dividends=corporationDividendRate(info);
 if(dividends>0&&gap/dividends<=300)return 0; // Prefer a short dividend wait over selling permanent income.
 const cap=Math.max(0,Math.min(1e12,Math.floor(info.numShares-info.totalShares*minOwnership),Math.floor(info.totalShares*.01),Math.floor(info.numShares)-1));
 if(!cap)return 0;
 let low=1,high=cap;while(low<high){const mid=Math.floor((low+high)/2);if(estimateShareProceeds(info,mid)>=gap)high=mid;else low=mid+1;}
 return low;
}
/** Growth capital from public equity: the largest issue allowed (20% of total shares, multiples of 10M, off cooldown;
 *  src/Corporation/helpers.ts issueNewSharesFailureReason) that keeps ownership at or above minOwnership. Proceeds are
 *  the average of the old and new share price (Actions.ts issueNewShares); buybacks restore ownership from player cash. */
export function growthShareIssue(info,{minOwnership=0.05,growth=true}={}){
 if(!growth||!info?.public||!(Number(info.issueNewSharesCooldown)<=0)||![info.totalShares,info.numShares,minOwnership].every(Number.isFinite)||!(info.totalShares>0)||!(minOwnership>0&&minOwnership<1))return 0;
 const units=n=>Math.floor(n/10e6)*10e6;
 const maxUnits=Math.floor(units(Math.round(info.totalShares*.2))/10e6);
 let low=0,high=Math.max(0,maxUnits);
 while(low<high){const mid=Math.ceil((low+high)/2);if(info.numShares/(info.totalShares+mid*10e6)>=minOwnership)low=mid;else high=mid-1;}
 return low*10e6;
}
export function shareBuyback(info,wallet,playerReserve,minOwnership=0.5) {
 if(![wallet,playerReserve,minOwnership,info.numShares,info.totalShares,info.issuedShares].every(Number.isFinite)||wallet<0||playerReserve<0||!(minOwnership>0&&minOwnership<=1)||!(info.totalShares>0)||!info.public||!(info.sharePrice>0)||!Number.isFinite(info.sharePrice)||!(info.issuedShares>0)||info.numShares/info.totalShares>=minOwnership+0.15)return 0;
 // A twentieth of spare player cash per pass, at most 1% of all shares (buyback cost rises with each share), capped by
 // the shared spending budget at purchase. It was 1% of cash and 1M shares, which restored nothing after an issue.
 const budget=Math.max(0,wallet-playerReserve-1e9)*.05;
 return Math.max(0,Math.min(Math.floor(info.totalShares*.01),info.issuedShares,Math.floor(budget/(info.sharePrice*1.25))));
}
export function recipeInputPlan(recipe,items,production,budget,cycleSeconds=10) {
 const plan=Object.entries(recipe).map(([name,coefficient])=>{
  const item=items[name]||{}, price=Number(item.marketPrice)||0;
  const amount=Math.max(0,Math.max(1,production)*coefficient*cycleSeconds*1.1-(Number(item.stored)||0));
  return {name,amount:price>0?amount:0,price};
 });
 const cost=plan.reduce((sum,item)=>sum+item.amount*item.price,0);
 const scale=cost>0?Math.max(0,Math.min(1,budget/cost)):0;
 return {cost:cost*scale,orders:plan.map(item=>({name:item.name,rate:item.amount*scale/cycleSeconds}))};
}

/** Source getCycleDividends applies tribute to the full cycle payout as an exponent. */
export function corporationDividendRate(info,cycleSeconds=10){
 const profit=Number(info.revenue)-Number(info.expenses),rate=Number(info.dividendRate),shares=Number(info.numShares),total=Number(info.totalShares),tribute=Number(info.tributeModifier??0);
 if(![profit,rate,shares,total,tribute,cycleSeconds].every(Number.isFinite)||profit<=0||rate<=0||rate>1||shares<=0||total<=0||shares>total||tribute<0||tribute>=1||cycleSeconds<=0)return 0;
 const value=(profit*cycleSeconds*rate*shares/total)**(1-tribute)/cycleSeconds;
 return Number.isFinite(value)&&value>0?value:0;
}

/** Sell equity only for a fresh, reputation-ready augmentation milestone that this sale can fully fund. */
export function corporationLiquidityTarget(snapshot,{now=Date.now(),augReset,wallet,reserve=0,maxProceeds=0}={}) {
 const fallback={targetCash:reserve+1e9,reason:'Maintain emergency player liquidity',priorityShortfalls:[]};
 if(!snapshot||snapshot.augReset!==augReset||!Number.isFinite(snapshot.at)||snapshot.at>now||now-snapshot.at>60000||
    !Number.isFinite(snapshot.worth)||!Number.isFinite(wallet)||!Number.isFinite(maxProceeds))return fallback;
 const worth=Math.max(wallet,snapshot.worth),priority=["The Red Pill","The Blade's Simulacrum","Neuroreceptor Management Implant"];
 const choices=[];
 for(const target of snapshot.targets||[]){
  if(!Number.isFinite(target.cost)||target.cost<0||!Number.isFinite(target.rep)||!Array.isArray(target.factions))continue;
  const repReady=target.factions.some(f=>Number.isFinite(snapshot.reputation?.[f])&&snapshot.reputation[f]>=target.rep);
  const donation=repReady?0:target.donationCost;
  if(priority.includes(target.name))fallback.priorityShortfalls.push({name:target.name,price:target.standaloneCost??target.cost,reputationReady:repReady,repRequired:target.rep,repAvailable:Math.max(0,...target.factions.map(f=>Number(snapshot.reputation?.[f])||0)),cashGap:Math.max(0,(target.standaloneCost??target.cost)+(Number.isFinite(donation)?donation:0)-worth),maxShareProceeds:maxProceeds});
  if(!Number.isFinite(donation)||donation<0)continue;
  const standalone=Number.isInteger(target.priority)&&target.priority>=0&&Number.isFinite(target.standaloneCost)&&target.standaloneCost>=0;
  const cost=(standalone?target.standaloneCost:target.cost)+donation,gap=cost-worth;
  if(!(gap>0)||gap>maxProceeds)continue;
  choices.push({targetCash:Math.max(reserve+1e9,wallet+gap),reason:'Fund augmentation milestone: '+target.name,augmentation:target.name,cost,priority:priority.includes(target.name)?priority.indexOf(target.name):priority.length,priorityShortfalls:fallback.priorityShortfalls});
 }
 return choices.filter(c=>c.targetCash-wallet<=maxProceeds).sort((a,b)=>a.priority-b.priority||a.targetCash-b.targetCash)[0]||fallback;
}
