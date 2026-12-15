/**
 * Running a script on a cloud server instead of home. Files are per server, and these scripts coordinate through
 * files on home, so a cloud run copies the script, its import chain and home's data files to the cloud server, and
 * copies back the data files (and declared outputs) the script changed. Used when home cannot hold the script, e.g.
 * the BN1 challenge (home at most 128 GB and one core).
 */
export const cloudRunFile='cloud-run.js',cloudSyncFile='cloud-sync.js',cloudHostPrefix='cloud-run';
/** Scripts known to work this way, with the Temp outputs home needs. faction-manager.js is one-shot with no
 *  hard-coded 'home'. daemon.js runs on whatever host it starts on (daemonHost) and launches worker tools and tasks it
 *  does not import, so every script is copied (allScripts) and data files sync both ways while it runs. */
const longRunning={outputs:[],allScripts:true};
export const cloudEligible={
 'faction-manager.js':{outputs:['/Temp/affordable-augs.txt','/Temp/faction-augmentation-ownership-final.txt','/Temp/faction-augmentation-economics-final.txt']},
 // Long-running managers: every script is copied and data files sync both ways (see cloud-run.js). Process checks
 // across the scripts include cloud-run hosts. Bootstrap/lifecycle scripts (bootstrap-*, ascend, casino, cleanup), the
 // remote API agent, stanek.js (charges with its own host's threads) and farm-intelligence (kills scripts) stay home.
 ...Object.fromEntries(['daemon.js','work-for-factions.js','bladeburner.js','sleeve.js','sleeve-expansion.js','stockmaster.js','gangs.js',
  'hacknet-upgrade-manager.js','spend-hacknet-hashes.js','go.js','stats.js','darknet-manager.js','grafting-manager.js','infiltration-manager.js',
  'achievement-manager.js','reliability-manager.js','health-manager.js','soa-manager.js','contract-validation.js','corporation-manager.js'].map(s=>[s,longRunning])),
};
/** A small home that already has a cloud-run server (the BN1 128 GB challenge) keeps its RAM for the supervisors, the
 *  Remote API agent's jobs and temp scripts: an eligible manager goes to the cloud even when it would fit on home right
 *  now. Right after a reset home looked roomy, so spend-hacknet-hashes.js took 43 GB there and the agent's jobs stalled. */
