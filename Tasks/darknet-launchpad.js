/**
 * Starts the darkweb scout from home. ns.exec on a darknet host needs a direct connection, and only home connects to
 * darkweb, so a darknet-manager.js running on a cloud server (cloud-run.js) starts this one-shot instead.
 * args[0]: JSON list of the files to copy (the manager's deployment set; must include darknet-node.js).
 * @param {NS} ns
 */
export async function main(ns){
 ns.disableLog('ALL');
 const node='darknet-node.js';
 let files;try{files=JSON.parse(ns.args[0]);}catch{files=null;}
 if(!Array.isArray(files)||!files.includes(node)||!ns.serverExists('darkweb'))return ns.print('darknet-launchpad: nothing to do');
 if(!(await ns.scp(files,'darkweb','home')))return ns.print('darknet-launchpad: copy to darkweb failed');
 for(const p of ns.ps('darkweb'))if(files.includes(p.filename))ns.kill(p.pid);
 const ram=ns.getScriptRam(node,'darkweb'),free=ns.getServerMaxRam('darkweb')-ns.getServerUsedRam('darkweb');
 if(!(ram>0&&free>=ram))return ns.print(`darknet-launchpad: scout needs ${ram} GB on darkweb; ${free} free`);
 const pid=ns.exec(node,'darkweb',1);
 ns.print(pid?`darknet-launchpad: darkweb scout started (pid ${pid})`:'darknet-launchpad: exec on darkweb rejected');
}
