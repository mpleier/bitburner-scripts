import {yieldDarknetLoot,clearLootYield} from './darknet-throughput-policy.js';
export const ramRecoveryFile='darknet-ram.js',ramRecoveryModel='(RAM Recovery)';
export function chooseRamRecoveryThreads(blocked,available,expected,maximum=16){
 const cap=Math.max(0,Math.min(maximum,Math.floor(available)));
 if(!(blocked>0)||!Number.isFinite(blocked)||!Number.isFinite(cap)||cap<1)return 0;
 try{for(let threads=1;threads<=cap;threads++){const amount=expected(threads);if(!(amount>0)||!Number.isFinite(amount))break;if(amount>=blocked)return threads;}}catch{/* Formulas.exe is optional. */}
 return cap;
}
/** One bounded recovery worker per source; callers supply a validated home grant. */
export async function scheduleRamRecovery(ns,host,details,scope,token,note=()=>{},password=null){
 const self=ns.getHostname();
 if(!(details.blockedRam>0))return note('nothing-blocked'),0;
 if(details.hasSession===false)return note('no-session'),0;
 if(!ns.fileExists(ramRecoveryFile,self))return note('worker-missing'),0;
 if(ns.ps(self).some(p=>p.filename===ramRecoveryFile))return note('already-running'),0;
 const ram=ns.getScriptRam(ramRecoveryFile,self),expected=n=>ns.formulas.dnet.getExpectedRamBlockRemoved(details,n,ns.getPlayer());
 // Freed RAM is permanent while a phishing thread's payout is not: one call frees ~0.2 GB per thread
 // (0.02 x 2 x 0.92^(difficulty+1) x (1 + charisma/100)), which repays a loot pause within minutes. So ask loot to
 // yield enough for the full thread count, not only for one thread (the scout used to run it with whatever was free).
 const lootRam=(ns.ps(self).find(p=>p.filename==='darknet-loot.js')?.threads||0)*ns.getScriptRam('darknet-loot.js',self);
 const desired=chooseRamRecoveryThreads(details.blockedRam,(ns.getServerMaxRam(self)-ns.getServerUsedRam(self)+lootRam)/ram,expected);
 if(!desired)return note('no-free-ram',{ram,lootRam}),0;
 if(!await yieldDarknetLoot(ns,desired*ram,'recovery'))return note('waiting-for-loot-to-yield',{desired}),0;
 const free=ns.getServerMaxRam(self)-ns.getServerUsedRam(self);
 const threads=chooseRamRecoveryThreads(details.blockedRam,free/ram,expected);
 if(!threads)return note('no-free-ram',{free,ram}),0;
 // Sessions belong to a PID, so the worker must open its own with the stored password; without it every run ended
 // with no-session and blocked RAM never fell (BN6, 2026-11-29).
 const args=[host,ns.pid,JSON.stringify(scope),token,...(typeof password==='string'?[password]:[])]; // '' is a real (blank) password
 const pid=ns.exec(ramRecoveryFile,self,threads,...args);
 note(pid?'started':'exec-failed',{threads});
 if(pid)await clearLootYield(ns,'recovery');
 return pid;
}
