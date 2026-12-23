import {yieldDarknetLoot,clearLootYield} from './darknet-throughput-policy.js';
import {isBlankPassword} from './darknet-feedback.js';
export const ramRecoveryFile='darknet-ram.js',ramRecoveryModel='(RAM Recovery)';
export function chooseRamRecoveryThreads(blocked,available,expected,maximum=16){
 const cap=Math.max(0,Math.min(maximum,Math.floor(available)));
 if(!(blocked>0)||!Number.isFinite(blocked)||!Number.isFinite(cap)||cap<1)return 0;
 try{for(let threads=1;threads<=cap;threads++){const amount=expected(threads);if(!(amount>0)||!Number.isFinite(amount))break;if(amount>=blocked)return threads;}}catch{/* Formulas.exe is optional. */}
 return cap;
}
/** Largest blocked allocations first so one recovery worker per source host frees the most RAM. */
export function orderRamRecoveryTargets(targets){
 return [...(Array.isArray(targets)?targets:[])].sort((a,b)=>(b?.details?.blockedRam||0)-(a?.details?.blockedRam||0)||String(a?.host||'').localeCompare(String(b?.host||'')));
}
/** Pick a live scout host adjacent to the target that owns a matching recovery lease. */
export function chooseRamRecoverySource({target,surveys=[],leases=[],scope,self='home',now=Date.now()}){
 const wanted=JSON.stringify(scope);
 const candidates=[];
 for(const r of Array.isArray(surveys)?surveys:[]){
  if(!r||r.live!==true||typeof r.host!=='string'||!r.host||r.host===self||!Array.isArray(r.neighbours)||!r.neighbours.includes(target))continue;
  if(!Number.isSafeInteger(r.pid)||r.pid<=0)continue;
  const lease=(Array.isArray(leases)?leases:[]).find(l=>l&&l.host===r.host&&l.pid===r.pid&&JSON.stringify(l.scope)===wanted&&Number.isFinite(l.expiresAt)&&l.expiresAt>now);
  if(lease)candidates.push({host:r.host,pid:r.pid,lease});
 }
 return candidates.sort((a,b)=>a.host.localeCompare(b.host)||a.pid-b.pid)[0]||null;
}
/** One bounded recovery worker per source; callers supply a validated home grant. */
export async function scheduleRamRecovery(ns,host,details,scope,token,note=()=>{},password=null,options={}){
 const localHost=ns.getHostname(),self=options.sourceHost||localHost,local=self===localHost;
 if(local&&typeof ns.dnet?.probe==='function'){
  try{if(!ns.dnet.probe().includes(host))return note('not-adjacent'),0;}catch{return note('not-adjacent'),0;}
 }
 if(!(details.blockedRam>0))return note('nothing-blocked'),0;
 if(details.hasSession===false)return note('no-session'),0;
 if(!ns.fileExists(ramRecoveryFile,self))return note('worker-missing'),0;
 if(ns.ps(self).some(p=>p.filename===ramRecoveryFile))return note('already-running'),0;
 // The credential store drops blank passwords, and the caller's map predates anything cracked in this same pass,
 // including a replacement for a saved password the host just rejected.
 password=isBlankPassword(details)?'':await options.findPassword?.(host)??password;
 const ram=ns.getScriptRam(ramRecoveryFile,self),expected=n=>ns.formulas.dnet.getExpectedRamBlockRemoved(details,n,ns.getPlayer());
 const parentPid=local?ns.pid:(Number.isSafeInteger(options.parentPid)&&options.parentPid>0?options.parentPid:ns.pid);
 const freeRam=()=>ns.getServerMaxRam(self)-ns.getServerUsedRam(self);
 let threads;
 if(local){
  const lootRam=(ns.ps(self).find(p=>p.filename==='darknet-loot.js')?.threads||0)*ns.getScriptRam('darknet-loot.js',self);
  const desired=chooseRamRecoveryThreads(details.blockedRam,(freeRam()+lootRam)/ram,expected);
  if(!desired)return note('no-free-ram',{ram,lootRam}),0;
  if(!await yieldDarknetLoot(ns,desired*ram,'recovery'))return note('waiting-for-loot-to-yield',{desired}),0;
  const free=freeRam();
  threads=chooseRamRecoveryThreads(details.blockedRam,free/ram,expected);
  if(!threads)return note('no-free-ram',{free,ram}),0;
 }else{
  const free=freeRam();
  threads=chooseRamRecoveryThreads(details.blockedRam,free/ram,expected);
  if(!threads)return note('no-free-ram',{free,ram}),0;
 }
 // Sessions belong to a PID, so the worker must open its own with the stored password; without it every run ended
 // with no-session and blocked RAM never fell (BN6, 2026-11-29).
 const args=[host,parentPid,JSON.stringify(scope),token,...(typeof password==='string'?[password]:[])]; // '' is a real (blank) password
 const pid=ns.exec(ramRecoveryFile,self,threads,...args);
 note(pid?'started':'exec-failed',{threads,source:self});
 if(pid&&local)await clearLootYield(ns,'recovery');
 return pid;
}