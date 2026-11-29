/** Milestone policy. Unknown measurements never justify erasing reputation. */
const positive=x=>Number.isFinite(x)&&x>0;
const nonnegative=x=>Number.isFinite(x)&&x>=0;
/** A Daedalus commitment is made when both entry requirements are expected within this window of one run. */
export const DAEDALUS_COMMIT_MS=6*3600000;
/** Runs younger than this are not committed: the 5-minute cash rate still contains the post-install casino burst. */
export const DAEDALUS_COMMIT_MIN_RUN_MS=15*60000;
/** Time to 1,500 in every combat stat by gym training one stat at a time (one player action slot); 0 when already
 *  there, null when any needed rate is unknown. Conservative: work-for-factions trains all four stats at once with
 *  Homicide and only finishes the last one at the gym. */
export function daedalusEntryEtaMs(s){
    if(s?.combatReady)return 0;
    const t=s?.combatTraining;if(!t||typeof t!=='object')return null;
    let seconds=0;
    for(const k of ['strength','defense','dexterity','agility']){
        const e=t[k];if(!e||!nonnegative(e.need))return null;
        if(e.need===0)continue;if(!positive(e.rate))return null;
        seconds+=e.need/e.rate;
    }
    return seconds*1000;
}
const hours=ms=>ms===0?'now':(ms/3600000).toFixed(1)+'h';
/** Red Pill plan to keep when the route snapshot fails. Dropping it removed the reset hold: on 2026-11-29 a
 *  starved snapshot worker left no plan, and an ordinary install erased ~930k Daedalus reputation. The previous
 *  plan is kept for the same node and augmentation reset (marked stale); otherwise null. */
export function carryRedPillPlan(previous,reset,now=Date.now()){
    const pill=previous?.redPill;
    if(!pill||!reset||previous.nodeReset!==reset.lastNodeReset||previous.augReset!==reset.lastAugReset)return null;
    return {...pill,stale:true,staleSince:pill.staleSince??now};
}
/** Hold resets when the Red Pill plan is unknown but a Daedalus membership is at stake. */
export function unknownRedPillHold(pill,{factions=[],installed=[]}={}){
    return !pill&&Array.isArray(factions)&&factions.includes('Daedalus')&&!(Array.isArray(installed)&&installed.includes('The Red Pill'));
}
/** Daemon arguments while The Red Pill waits for Daedalus reputation earned by work: hacking XP is erased by the
 *  install that follows, while ns.share() raises all faction-work reputation (player and sleeves) by
 *  1 + ln(effective threads)/25, about 1.3x for the ~14 TB daemon held on 2026-11-29. Returns null otherwise. */
export function redPillShareArgs(pill){
    if(!pill?.active||!['reputation','fund-and-work'].includes(pill.stage))return null;
    // No bare --share: daemon declares it with an undefined default, so ns.flags would read the next token as its value.
    // Without --no-share, daemon shares automatically above 1 TB of network RAM.
    return {drop:['--xp-only','--no-share'],add:['--share-max-utilization',0.95,'--initial-max-targets',1]};
}
/** Whether faction-manager must hold every purchase except The Red Pill. Holding keeps cash for the Daedalus
 *  requirements and donation bills. While the Red Pill only waits for reputation and needs no cash (no donation
 *  access, a free Red Pill: the target is just the $1b buffer), held cash would vanish at its install; on
 *  2026-11-29 $966b sat idle that could have bought augmentations installing in the same reset. */
export function redPillHoldsAugmentationPurchases(pill,{achievementQueue=false}={}){
    if(!pill?.active)return false;
    if(['prepare','favor-reset'].includes(pill.stage))return false;
    // The Red Pill is queued: the install that follows erases any cash kept back, so nothing is held.
    if(pill.stage==='install')return false;
    if(['reputation','buy'].includes(pill.stage)&&pill.canDonate!==true&&Number.isFinite(pill.targetCash)&&pill.targetCash<=1e9)return false;
    return true;
}
/** Infiltration holds the player's action slot continuously, so it must stand aside while the Red Pill needs the
 *  player: buying or installing it, a favor reset, or a Daedalus commitment whose combat stats still need training.
 *  On 2026-11-29 a commitment sat at 1,491 of 1,500 agility because infiltration kept the activity lock. */
