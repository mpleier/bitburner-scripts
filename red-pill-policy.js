/** Milestone policy. Unknown measurements never justify erasing reputation. */
const positive=x=>Number.isFinite(x)&&x>0;
const nonnegative=x=>Number.isFinite(x)&&x>=0;
/** A Daedalus commitment is made when both entry requirements are expected within this window of one run. */
export const DAEDALUS_COMMIT_MS=6*3600000;
/** Runs younger than this are not committed: the 5-minute cash rate still contains the post-install casino burst. */
export const DAEDALUS_COMMIT_MIN_RUN_MS=15*60000;
function requiredHackExperience(skill,mult){
    if(!Number.isSafeInteger(skill)||skill<1||!positive(mult))return null;
    let value=Math.max(0,Math.exp((skill/mult+200)/32)-534.6);
    if(!Number.isFinite(value))return null;
    const level=exp=>Math.max(1,Math.floor(mult*(32*Math.log(exp+534.6)-200)));
    let delta=Math.max(Number.MIN_VALUE,Math.abs(value*Number.EPSILON));
    for(let i=0;i<64&&level(value)<skill;i++){value+=delta;delta*=2;}
    return Number.isFinite(value)&&level(value)>=skill?value:null;
}
function daedalusHackTarget(s){
    const raw=s?.daedalusHackTarget??s?.daedalusHackRequired??2500;
    return Number.isFinite(raw)&&raw>0?Math.floor(raw):2500;
}
function hackingXpRate(s,observation){
    const candidates=[];
    const add=(source,keys)=>{
        for(const key of keys){
            let value=source;
            for(const part of key.split('.'))value=value?.[part];
            if(value&&typeof value==='object'){
                if(value.sampling!==true&&positive(value.rate))candidates.push(value);
            }else if(positive(value))candidates.push(value);
        }
    };
    add(observation,['xpModes.xp','xpModes.income','rates.xp','hackingXpRate','hackXpRate','xpRate','xpPerSecond','hackXpPerSecond','overview.rates.xp']);
    add(s,['hackingXpRate','hackXpRate','xpRate','xpPerSecond','hackXpPerSecond','rates.xp','overview.rates.xp']);
    for(const candidate of candidates){
        const rate=typeof candidate==='number'?candidate:candidate.rate;
        if(!positive(rate))continue;
        if(typeof candidate==='object'&&Number.isFinite(candidate.at)&&Number.isFinite(s?.at)&&
            (candidate.at>s.at||s.at-candidate.at>10*60000))continue;
        return rate;
    }
    return null;
}
/** Effective post-install hacking multiplier from planned augmentation stats, or null when no projection exists. */
export function projectedHackMultiplier(s,observation={}){
    for(const value of [observation?.postInstallHackMult,s?.postInstallHackMult,observation?.projectedHackMult,s?.projectedHackMult])
        if(positive(value))return value;
    const current=positive(s?.hackMult)?s.hackMult:positive(s?.hackingMultiplier)?s.hackingMultiplier:null;
    if(current===null)return null;
    for(const value of [observation?.plannedHackMult,s?.plannedHackMult])if(positive(value))return value;
    let factor=1;
    for(const value of [observation?.plannedHackMultFactor,s?.plannedHackMultFactor,s?.postInstallHackMultFactor])
        if(positive(value)){factor=value;break;}
    if(factor===1){
        for(const list of [s?.plannedAugmentations,s?.plannedAugs,observation?.plannedAugmentations,observation?.plannedAugs]){
            if(!list)continue;
            const items=Array.isArray(list)?list:typeof list==='object'?Object.values(list):[];
            let product=1;
            for(const item of items){
                const stats=item?.stats??item;
                const value=stats?.hacking??stats?.hacking_mult??item?.hacking;
                if(positive(value))product*=value;
            }
            if(product>1){factor=product;break;}
        }
    }
    const projected=current*factor;
    return Number.isFinite(projected)&&projected>0?projected:null;
}
function daedalusHackingEta(s,observation,target){
    const mult=positive(s?.hackMult)?s.hackMult:positive(s?.hackingMultiplier)?s.hackingMultiplier:null;
    if(Number.isFinite(s?.hacking)&&s.hacking>=target)
        return {etaMs:0,currentEtaMs:0,postInstallEtaMs:null,multiplier:mult,projectedMult:null,rate:null};
    const rate=hackingXpRate(s,observation);
    if(!positive(rate))return {etaMs:null,currentEtaMs:null,postInstallEtaMs:null,multiplier:mult,projectedMult:null,rate:null};
    let currentEtaMs=null,postInstallEtaMs=null,projectedMult=null;
    if(positive(mult)&&nonnegative(s.exp)){
        const required=requiredHackExperience(target,mult);
        if(required!==null)currentEtaMs=Math.max(0,required-s.exp)/rate*1000;
        projectedMult=projectedHackMultiplier(s,observation);
        if(positive(projectedMult)&&projectedMult>mult){
            const postRequired=requiredHackExperience(target,projectedMult);
            if(postRequired!==null)postInstallEtaMs=postRequired/rate*1000;
        }
    }
    const known=[currentEtaMs,postInstallEtaMs].filter(Number.isFinite);
    return {etaMs:known.length?Math.min(...known):null,currentEtaMs,postInstallEtaMs,multiplier:mult,projectedMult,rate};
}
/** Time to a Daedalus entry requirement: combat 1,500 (one gym action at a time) or hacking 2,500 at the current
 *  XP rate, including a post-install multiplier projected from planned hacking augmentations. Minimum path wins. */
