/** Time saved toward a binding hacking-level requirement, priced in game skill/experience units. */
const hour=60*60*1000;
const day=24*hour;

/** Inverse of the native skill formula, including the integer-level boundary rounding. */
export function hackingExperienceForLevel(level,multiplier) {
 if(!Number.isFinite(level)||!Number.isFinite(multiplier)||multiplier<=0)return null;
 const skill=Math.floor(level);
 if(skill<1)return null;
 let value=Math.max(0,Math.exp((skill/multiplier+200)/32)-534.6);
 if(!Number.isFinite(value))return null;
 const calc=exp=>Math.max(1,Math.floor(multiplier*(32*Math.log(exp+534.6)-200)));
 let delta=Math.max(Number.MIN_VALUE,Math.abs(value*Number.EPSILON));
 for(let i=0;i<64&&calc(value)<skill;i++){value+=delta;delta*=2;}
 return Number.isFinite(value)&&calc(value)>=skill?value:null;
}

/** Validate and normalize a hacking-requirement context; malformed or unknown rate inputs fail closed. */
export function normalizeHackingRequirement(context) {
 if(!context||typeof context!=='object')return null;
 const targetLevel=Number(context.targetLevel??context.targetSkill??context.requiredLevel??context.skill??context.target);
 const multiplier=Number(context.multiplier??context.hackMult??context.hackingMultiplier??context.skillMultiplier);
 const xpPerSecond=context.xpPerSecond??context.xpRate??context.rate??context.xpPerSec;
 const rate=Number(xpPerSecond);
 if(!Number.isFinite(targetLevel)||targetLevel<1||!Number.isFinite(multiplier)||multiplier<=0||!Number.isFinite(rate)||rate<=0)return null;
 const requiredExperience=hackingExperienceForLevel(targetLevel,multiplier);
 if(!Number.isFinite(requiredExperience)||requiredExperience<0)return null;
 return {targetLevel:Math.floor(targetLevel),target:typeof context.targetName==='string'?context.targetName:typeof context.name==='string'?context.name:null,
  multiplier,xpPerSecond:rate,requiredExperience,baselineEtaMs:requiredExperience/rate*1000};
}

function multiplierGainOf(stats) {
 if(typeof stats==='number')return stats;
 if(!stats||typeof stats!=='object')return 1;
 const source=stats.stats&&typeof stats.stats==='object'?stats.stats:stats;
 return source.hacking??source.hacking_mult??1;
}

/** Evaluate one augmentation's (or chain's) hacking time saved against a fresh context. */
export function augmentationHackingTimeSaved(stats,context) {
 const c=normalizeHackingRequirement(context);if(!c)return null;
 const gain=Number(multiplierGainOf(stats));
 if(!Number.isFinite(gain)||gain<=0)return null;
 const multiplierAfter=c.multiplier*gain;
 if(!Number.isFinite(multiplierAfter)||multiplierAfter<=0)return null;
 const expAfter=hackingExperienceForLevel(c.targetLevel,multiplierAfter);
 if(!Number.isFinite(expAfter)||expAfter<0)return null;
 const expSaved=Math.max(0,c.requiredExperience-expAfter);
 const beforeMs=c.baselineEtaMs,afterMs=expAfter/c.xpPerSecond*1000,timeSavedMs=Math.max(0,beforeMs-afterMs);
 return {targetLevel:c.targetLevel,target:c.target,multiplierBefore:c.multiplier,multiplierAfter,multiplierGain:gain,
  expBefore:c.requiredExperience,expAfter,expSaved,beforeMs,afterMs,timeSavedMs,savedMs:timeSavedMs,
  fractionSaved:beforeMs>0?timeSavedMs/beforeMs:0};
}

/** Compound all augmentations installed together. Missing stats are neutral; invalid multipliers fail closed. */
export function basketHackingTimeSaved(items,context) {
 if(!Array.isArray(items))return null;
 let gain=1;
 for(const item of items){
  const value=Number(multiplierGainOf(item?.stats??item));
  if(!Number.isFinite(value)||value<=0)return null;
  gain*=value;
 }
 if(!Number.isFinite(gain)||gain<=0)return null;
 return augmentationHackingTimeSaved(gain,context);
}

/** Relative time-saved term for basket-drop and target rankings (dimensionless fraction of the wait). */
export function augmentationHackingRankValue(stats,context) {
 const result=augmentationHackingTimeSaved(stats,context);
 return result&&result.beforeMs>0?result.fractionSaved:0;
}

/** Value an install against its own recovery/rebuild and any caller-supplied stock-loss cost. */
export function hackingInstallValuation({ready=[],context,recoveryMs=0,rebuildMs=0,stockLossMs=0}={}) {
 const saved=basketHackingTimeSaved(ready,context);
 if(!saved)return null;
 const nonnegative=value=>value===Infinity?Infinity:Number.isFinite(value)&&value>0?value:0;
 const recovery=nonnegative(recoveryMs),rebuild=nonnegative(rebuildMs),stockLoss=nonnegative(stockLossMs);
 const installCostMs=recovery+rebuild+stockLoss;
 const netTimeSavedMs=Number.isFinite(installCostMs)?saved.timeSavedMs-installCostMs:-Infinity;
 return {...saved,recoveryMs:recovery,rebuildMs:rebuild,stockLossMs:stockLoss,installCostMs,netTimeSavedMs,
  paysBack:saved.timeSavedMs>installCostMs,
  turnsMonthsIntoMinutes:saved.beforeMs>=day&&saved.afterMs<=4*hour&&saved.timeSavedMs>0,
  override:saved.beforeMs>=day&&saved.afterMs<=4*hour&&saved.timeSavedMs>0&&saved.timeSavedMs>installCostMs};
}

/** Choose the binding Daedalus/world-daemon hacking requirement and current effective multiplier. */
export function bindingHackingRequirement({player,bitNodeMultipliers={},bitNodeMults=null,route='hacking',daedalusJoined=false,combatReady=false,
 redPillInstalled=false,redPillQueued=false,redPillFlag=null,xpPerSecond=null,daedalusHackLevel=2500,worldDaemonLevel=3000,targetName=null}={}) {
 if(route!=='hacking')return null;
 const base=Number(player?.mults?.hacking);
 const node=Number((bitNodeMultipliers??bitNodeMults)?.HackingLevelMultiplier??1);
 if(!Number.isFinite(base)||base<=0||!Number.isFinite(node)||node<=0)return null;
 const redPill=redPillInstalled||redPillQueued||redPillFlag===true;
 const targetLevel=(redPill||daedalusJoined||combatReady)?worldDaemonLevel:daedalusHackLevel;
 const target=targetName||(targetLevel===worldDaemonLevel?'w0r1d_d43m0n':'Daedalus');
 return normalizeHackingRequirement({targetLevel,multiplier:base*node,xpPerSecond,targetName:target});
}
