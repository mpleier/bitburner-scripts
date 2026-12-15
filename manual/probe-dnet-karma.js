/** Diagnostic: darknet cache karma by host from home's per-host reports to tasks/dnet-karma-probe.json. @param {NS} ns */
export async function main(ns){
 const out={at:Date.now(),hosts:[]};
 for(const f of ns.ls('home','tasks/dnet-')){
  if(!f.endsWith('.json')||f.includes('cache-rewards-summary'))continue;
  let r;try{r=JSON.parse(ns.read(f));}catch{continue;}
  const c=r.cacheRewards;
  out.hosts.push({file:f.slice(0,60),host:r.host??null,difficulty:r.details?.difficulty??r.difficulty??null,depth:r.details?.depth??r.depth??null,keys:Object.keys(r).slice(0,20),opened:c?.opened??null,karma:c?.totals?.karma??null,at:r.at??null});
 }
 ns.write('tasks/dnet-karma-probe.json',JSON.stringify(out),'w');
}