export const cloudPreferredBelowHomeRam=512;
export function cloudPreferred(script,{homeMaxRam,cloudHosts}){
 return Object.hasOwn(cloudEligible,String(script).replace(/^\//,''))&&Number(homeMaxRam)<cloudPreferredBelowHomeRam&&Array.isArray(cloudHosts)&&cloudHosts.length>0;
}
/** Whether a host of `max` GB with `used` GB already in use can take a script wanting `ram` GB, under the same rule
 *  cloud-run.js places scripts: it must fit, and a script over half the host only gets an empty host to itself. */
export function cloudHostFits(max,used,ram){
 return Number.isFinite(max)&&Number.isFinite(used)&&max-used>=ram&&(ram<=max/2||used===0);
}
/** RAM a daemon on a cloud server keeps free on its host: its own helpers' room (base) plus the cloud-eligible managers
 *  not yet running anywhere, which go to the same server. Without it the daemon's workers filled the 1 TB server
 *  right after an install, every manager launch then needed a second server, and a refused purchase left sleeve,
 *  gangs, stockmaster and the hash spender unstarted. Capped so hacking keeps a share of the server.
 *  Only managers that fit beside the daemon (the host is never empty while the daemon runs) and that are expected to
 *  run count: corporation-manager.js (859 GB) can never share a 1 TB host, and a manager disabled for this BitNode or
 *  Source Files would otherwise hold RAM forever. `notApplicable` is the caller's set (or predicate) of managers that
 *  will not run; everything else counts, so managers autopilot launches and the daemon does not list (such as
 *  achievement-manager.js) keep their room. Omit it to count every placeable one. */
export function cloudManagerReserve({ram={},running=new Set(),max=0,base=128,cap=0.6,notApplicable=null}){
 const excluded=script=>!!notApplicable&&(typeof notApplicable==='function'?notApplicable(script)===true:typeof notApplicable.has==='function'?notApplicable.has(script):false);
 let pending=0;
 for(const [script,size]of Object.entries(ram))if(script!=='daemon.js'&&!running.has(script)&&Number.isFinite(size)&&size>0&&!excluded(script)&&cloudHostFits(max,1,size))pending+=size;
 return Math.max(0,Math.min(base+pending,Math.max(base,cap*max)));
}
/** cloud-run hosts reachable from home (purchased servers connect to home). */
export function cloudRunHosts(ns){try{return ns.scan('home').filter(h=>h.startsWith(cloudHostPrefix));}catch{return [];}}
/** Shared data files: tasks/*.json|txt and root *.json|txt. Temp/ holds per-run helper scripts and results, which are
 *  private to each server (copying them could overwrite another script's in-flight result). */
export function cloudDataFile(path){
 const p=String(path).replace(/^\//,'');
 return /^(tasks\/[^/]+|[^/]+)\.(json|txt)$/.test(p);
}
/** Relative imports of a script, transitively, via the given reader (null when a file is missing). */
export function importClosure(entry,read,limit=200){
 const norm=p=>String(p).replace(/^\.?\//,'').replace(/^\//,'');
 const seen=new Set(),queue=[norm(entry)];
 while(queue.length&&seen.size<limit){
  const file=queue.shift();if(seen.has(file))continue;
  const text=read(file);if(typeof text!=='string'||!text)return null;
  seen.add(file);
  const dir=file.includes('/')?file.slice(0,file.lastIndexOf('/')+1):'';
  for(const m of text.matchAll(/(?:import|export)\s[^'"`;]*?from\s*['"]([^'"]+\.js)['"]|import\(\s*['"]([^'"]+\.js)['"]\s*\)/g)){
   const spec=m[1]||m[2];if(!spec||/^[a-z]+:/i.test(spec))continue;
   let path=spec.startsWith('/')?spec.slice(1):spec.startsWith('../')||spec.startsWith('./')?dir+spec:spec;
   const parts=[];for(const part of path.split('/')){if(part==='.'||part==='')continue;if(part==='..')parts.pop();else parts.push(part);}
   queue.push(parts.join('/'));
  }
 }
 return [...seen];
}
/** The cloud-run server with the least free RAM that still fits the script (keeps large ones free). A script over half a
 *  server's size does not share it: corporation-manager.js (859 GB in BN1) took a fresh 1 TB server and left the
 *  daemon, sleeve, gangs and stockmaster no room; such a script gets an empty server to itself instead. */
export function chooseCloudHost(servers,ram){
 return (Array.isArray(servers)?servers:[]).filter(s=>typeof s?.name==='string'&&s.name.startsWith(cloudHostPrefix)&&cloudHostFits(s.max,s.used,ram))
  .sort((a,b)=>(a.max-a.used)-(b.max-b.used)||a.name.localeCompare(b.name))[0]?.name??null;
}
/** Smallest power-of-two size (at least 1 TB, room for several managers) affordable within budget, or null. A script
 *  that only fits on a server of its own may still take one it fits (ram <= size) when twice its RAM is unaffordable. */
export function cloudPurchaseRam(ram,budget,cost,maxRam){
 if(!(ram>0)||!(budget>0)||typeof cost!=='function')return null;
 const affordable=size=>{const price=cost(size);return Number.isFinite(price)&&price<=budget;};
 for(let size=1024;size<=maxRam;size*=2)if(size>=ram*2&&affordable(size))return size;
 for(let size=1024;size<=maxRam;size*=2)if(size>=ram&&affordable(size))return size;
 return null;
}
/** Files changed on the cloud server since `since` that belong back on home. */
export function cloudPullFiles(files,{since,outputs=[],mtime,homeMtime=null}){
 const wanted=new Set(outputs.map(f=>String(f).replace(/^\//,'')));
 return files.filter(f=>{const p=String(f).replace(/^\//,'');if(!(cloudDataFile(p)||wanted.has(p)))return false;const t=mtime(f);if(!(Number.isFinite(t)&&t>=since))return false;
  // Several cloud hosts hold copies of the same file. Only a copy newer than home's may replace it: after a game reload
  // every copy looked freshly written, and cloud-run-0's stale daemon-readiness.json replaced the one daemon had just
  // written on cloud-run, so autopilot never started work-for-factions.js.
  const h=homeMtime?.(f);return !(Number.isFinite(h)&&t<=h);});
}
/** Home data files changed since `since` that the cloud copy should see, except ones just pulled from it (their home
 *  mtime is the pull, not a home-side change). */
export function cloudPushFiles(files,{since,mtime,pulled=new Map(),hostMtime=null}){
 return files.filter(f=>{const p=String(f).replace(/^\//,'');if(!cloudDataFile(p))return false;const t=mtime(f);if(!(Number.isFinite(t)&&t>=since))return false;const at=pulled.get(p);if(Number.isFinite(at)&&t<=at+2000)return false;
  const c=hostMtime?.(f);return !(Number.isFinite(c)&&c>=t);});
}
/** Home data files to seed a cloud host with before a launch: ones it lacks or holds an older copy of. Several scripts
 *  share a host, so a copy newer than home's (another script's fresh write, not yet synced home) must not be
 *  overwritten by home's stale one. */
export function cloudSeedFiles(files,{exists,homeMtime,hostMtime}){
 return files.filter(f=>{if(!cloudDataFile(f))return false;if(!exists(f))return true;const h=homeMtime(f),c=hostMtime(f);return !(Number.isFinite(h)&&Number.isFinite(c)&&c>=h);});
}
/** autopilot's findScript: a cloud-run process counts as the script it runs. */
export function cloudRunScript(process){
 if(String(process?.filename).replace(/^\//,'')!==cloudRunFile)return null;
 try{return JSON.parse(process.args?.[0])?.script??null;}catch{return null;}
}
