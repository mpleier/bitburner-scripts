export function hackThreadsForFraction(fraction,perThread) {
 if(!Number.isFinite(fraction)||fraction<=0||!Number.isFinite(perThread)||perThread<=0)return 0;
 return Math.min(Number.MAX_SAFE_INTEGER,Math.max(0,Math.floor((Math.min(1,fraction)/perThread).toPrecision(14))));
}
export function canFitHackingJob(capacities,threads,split) {
 if(!Number.isSafeInteger(threads)||threads<=0)return false;
 const available=capacities.map(n=>Number.isFinite(n)?Math.max(0,Math.floor(n)):0);
 return (split?available.reduce((a,b)=>a+b,0):Math.max(0,...available))>=threads;
}
/** Roll back only workers launched by this batch when a later leg fails. */
export async function launchHackingBatch(items,launch,rollback,commit=()=>true) {
 const pids=[];
 try{for(const item of items){if(!item.threadsNeeded)continue;if(!await launch(item,pids)){await rollback(pids);return false;}}if(!await commit()){await rollback(pids);return false;}return true;}
 catch(error){await rollback(pids);throw error;}
}
/** Grow threads needed to restore max money after theft, without recovery padding. */
export function unpaddedGrowThreadsAfterTheft(maxMoney,cyclesNeeded,growthPercentage) {
 return Math.ceil(Math.min(maxMoney,cyclesNeeded/growthPercentage).toPrecision(14));
}
/** Game XP per thread is identical for hack/grow/weaken (calculateHackingExpGain); only time and
 * worker RAM differ: hack T / 1.85 GB, grow 3.2T / 1.9 GB, weaken 4T / 1.9 GB (Hacking.ts,
 * remote workers). Returns XP per GB-second for one thread. */
export function hackingXpPerRamSecond(action, xpPerThread, hackTimeSeconds) {
 const spec={hack:{time:1,ram:1.85},grow:{time:3.2,ram:1.9},weaken:{time:4,ram:1.9}}[action];
 if(!spec||!Number.isFinite(xpPerThread)||xpPerThread<=0||!Number.isFinite(hackTimeSeconds)||hackTimeSeconds<=0)return 0;
 return xpPerThread/(spec.time*spec.ram*hackTimeSeconds);
}
/** Weaken threads for a grow, padded once (compute from unpadded grow threads, then pad). */
export function weakenThreadsAfterGrowth(growThreads,growthHardening,weakenPotency,padding) {
 return Math.max(padding>1?2:1,Math.ceil((growThreads*growthHardening/weakenPotency*padding).toPrecision(14)));
}
