import {readDarknetReports} from '../darknet-throughput-policy.js';
/** Diagnostic: phishing cache gate ports and gate-host cache rewards to tasks/phish-gate-probe.json. @param {NS} ns */
export async function main(ns){
 const out={at:Date.now(),gate:ns.port.peek(41),lastCache:ns.port.peek(42),hosts:[]};
 try{const s=await readDarknetReports(ns);const d=new Map(s.heartbeats.map(h=>[h.host,h.difficulty]));const g=JSON.parse(out.gate).hosts;
  out.difficulties=[...d.values()].filter(Number.isFinite).sort((a,b)=>b-a).slice(0,8);
  for(const r of s.surveys)if(g.includes(r.host))out.hosts.push({host:r.host,difficulty:d.get(r.host),cacheAt:r.cacheRewards?.at??null,karma:r.cacheRewards?.totals?.karma??null,caches:r.caches});}catch(e){out.err=String(e);}
 ns.write('tasks/phish-gate-probe.json',JSON.stringify(out),'w');
}
