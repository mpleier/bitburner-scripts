import {cloudEligible,cloudHostPrefix,cloudDataFile,importClosure,chooseCloudHost,cloudPurchaseRam,cloudPullFiles,cloudPushFiles,cloudRunHosts,cloudSyncLeader} from './cloud-run-policy.js';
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
 const data=ns.ls('home').filter(cloudDataFile);
 if(!ns.scp([...code,...data],host,'home'))return ns.print(`cloud-run: copy to ${host} failed`);
 const started=Date.now(),outputs=spec.outputs||[];
 const pid=ns.exec(script,host,1,...args);
 if(!pid)return ns.print(`cloud-run: could not start ${script} on ${host}`);
 ns.atExit(()=>{try{if(ns.isRunning(pid))ns.kill(pid);}catch{}});
 ns.print(`cloud-run: ${script} running on ${host} (pid ${pid})`);
 // Changes on cloud copies come home; home-side data changes go out (autopilot's spending plan, reserve.txt...).
 // The lowest-pid runner syncs every cloud-run host, so a dozen runners do not each rescan ~1,200 files every 10 s.
 const since=new Map([[host,started]]),pulled=new Map();let leader=false,lastSync=started;
 const syncHost=(h,outs=[])=>{
  const at=Date.now(),from=since.get(h)??at-60000;
  const back=cloudPullFiles(ns.ls(h),{since:from,outputs:outs,mtime:f=>ns.getFileMetadata(f,h)?.mtime});
  if(back.length&&ns.scp(back,'home',h))for(const f of back)pulled.set(String(f).replace(/^\//,''),Date.now());
  const out=cloudPushFiles(ns.ls('home'),{since:from,pulled,mtime:f=>ns.getFileMetadata(f,'home')?.mtime});
  if(out.length)ns.scp(out,h,'home');
  since.set(h,at);
 };
 while(ns.isRunning(pid)){
  await ns.sleep(1000);if(Date.now()-lastSync<10000)continue;lastSync=Date.now();
  const now=cloudSyncLeader(ns.ps('home'),ns.pid);
  if(now&&!leader)for(const h of cloudRunHosts(ns))if(!since.has(h))since.set(h,Date.now()-60000);
  leader=now;
  if(leader)for(const h of cloudRunHosts(ns))syncHost(h,h===host?outputs:[]);
 }
 // Final pass for this script's own host and outputs.
 syncHost(host,outputs);
 ns.print(`cloud-run: ${script} finished on ${host}`);
}