export function infiltrationYieldsToRedPill(pill){
    if(!pill?.active)return false;
    if(['buy','install','favor-reset'].includes(pill.stage))return true;
    return pill.stage==='commit'&&!(pill.entryEtaMs===0);
}
export function planRedPill(s, observation={}, {route='hacking',recoveryMs=600000,previousStage=null,now=Date.now()}={}) {
    const base={active:false,stage:'inactive',holdResets:false,reserve:0,reason:'World Daemon is not the selected route'};
    if(route!=='hacking')return base;
    if(s.hasRedPill)return {...base,stage:'installed',holdResets:true,reason:'The Red Pill is installed; preserve hacking progress toward WD'};
    if(s.queuedRedPill)return {...base,active:true,stage:'install',holdResets:true,reason:'The Red Pill is queued; install it before optional upgrades'};
    if(!s.singularityKnown)return {...base,stage:'unknown',reason:'Red Pill APIs unavailable; native requirements must be confirmed'};
    if(!s.daedalus) {
        const augsMet=positive(s.daedalusAugsRequired)&&s.installedAugs>=s.daedalusAugsRequired;
        const ready=augsMet&&(s.hacking>=2500||s.combatReady);
        if(ready)return {...base,active:true,stage:'join',holdResets:true,reserve:100e9,reason:'Preserve the Daedalus invitation requirements'};
        // Commit: hold optional resets once 1,500 combat and $100b are both expected within one run. Without this the
        // stats could only be met by a run that resets did not interrupt, and resets came every 12-15 minutes.
        const entryEtaMs=augsMet?daedalusEntryEtaMs(s):null;
        const cashEtaMs=!augsMet?null:s.worth>=100e9?0:positive(observation.cashRate)?(100e9-s.worth)/observation.cashRate*1000:null;
        const etaMs=entryEtaMs!==null&&cashEtaMs!==null?Math.max(entryEtaMs,cashEtaMs):null;
        const runMs=Number.isFinite(s.at)&&Number.isFinite(s.augReset)?s.at-s.augReset:Number.isFinite(s.augReset)?now-s.augReset:0;
        const limit=previousStage==='commit'?2*DAEDALUS_COMMIT_MS:DAEDALUS_COMMIT_MS;
        if(etaMs!==null&&etaMs<=limit&&(previousStage==='commit'||runMs>=DAEDALUS_COMMIT_MIN_RUN_MS))
            return {...base,active:true,stage:'commit',holdResets:true,reserve:100e9,entryEtaMs,cashEtaMs,etaMs,
                reason:`Committed to Daedalus: 1,500 combat in ~${hours(entryEtaMs)}, $100b in ~${hours(cashEtaMs)}; optional resets held`};
        const estimate=etaMs!==null?` (estimated ${hours(etaMs)}; commits within ${hours(DAEDALUS_COMMIT_MS)})`:
            augsMet?` (estimate unavailable: combat ${entryEtaMs===null?'unknown':hours(entryEtaMs)}, cash ${cashEtaMs===null?'unknown':hours(cashEtaMs)})`:'';
        return {...base,stage:'prepare',entryEtaMs,cashEtaMs,etaMs,reason:'Build augmentation count and entry stats before committing to Daedalus'+estimate};
    }
    if(s.redPillOffered!==true)return {...base,stage:'unavailable',reason:'Daedalus does not offer The Red Pill in this node'};
    if(!positive(s.redPillRep)||!nonnegative(s.redPillPrice)||!nonnegative(s.rep))
        return {...base,stage:'unknown',reason:'Incomplete native Red Pill requirements'};
    const gap=Math.max(0,s.redPillRep-s.rep),canDonate=nonnegative(s.favor)&&nonnegative(s.favorToDonate)&&s.favor>=s.favorToDonate&&positive(s.repPerDollar);
    const donationCost=canDonate?gap/s.repPerDollar:null;
    const target=s.redPillPrice+(donationCost||0)+1e9;
    const repMs=gap===0?0:positive(observation.repRate)?gap/observation.repRate*1000:null;
    const cashGap=Math.max(0,target-s.worth),cashMs=cashGap===0?0:positive(observation.cashRate)?cashGap/observation.cashRate*1000:null;
    // Only reset for donation access when the complete post-reset bill is funded and a conservative
    // recovery allowance beats measured direct progress by 25%. Already unlocked access never qualifies.
    const postResetBill=positive(s.repPerDollar)?s.redPillRep/s.repPerDollar+s.redPillPrice+1e9:null;
    // The reset erases cash, so the bill must be earned again afterwards: count that time at the measured cash rate.
    // Today's worth only shows the bill is affordable now. On 2026-11-29 the old test chose a favor reset needing
    // $312.7b re-earned (~2.7h at $32M/s) over 0.95h of direct reputation.
    const postResetCashMs=positive(postResetBill)&&positive(observation.cashRate)?postResetBill/observation.cashRate*1000:null;
    const favorReset=!canDonate&&positive(s.favorToDonate)&&nonnegative(s.favorGain)&&
        s.favor+s.favorGain>=s.favorToDonate&&positive(postResetBill)&&s.worth>=Math.max(100e9,postResetBill)&&
        positive(repMs)&&postResetCashMs!==null&&recoveryMs+postResetCashMs<repMs*.75;
    return {...base,active:true,stage:cashGap===0&&(gap===0||canDonate)?'buy':gap===0?'fund':favorReset?'favor-reset':canDonate?'fund-and-work':'reputation',
        holdResets:!favorReset,allowFavorReset:favorReset,requiredRep:s.redPillRep,rep:s.rep,remainingRep:gap,worth:s.worth,
        canDonate,favor:s.favor,favorGain:s.favorGain,favorToDonate:s.favorToDonate,repPerDollar:positive(s.repPerDollar)?s.repPerDollar:null,donationCost,targetCash:target,
        // Existing stockmaster investment uses its explicit zero reserve; discretionary purchases save this target.
        reserve:target,
        repEtaMs:repMs,cashEtaMs:cashMs,postResetBill,
        reason:gap===0?'Red Pill reputation complete; purchase it':favorReset?'A funded donation-access reset beats measured direct work':
            canDonate?'Save the complete donation bill while earning Daedalus reputation':'Earn Daedalus reputation directly; donation access is not yet worth a reset'};
}

