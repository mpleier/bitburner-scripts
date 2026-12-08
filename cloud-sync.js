import {cloudPullFiles,cloudPushFiles,cloudRunHosts,cloudSyncFile} from './cloud-run-policy.js';
/**
 * Keeps data files in step between home and every cloud-run host (see cloud-run-policy.js): every 10 s, files a cloud
 * copy changed come home, and home-side changes (autopilot's spending plan, reserve.txt, another host's output) go
 * out. Runs on a cloud-run host, so it costs no home RAM; cloud-run.js starts it. One instance across the hosts.
 * @param {NS} ns
 */
export async function main(ns){
 ns.disableLog('ALL');
 const me=ns.getHostname(),self=p=>String(p.filename).replace(/^\//,'')===cloudSyncFile;
 if(cloudRunHosts(ns).some(h=>ns.ps(h).some(p=>self(p)&&p.pid!==ns.pid)))return ns.print(`${cloudSyncFile}: already running`);
 // Per host: when it was last synced, and the files just pulled from it (not pushed straight back to it).
 const since=new Map(),pulled=new Map();
 const sync=h=>{
  const at=Date.now(),from=since.get(h)??at-60000,mine=pulled.get(h)??new Map();
  const meta=(f,host)=>{try{return ns.getFileMetadata(f,host)?.mtime;}catch{return undefined;}};
  const back=cloudPullFiles(ns.ls(h),{since:from,mtime:f=>meta(f,h),homeMtime:f=>meta(f,'home')});
  if(back.length&&ns.scp(back,'home',h))for(const f of back)mine.set(String(f).replace(/^\//,''),Date.now());
  const out=cloudPushFiles(ns.ls('home'),{since:from,pulled:mine,mtime:f=>meta(f,'home'),hostMtime:f=>meta(f,h)});
  if(out.length)ns.scp(out,h,'home');
  for(const [f,t]of mine)if(Date.now()-t>60000)mine.delete(f);
  pulled.set(h,mine);since.set(h,at);
 };
 ns.print(`${cloudSyncFile}: syncing cloud-run hosts from ${me}`);
 while(true){
  for(const h of cloudRunHosts(ns))try{sync(h);}catch(e){ns.print(`${cloudSyncFile}: ${h}: ${e}`);}
  await ns.sleep(10000);
 }
}
