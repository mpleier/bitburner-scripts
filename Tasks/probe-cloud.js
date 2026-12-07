/** Diagnostic: purchased servers and manager RAM to tasks/cloud-probe.json. @param {NS} ns */
export async function main(ns){
 const out={at:Date.now()};
 try{out.servers=ns.cloud.getServerNames().map(h=>({h,max:ns.getServerMaxRam(h),used:ns.getServerUsedRam(h)}));}catch(e){out.e1=String(e);}
 try{out.limit=ns.cloud.getServerLimit();out.maxRam=ns.cloud.getRamLimit();out.cost1T=ns.cloud.getServerCost(1024);out.cost64=ns.cloud.getServerCost(64);}catch(e){out.e2=String(e);}
 out.ram={};for(const f of ['daemon.js','faction-manager.js','work-for-factions.js','sleeve.js','stockmaster.js','autopilot.js','gangs.js','bladeburner.js','hacknet-upgrade-manager.js','spend-hacknet-hashes.js','go.js','stats.js','darknet-manager.js','grafting-manager.js','infiltration-manager.js','achievement-manager.js','reliability-manager.js','health-manager.js','soa-manager.js','contract-validation.js','remote-api-agent.js'])try{out.ram[f]=ns.getScriptRam(f,'home');}catch{}
 ns.write('tasks/cloud-probe.json',JSON.stringify(out),'w');
}
