/** Diagnostic: home RAM use by script to tasks/home-ram-probe.json. @param {NS} ns */
export async function main(ns){
 const by={};for(const p of ns.ps('home')){const r=ns.getScriptRam(p.filename,'home')*p.threads;by[p.filename]=(by[p.filename]||0)+r;}
 ns.write('tasks/home-ram-probe.json',JSON.stringify({at:Date.now(),max:ns.getServerMaxRam('home'),used:ns.getServerUsedRam('home'),by:Object.entries(by).sort((a,b)=>b[1]-a[1])}),'w');
}
