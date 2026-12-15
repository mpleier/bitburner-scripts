/** Diagnostic: darknet reach, scouts and heartbeat freshness to tasks/dnet-status.json. @param {NS} ns */
export async function main(ns){
 const out={at:Date.now(),host:ns.getHostname()};
 try{out.probeHome=ns.dnet.probe();}catch(e){out.probeErr=String(e);}
 const now=Date.now(),beats=ns.ls('home','tasks/dnet-').filter(f=>/^\/?tasks\/dnet-[^-]*\.json$/.test(f)||true);
 let fresh=0,stale=0,hosts=new Set();
 for(const f of beats){let r;try{r=JSON.parse(ns.read(f));}catch{continue;}if(r?.host===undefined||!Number.isFinite(r?.at))continue;
  if(now-r.at<300000){fresh++;hosts.add(r.host);}else stale++;}
 out.heartbeats={fresh,stale,freshHosts:hosts.size};
 const seen=new Set(['home']),scouts=[];const q=['home'];
 try{for(const p of ns.ps('darkweb'))scouts.push('darkweb:'+p.filename);}catch{}
 out.darkwebProcs=scouts;
 try{out.instability=ns.dnet.getDarknetInstability();}catch{}
 try{out.charisma=ns.getPlayer().skills.charisma;out.money=ns.getPlayer().money;}catch{}
 for(const f of ['tasks/dnet-cache-rewards-summary.json','tasks/dnet-phishing-gate.json'])try{out[f]=JSON.parse(ns.read(f));}catch{}
 ns.write('tasks/dnet-status.json',JSON.stringify(out),'w');
}
