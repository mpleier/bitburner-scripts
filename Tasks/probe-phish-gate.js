import {readDarknetReports} from '../darknet-throughput-policy.js';
/** Diagnostic: phishing cache gate ports and report fields to tasks/phish-gate-probe.json. @param {NS} ns */
export async function main(ns){
 const out={at:Date.now(),gate:ns.peek(41),lastCache:ns.peek(42)};
 try{const s=await readDarknetReports(ns);const r=s.surveys.filter(x=>x?.phishing).slice(0,3);out.sample=r.map(x=>({host:x.host,live:x.live,at:x.at,difficulty:x.difficulty,phishing:x.phishing&&{version:x.phishing.version,host:x.phishing.host,at:x.phishing.at,threads:x.phishing.threads}}));}catch(e){out.err=String(e);}
 ns.write('tasks/phish-gate-probe.json',JSON.stringify(out),'w');
}