export function daedalusEntryPlan(s,observation={}){
    let combatEtaMs=null;
    if(s?.combatReady)combatEtaMs=0;
    else if(s?.combatTraining&&typeof s.combatTraining==='object'){
        let seconds=0,known=true;
        for(const k of ['strength','defense','dexterity','agility']){
            const e=s.combatTraining[k];if(!e||!nonnegative(e.need)){known=false;break;}
            if(e.need===0)continue;if(!positive(e.rate)){known=false;break;}
            seconds+=e.need/e.rate;
        }
        if(known)combatEtaMs=seconds*1000;
    }
    const targetHack=daedalusHackTarget(s),hacking=daedalusHackingEta(s,observation,targetHack);
    let etaMs=null,path=null;
    if(combatEtaMs!==null){etaMs=combatEtaMs;path='combat';}
    if(hacking.etaMs!==null&&(etaMs===null||hacking.etaMs<etaMs)){etaMs=hacking.etaMs;path='hacking';}
    return {etaMs,path,combatEtaMs,hackingEtaMs:hacking.etaMs,currentHackEtaMs:hacking.currentEtaMs,
        postInstallHackEtaMs:hacking.postInstallEtaMs,plannedHackMult:hacking.projectedMult,targetHack,xpRate:hacking.rate};
}
export function daedalusEntryEtaMs(s,observation){return daedalusEntryPlan(s,observation).etaMs;}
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
        const entryPlan=augsMet?daedalusEntryPlan(s,observation):null;
        const entryEtaMs=entryPlan?.etaMs??null,entryPath=entryPlan?.path??null;
        const cashEtaMs=!augsMet?null:s.worth>=100e9?0:positive(observation.cashRate)?(100e9-s.worth)/observation.cashRate*1000:null;
        const etaMs=entryEtaMs!==null&&cashEtaMs!==null?Math.max(entryEtaMs,cashEtaMs):null;
        const runMs=Number.isFinite(s.at)&&Number.isFinite(s.augReset)?s.at-s.augReset:Number.isFinite(s.augReset)?now-s.augReset:0;
        const limit=previousStage==='commit'?2*DAEDALUS_COMMIT_MS:DAEDALUS_COMMIT_MS;
        if(etaMs!==null&&etaMs<=limit&&(previousStage==='commit'||runMs>=DAEDALUS_COMMIT_MIN_RUN_MS))
            return {...base,active:true,stage:'commit',holdResets:true,reserve:100e9,entryEtaMs,entryPath,cashEtaMs,etaMs,
                reason:`Committed to Daedalus: ${entryPath==='hacking'?`hacking ${entryPlan.targetHack} in`:'1,500 combat in'} ~${hours(entryEtaMs)}, $100b in ~${hours(cashEtaMs)}; optional resets held`};
        const estimate=etaMs!==null?` (estimated ${hours(etaMs)}; commits within ${hours(DAEDALUS_COMMIT_MS)})`:
            augsMet?` (estimate unavailable: ${entryPath==='hacking'?'hacking':'combat'} ${entryEtaMs===null?'unknown':hours(entryEtaMs)}, cash ${cashEtaMs===null?'unknown':hours(cashEtaMs)})`:'';
        return {...base,stage:'prepare',entryEtaMs,entryPath,cashEtaMs,etaMs,reason:'Build augmentation count and entry stats before committing to Daedalus'+estimate};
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
