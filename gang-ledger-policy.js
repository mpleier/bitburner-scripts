/** Evidence for gang spending and ascension decisions, kept for the current augmentation install.
 * Totals alone could not say why 182 of 197 BN10 ascension attempts were refused or where $700m of equipment went
 * while every member still owned only a bat and a vest. */
export const gangLedgerFile='tasks/gang-ledger.json';
const MAX_PURCHASES=60,MAX_REJECTIONS=12,finite=Number.isFinite;

/** Pure update. input: {reset:{lastNodeReset,lastAugReset},at, purchases?:[{member,equipmentName,actualCost,reason,type,lifetimeExpiresAt}],
 *  ascended?:string, rejection?:{name,reason,model,base,gain,loss}} */
export function updateGangLedger(previous,input){
 const {reset,at}=input||{};
 if(![reset?.lastNodeReset,reset?.lastAugReset,at].every(finite))return null;
 const same=previous?.version===1&&previous.nodeReset===reset.lastNodeReset&&previous.augReset===reset.lastAugReset;
 const purchases=(same&&Array.isArray(previous.purchases)?previous.purchases:[]).map(p=>({...p}));
 const rejections=same&&Array.isArray(previous.rejections)?previous.rejections.slice():[];
 for(const p of Array.isArray(input.purchases)?input.purchases:[]){
  if(typeof p?.member!=='string'||typeof p.equipmentName!=='string'||!finite(p.actualCost))continue;
  purchases.push({at,member:p.member,item:p.equipmentName,cost:p.actualCost,reason:typeof p.motive==='string'?p.motive:typeof p.reason==='string'?p.reason:null,
   paybackSeconds:finite(p.paybackSeconds)?Math.round(p.paybackSeconds):null,usefulSeconds:finite(p.usefulSeconds)?Math.round(p.usefulSeconds):null,
   type:typeof p.type==='string'?p.type:null,expectedLifetimeSeconds:finite(p.lifetimeExpiresAt)?Math.round((p.lifetimeExpiresAt-at)/1000):null,wipedAt:null});
 }
 // Ascension wipes upgrades, not augmentations.
 if(typeof input.ascended==='string')for(const p of purchases)
  if(p.member===input.ascended&&p.wipedAt===null&&p.type!=='Augmentation'){p.wipedAt=at;p.livedSeconds=Math.round((at-p.at)/1000);}
 const r=input.rejection;
 if(r&&typeof r.name==='string'&&typeof r.reason==='string')
  rejections.push({at,name:r.name,reason:r.reason,model:typeof r.model==='string'?r.model:null,base:finite(r.base)?r.base:null,gain:finite(r.gain)?r.gain:null,loss:finite(r.loss)?r.loss:null});
 const kept=purchases.slice(-MAX_PURCHASES),wiped=kept.filter(p=>p.wipedAt!==null);
 return {version:1,nodeReset:reset.lastNodeReset,augReset:reset.lastAugReset,at,purchases:kept,rejections:rejections.slice(-MAX_REJECTIONS),
  summary:{spent:kept.reduce((s,p)=>s+p.cost,0),wiped:wiped.reduce((s,p)=>s+p.cost,0),
   wipedBeforeExpectedLifetime:wiped.filter(p=>finite(p.expectedLifetimeSeconds)&&p.livedSeconds<p.expectedLifetimeSeconds).reduce((s,p)=>s+p.cost,0)}};
}
export async function appendGangLedger(ns,input){
 try{let old=null;const raw=ns.read(gangLedgerFile);if(raw&&raw.length<=200000)try{old=JSON.parse(raw);}catch{}
  const next=updateGangLedger(old,input);if(next)await ns.write(gangLedgerFile,JSON.stringify(next),'w');return next;
 }catch{return null;}
}
/** The threshold the pre-ascension re-check must use: the one the planner screened with. */
export function gangAscensionRecheckBase(economics,plannerBase){
 return economics?.model==='first-ascension'?1.001:plannerBase;
}
/** Weighted geometric-mean multiplier gain, as chooseGangAscensions ranks it. */
export function gangAscensionGain(result,stats,name){
 const weights=Array.isArray(stats)?Object.fromEntries(stats.map(k=>[k,1])):stats?.[name]||{};
 const entries=Object.entries(weights).filter(([k,w])=>['hack','str','def','dex','agi','cha'].includes(k)&&finite(w)&&w>0);
 if(!result||!entries.length)return null;
 const total=entries.reduce((s,[,w])=>s+w,0);
 return Math.exp(entries.reduce((s,[k,w])=>s+w*Math.log(Math.max(1,Number(result[k])||1)),0)/total);
}
