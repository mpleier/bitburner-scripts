import {cloudEligible,cloudHostPrefix,cloudDataFile,importClosure,chooseCloudHost,cloudPurchaseRam,cloudPullFiles} from './cloud-run-policy.js';
import {claimSpending} from './spending-policy.js';
/**
 * Runs one script on a cloud server (see cloud-run-policy.js). args[0] is JSON {script, args}. Copies the script, its
 * imports and home's data files over, runs it, copies changed data files and declared outputs back every 10 s and at
 * the end, and kills the remote copy if this runner is killed. Autopilot treats this process as the script itself.
 * @param {NS} ns
 */
export async function main(ns){
 ns.disableLog('ALL');
 let req;try{req=JSON.parse(ns.args[0]);}catch{return ns.tprint('cloud-run: bad request');}
 const script=String(req?.script||'').replace(/^\//,''),args=Array.isArray(req?.args)?req.args:[];
 if(!Object.hasOwn(cloudEligible,script))return ns.print(`cloud-run: ${script} is not cloud-eligible`);
 const ram=ns.getScriptRam(script,'home');if(!(ram>0))return ns.print(`cloud-run: ${script} missing on home`);
 const servers=()=>ns.cloud.getServerNames().map(name=>({name,max:ns.getServerMaxRam(name),used:ns.getServerUsedRam(name)}));
 let host=chooseCloudHost(servers(),ram);
 if(!host){
  const names=ns.cloud.getServerNames();
  if(names.length>=ns.cloud.getServerLimit())return ns.print('cloud-run: no cloud slot free');
  const reserve=Math.max(0,Number(ns.read('reserve.txt'))||0),budget=Math.max(0,ns.getServerMoneyAvailable('home')-reserve);
  const size=cloudPurchaseRam(ram,budget,s=>ns.cloud.getServerCost(s),ns.cloud.getRamLimit());
  if(!size||!claimSpending(ns,'servers',ns.cloud.getServerCost(size)))return ns.print(`cloud-run: no affordable cloud server for ${ram} GB`);
  host=ns.cloud.purchaseServer(cloudHostPrefix,size)||null;
  if(!host)return ns.print('cloud-run: purchase failed');
  ns.print(`cloud-run: bought ${host} (${size} GB)`);
 }
 const code=importClosure(script,f=>ns.fileExists(f,'home')?ns.read(f):null);
 if(!code)return ns.print(`cloud-run: import chain of ${script} incomplete on home`);
 const data=ns.ls('home').filter(cloudDataFile);
 if(!ns.scp([...code,...data],host,'home'))return ns.print(`cloud-run: copy to ${host} failed`);
 const started=Date.now(),outputs=cloudEligible[script];
 const pid=ns.exec(script,host,1,...args);
 if(!pid)return ns.print(`cloud-run: could not start ${script} on ${host}`);
 ns.atExit(()=>{try{if(ns.isRunning(pid))ns.kill(pid);}catch{}});
 ns.print(`cloud-run: ${script} running on ${host} (pid ${pid})`);
 let since=started;
 const pull=()=>{
  const at=Date.now();
  const files=cloudPullFiles(ns.ls(host),{since,outputs,mtime:f=>ns.getFileMetadata(f,host)?.mtime});
  if(files.length)ns.scp(files,'home',host);
  since=at;
 };
 while(ns.isRunning(pid)){await ns.sleep(1000);if(Date.now()-since>=10000)pull();}
 pull();
 ns.print(`cloud-run: ${script} finished on ${host}`);
}
