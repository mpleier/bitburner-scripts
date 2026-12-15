/**
 * Starts the darkweb scout from home. ns.exec on a darknet host needs a direct connection, and only home connects to
 * darkweb, so a darknet-manager.js running on a cloud server (cloud-run.js) starts this one-shot instead.
 * args[0]: JSON list of the files to copy (the manager's deployment set; must include darknet-node.js).
 * @param {NS} ns
 */
import {launchpadResultFile} from '../darknet-throughput-policy.js';
export async function main(ns){
 ns.disableLog('ALL');
 const node='darknet-node.js';
 let files;try{files=JSON.parse(ns.args[0]);}catch{files=null;}
 const finish=async(ok,reason,scoutPid=0)=>{
  try{await ns.write(launchpadResultFile,JSON.stringify({version:1,at:Date.now(),pid:ns.pid,ok,reason,scoutPid}),'w');}catch{}
  return ns.print('darknet-launchpad: '+reason);
 };
 if(!Array.isArray(files)||!files.includes(node)||!ns.serverExists('darkweb'))return finish(false,'nothing to do');
 if(!(await ns.scp(files,'darkweb','home')))return finish(false,'copy to darkweb failed');
 for(const p of ns.ps('darkweb'))if(files.includes(p.filename))ns.kill(p.pid);
 const ram=ns.getScriptRam(node,'darkweb'),free=ns.getServerMaxRam('darkweb')-ns.getServerUsedRam('darkweb');
 if(!(ram>0&&free>=ram))return finish(false,`scout needs ${ram} GB on darkweb; ${free} free`);
 const pid=ns.exec(node,'darkweb',1);
 return finish(!!pid,pid?`darkweb scout started (pid ${pid})`:'exec on darkweb rejected',pid);
}
