import {cloudEligible,cloudHostPrefix,importClosure,chooseCloudHost,cloudPurchaseRam,cloudPullFiles,cloudRunHosts,cloudSyncFile,cloudSeedFiles} from './cloud-run-policy.js';
import {claimSpending} from './spending-policy.js';
/**
 * Runs one script on a cloud server (see cloud-run-policy.js). args[0] is JSON {script, args}. Copies the script, its
 * imports and home's data files over and runs it. A long-running script is left running there and this runner exits,
 * so it does not hold ~10 GB of home RAM per script; cloud-sync.js (started on a cloud-run host if none runs) carries
 * data files both ways from then on. A one-shot script is waited for and its declared outputs copied back.
 * Autopilot treats this process as the script itself while it starts.
 * @param {NS} ns
 */
export async function main(ns){
 ns.disableLog('ALL');
 let req;try{req=JSON.parse(ns.args[0]);}catch{return ns.tprint('cloud-run: bad request');}
 const script=String(req?.script||'').replace(/^\//,''),args=Array.isArray(req?.args)?req.args:[];
 if(!Object.hasOwn(cloudEligible,script))return ns.print(`cloud-run: ${script} is not cloud-eligible`);
 const spec=cloudEligible[script],ram=ns.getScriptRam(script,'home');if(!(ram>0))return ns.print(`cloud-run: ${script} missing on home`);
 const servers=()=>ns.cloud.getServerNames().map(name=>({name,max:ns.getServerMaxRam(name),used:ns.getServerUsedRam(name)}));
 let host=chooseCloudHost(servers(),ram);
 if(!host){
  const names=ns.cloud.getServerNames();
  if(names.length>=ns.cloud.getServerLimit())return ns.print('cloud-run: no cloud slot free');
  const reserve=Math.max(0,Number(ns.read('reserve.txt'))||0),budget=Math.max(0,ns.getServerMoneyAvailable('home')-reserve);
  // A long-running script also hosts its own workers there (the daemon fills spare RAM), so size for that.
  const size=cloudPurchaseRam(spec.allScripts?Math.max(ram,512):ram,budget,s=>ns.cloud.getServerCost(s),ns.cloud.getRamLimit());
  if(!size||!claimSpending(ns,'servers',ns.cloud.getServerCost(size)))return ns.print(`cloud-run: no affordable cloud server for ${ram} GB`);
  host=ns.cloud.purchaseServer(cloudHostPrefix,size)||null;
  try{ns.nuke(host);}catch{/* Purchased servers come rooted. */}
  if(!host)return ns.print('cloud-run: purchase failed');
  ns.print(`cloud-run: bought ${host} (${size} GB)`);
 }
 const code=spec.allScripts?ns.ls('home','.js').filter(f=>!/^\/?Temp\//.test(f)):importClosure(script,f=>ns.fileExists(f,'home')?ns.read(f):null);
 if(!code)return ns.print(`cloud-run: import chain of ${script} incomplete on home`);
 const meta=(f,h)=>{try{return ns.getFileMetadata(f,h)?.mtime;}catch{return undefined;}};
 const data=cloudSeedFiles(ns.ls('home'),{exists:f=>ns.fileExists(f,host),homeMtime:f=>meta(f,'home'),hostMtime:f=>meta(f,host)});
 if(!ns.scp([...code,...data],host,'home'))return ns.print(`cloud-run: copy to ${host} failed`);
 const started=Date.now(),outputs=spec.outputs||[];
 const pid=ns.exec(script,host,1,...args);
 if(!pid)return ns.print(`cloud-run: could not start ${script} on ${host}`);
 ns.print(`cloud-run: ${script} running on ${host} (pid ${pid})`);
 if(spec.allScripts){
  // One sync process for every cloud-run host, on a cloud host (no home RAM). Start it if none runs.
  const hosts=cloudRunHosts(ns);
  if(!hosts.some(h=>ns.ps(h).some(p=>String(p.filename).replace(/^\//,'')===cloudSyncFile))){
   const at=[host,...hosts.filter(h=>h!==host)].find(h=>ns.scp(cloudSyncFile,h,'home')&&ns.exec(cloudSyncFile,h,1)>0);
   ns.print(at?`cloud-run: started ${cloudSyncFile} on ${at}`:`cloud-run: could not start ${cloudSyncFile}`);
  }
  return;
 }
 // One-shot: wait, then bring back its outputs and changed data files.
 while(ns.isRunning(pid))await ns.sleep(1000);
 const back=cloudPullFiles(ns.ls(host),{since:started,outputs,mtime:f=>ns.getFileMetadata(f,host)?.mtime});
 if(back.length)ns.scp(back,'home',host);
 ns.print(`cloud-run: ${script} finished on ${host}`);
}