/** Rank infiltration choices by effective Daedalus reputation per unit time. */
export function redPillInfiltrationChoices(locations, plan) {
    if(!plan?.active||!['reputation','fund-and-work','fund'].includes(plan.stage))return [];
    const result=[];
    const needed=plan.canDonate?Math.min(plan.remainingRep,Math.max(0,plan.targetCash-plan.worth)*plan.repPerDollar):plan.remainingRep;
    for(const info of locations) {
        if(plan.stage==='fund'){if(positive(info.reward?.sellCash))result.push({...info,reward:{...info.reward,tradeRep:Math.min(Math.max(0,plan.targetCash-plan.worth),info.reward.sellCash)},redPillReward:'money'});continue;}
        // Trading reputation costs no money, so cap it by the remaining reputation gap, not by
        // what the remaining cash could buy.
        if(positive(info.reward?.tradeRep))result.push({...info,reward:{...info.reward,tradeRep:Math.min(plan.remainingRep,info.reward.tradeRep)},redPillReward:'reputation'});
        if(plan.canDonate&&positive(plan.repPerDollar)&&positive(info.reward?.sellCash))
            result.push({...info,reward:{...info.reward,tradeRep:Math.min(needed,info.reward.sellCash*plan.repPerDollar)},redPillReward:'money'});
    }
    return result;
}

/** Serialized native transaction: no partial donation, no basket purchases, no installation. */
export const purchaseRedPillSource = String.raw`function purchaseRedPill(ns,parent,augReset,nodeReset,factionMultiplier,allowed) {
    const result={status:'waiting'},reset=ns.getResetInfo(),name='The Red Pill';
    if(!allowed()||!ns.isRunning(parent)||reset.lastAugReset!==augReset||reset.lastNodeReset!==nodeReset)return {...result,reason:'Protected activity or reset changed'};
    const owned=ns.singularity.getOwnedAugmentations(true);
    if(owned.includes(name))return {status:'queued'};
    const p=ns.getPlayer();
    if(!p.factions.includes('Daedalus')||!ns.singularity.getAugmentationsFromFaction('Daedalus').includes(name))return {...result,reason:'Red Pill faction unavailable'};
    const price=ns.singularity.getAugmentationPrice(name),required=ns.singularity.getAugmentationRepReq(name),gap=Math.max(0,required-ns.singularity.getFactionRep('Daedalus'));
    let donation=0;
    if(gap>0) {
        if(ns.singularity.getFactionFavor('Daedalus')<ns.getFavorToDonate())return {...result,reason:'Need more native reputation'};
        let factor=factionMultiplier;try{factor=ns.getBitNodeMultipliers().FactionWorkRepGain;}catch{}
        const rate=p.mults.faction_rep*factor/1e6;
        if(!(Number.isFinite(rate)&&rate>0))return {...result,reason:'Donation conversion unavailable'};
        donation=Math.ceil(gap/rate)+1;
    }
    if(!Number.isFinite(price)||!Number.isFinite(donation)||ns.getPlayer().money<price+donation+1e9)return {...result,reason:'Complete donation and purchase budget not funded'};
    if(!allowed())return {...result,reason:'Control changed'};
    if(donation>0&&!ns.singularity.donateToFaction('Daedalus',donation))return {...result,reason:'Native donation rejected'};
    if(ns.singularity.getFactionRep('Daedalus')<required)return {...result,reason:'Native reputation still below requirement'};
    if(!allowed())return {...result,reason:'Control changed after donation'};
    return ns.singularity.purchaseAugmentation('Daedalus',name)?{status:'queued',donation,price}:{...result,reason:'Native purchase rejected'};
}
`;
