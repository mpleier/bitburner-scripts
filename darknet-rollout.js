/** Hold replacement until in-flight one-shot helpers and native phishing work have finished. */
export async function prepareDarknetRollout(ns,host){
 const processes=ns.ps(host);
 // Stasis, cache and RAM helpers run one native call with no resumable receipt; killing them
 // would abandon the phase and force an anchor rollback. Wait for them to exit on their own.
 if(processes.some(p=>['darknet-stasis.js','darknet-cache.js','darknet-ram.js'].includes(p.filename)))return false;
 const loot=processes.find(p=>p.filename==='darknet-loot.js');
 if(!loot)return true;
 const at=Date.now(),file='tasks/dnet-loot-resize.json';
 await ns.write(file,JSON.stringify({pid:loot.pid,at,expiresAt:at+45000,reason:'navigator',purpose:'rollout'}),'w');
 await ns.scp(file,host,'home');
 return false;
}
// Home is the authority for code upgrades. Stop all observed outdated copies
// before launching replacements so peers cannot keep rolling each other back.
export async function refreshDarknetScouts(ns,files,revision,pending=new Set(),reports=null) {
 for(const entry of reports??ns.ls('home','tasks/dnet-')){
  try{
   const report=typeof entry==='string'?JSON.parse(ns.read(entry)):entry;
   if(report.version!==3||typeof report.host!=='string'||!report.pid||report.revision===revision)continue;
   const processes=ns.ps(report.host),scout=processes.find(p=>p.filename==='darknet-node.js');
   if(!scout||scout.pid!==report.pid)continue;
   if(!await prepareDarknetRollout(ns,report.host))continue;
   if(!await ns.scp(files,report.host,'home'))continue;
   for(const p of processes)if(files.includes(p.filename)&&p.filename!=='darknet-maze.js')ns.kill(p.pid);
   pending.add(report.host);
  }catch{ /* A disappearing server or incomplete report is retried next pass. */ }
 }
 for(const host of pending){
  try{
   if(ns.ps(host).some(p=>p.filename==='darknet-node.js')){pending.delete(host);continue;}
   // An old peer may have written while the first phase was stopping others.
   if(!await ns.scp(files,host,'home'))continue;
   const pid=ns.exec('darknet-node.js',host,1);
   if(pid)pending.delete(host);
   ns.print(host+': code upgrade '+(pid?'started':'waiting for RAM')+'.');
  }catch{ /* Normal discovery retries launch. */ }
 }
 return pending.size;
}
/** Relaunch darkweb's scout only when it is missing or runs other code than `revision`; a pass over an unchanged
 *  deployment must not touch its processes. Returns the revision now deployed there (null = unknown). */
export async function refreshDarkwebScout(ns,{files,codeFiles,revision,deployed,heartbeats,note,fmtRam}){
 const host='darkweb',node='darknet-node.js',processes=ns.ps(host),scout=processes.find(p=>p.filename===node);
 // A restarted manager remembers nothing, but the scout's heartbeat names the code it runs.
 if(scout&&(deployed===revision||deployed===null&&heartbeats.some(h=>h.host===host&&h.pid===scout.pid&&h.revision===revision)))return revision;
 const owned=processes.filter(p=>codeFiles.includes(p.filename));
 const free=()=>ns.getServerMaxRam(host)-ns.getServerUsedRam(host);
 const need=ns.getScriptRam(node,'home'),room=free()+owned.reduce((sum,p)=>sum+(p.threads||1)*ns.getScriptRam(p.filename,host),0);
 // Stopping helpers for a scout that still cannot start would only lose their work.
 if(!(need>0&&room>=need)){note('darkweb: scout needs '+fmtRam(need)+' RAM; at most '+fmtRam(room)+' can be freed.');return deployed;}
 if(!await ns.scp(files,host,'home'))return deployed;
 // Same code: free just enough for the scout, starting with the cache watcher.
 owned.sort((a,b)=>(b.filename==='darknet-cache-watch.js')-(a.filename==='darknet-cache-watch.js'));
 for(const p of owned){if(deployed===revision&&free()>=need)break;ns.kill(p.pid);}
 const pid=ns.exec(node,host,1);
 note(pid?'darkweb: scout started with current code.':'darkweb: scout exec rejected after refresh.');
 return pid?revision:deployed;
}
