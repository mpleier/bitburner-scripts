/** Reports older than a day are disposable observations, never credentials. */
export async function readDarknetReports(ns, now=Date.now()) {
 const surveys=[],heartbeats=[],navigators=[],processCache=new Map();let removed=0;
 for(const file of ns.ls('home','tasks/dnet-')){
  const survey=file.startsWith('tasks/dnet-survey-'),navigator=file.startsWith('tasks/dnet-navigator-');
  if(!survey&&!/^tasks\/dnet-[^/]+\.json$/.test(file))continue;
  try{
   const r=JSON.parse(ns.read(file));
   if(typeof r.host!=='string'||!Number.isSafeInteger(r.pid)||r.pid<=0||!Number.isFinite(r.at)||r.at>now||r.version!==((survey||navigator)?1:3))continue;
   const flight=navigator&&r.inFlight===true&&['position','radar','move'].includes(r.phase)&&Number.isFinite(r.expectedMs)&&r.expectedMs>=1000&&r.expectedMs<=600000;
   const overdue=flight&&now-r.at>r.expectedMs*3+120000;
   if(now-r.at>120000&&!flight){if(now-r.at>86400000&&removed<64){await ns.rm(file,'home');removed++;}continue;}
   if(!processCache.has(r.host)){try{processCache.set(r.host,ns.ps(r.host));}catch{processCache.set(r.host,[]);}}
   const processes=processCache.get(r.host);
   if(navigator){
    const worker=processes.find(p=>p.pid===r.pid&&p.filename==='darknet-maze.js'&&p.args?.[0]===r.target&&p.args?.[1]===JSON.stringify(r.scope));
    if(r.type!=='navigator'||!worker||!Array.isArray(r.neighbours)||!r.neighbours.includes(r.target)||!Array.isArray(r.scope)||r.scope[2]!==r.target){if(r.type==='navigator'&&!worker&&now-r.at>86400000&&removed<64){await ns.rm(file,'home');removed++;}continue;}
    if(overdue){ns.kill(r.pid);continue;}
    navigators.push({...r,navigator:true,live:true,reportedAt:r.at,at:now,mazeRequests:[{maze:r.target,scope:r.scope,at:now,progressAt:r.progressAt||0,expectedMs:r.expectedMs,active:flight}]});continue;
   }
   r.live=processes.some(p=>p.pid===r.pid&&p.filename==='darknet-node.js');
   // In-flight recovery is verified here, not trusted from a scout's claim.
   if(survey&&Array.isArray(r.mazeRequests))r.mazeRequests=r.mazeRequests.map(q=>({...q,active:q?.scope?.[3]==='(RAM Recovery)'&&processes.some(p=>p.filename==='darknet-ram.js'&&p.args?.[0]===q.maze&&p.args?.[1]===r.pid&&p.args?.[2]===JSON.stringify(q.scope))}));
   if(survey)surveys.push(r);else if(r.live)heartbeats.push(r);
  }catch{/* Disappearing hosts and incomplete writes are normal. */}
 }
 return {surveys,heartbeats,navigators};
}
export function rotatedTargets(hosts, turn) {
 const rows=[...hosts];if(!rows.length)return rows;
 const start=turn%rows.length;return rows.slice(start).concat(rows.slice(0,start));
}
/** Every darknet call that names a host is resolved against the script's OWN server: without a direct
 *  link the game answers 351 (DirectConnectionRequired) whatever the password is, so a host discovered
 *  by a remote survey can only be authenticated by a worker standing next to it. A stasis link or an
 *  installed backdoor makes a host reachable from anywhere. */
export function darknetDirectlyReachable(host, details, neighbours) {
 if (details?.hasStasisLink === true || details?.backdoorInstalled === true) return true;
 return Array.isArray(neighbours) && neighbours.includes(host);
}
/** `ns.dnet.getServerDetails()` omits the stasis/backdoor flags, but the game sets backdoorInstalled with
 *  every stasis link and both allow remote exec, so callers merge the live stasis list into the details. */
export function stasisLinkedDetails(details, host, stasisLinked = []) {
 if (!details || !Array.isArray(stasisLinked) || !stasisLinked.includes(host)) return details;
 return {...details, hasStasisLink: true};
}
/** Native reward scaling per difficulty (src/DarkNet/effects/effects.ts handleSuccessfulAuth:
 *  cache chance 0.1*1.05^d; calculatePasswordAttemptChaGain: 2.5+1.07^d; cacheFiles.ts getMoneyReward:
 *  1.2^d * 1e7, normalized to 100 value units per 1e7; DarknetServerOptions.ts getMaxRam: 16*2^floor(d/6),
 *  normalized to 16 GB). */
export function darknetTargetValue(info) {
 const d=Number.isFinite(info?.difficulty)&&info.difficulty>0?info.difficulty:0;
 const cacheChance=Math.min(1,0.1*1.05**d);
 const xp=2.5+1.07**d;
 const cacheMoney=100*1.2**d;
 const ramUnits=2**Math.floor(d/6);
 // Known-host rewards plus one frontier unit for the unknown neighbours cracking it exposes.
 return xp+cacheChance*cacheMoney+ramUnits+1;
}
const targetAlphabet=format=>format==='numeric'?10:format==='alphabetic'?52:format==='alphanumeric'?62:format==='ASCII'?95:95;
/** Expected guesses from the solvers' known behaviour: derived/dictionary models take 1-few, while
 *  feedback models need an alphabet sweep or positional/range search (see darknet-solvers.js,
 *  darknet-feedback.js and darknet-advanced.js). */
export function darknetTargetGuesses(info) {
 const model=String(info?.modelId??''),format=String(info?.passwordFormat??''),alphabet=targetAlphabet(format);
 const rawLength=Number(info?.passwordLength),length=Number.isFinite(rawLength)&&rawLength>=0?rawLength:null;
 switch(model){
  case 'ZeroLogon':case 'DeskMemo_3.1':case 'CloudBlare(tm)':case 'Pr0verFl0':case '110100100':
  case 'OrdoXenos':case 'PrimeTime 2':case 'MathML':case 'OctantVoxel':return 1;
  case 'BellaCuore':return String(info?.data??'').includes(',')?Math.min(64,Math.ceil(Math.max(1,length??6)*Math.log2(10))+1):1;
  case 'FreshInstall_1.0':case 'Laika4':return 2.5;
  case 'EuroZone Free':return 14; // 27 countries: (27+1)/2
  case 'TopPass':return 47; // 93 common passwords: (93+1)/2
  case 'PHP 5.4':{
   if(length!==null&&length>0&&length<=5){let permutations=1;for(let i=2;i<=length;i++)permutations*=i;return Math.max(1,permutations/2);}
   return Math.min(64,(length??6)+2); // RMS solver: baseline, one probe per digit, confirmation
  }
  case 'Yesn_t':return Math.min(96,alphabet+1);
  case 'DeepGreen':{const n=length??4;return Math.min(128,alphabet+Math.ceil(Math.max(1,n)*Math.log2(Math.max(2,n)))+1);}
  case 'TimingAttack':case 'RateMyPix.Auth':return Math.max(2,Math.min(256,(length??4)*alphabet/2));
  case 'AccountsManager_4.2':return Math.min(64,Math.max(1,Math.ceil(Math.min(15,length??4)*Math.log2(10))+1));
  case 'BigMo%od':return 13; // 11 coprime divisors plus confirmation
  case 'Factori-Os':return 110; // ~100 small primes plus power probes and confirmation
  case 'KingOfTheHill':{const n=Math.max(1,length??4);return n<=1?12:Math.min(400,180+Math.ceil(6*Math.log2(10)*n));}
  case 'OpenWebAccessPoint':return 8;
  case '(The Labyrinth)':return 128;
 }
 if(length===null||length===0)return 1;
 const n=Math.min(length,6);
 return Math.min(1e6,Math.max(1,alphabet**n/2));
}
/** Authentication time is proportional to 5*requiredCharisma+(difficulty+1)*100 because the
 *  player/thread factors in calculateAuthenticationTime are common to every target in one call. */
export function darknetAuthCostFactor(info) {
 const difficulty=Number.isFinite(info?.difficulty)&&info.difficulty>0?info.difficulty:0;
 const required=Number.isFinite(info?.requiredCharismaSkill)&&info.requiredCharismaSkill>0?info.requiredCharismaSkill:0;
 return Math.max(100,5*required+(difficulty+1)*100);
}
/** Keep rotation within each priority class; native sessions deploy immediately. Locked targets rank by
 *  expected value / expected cost so cheap derived/dictionary hosts come before expensive feedback models
 *  on low-value hosts; ties preserve rotation, shorter passwords and then host name deterministically. */
export function prioritizeDarknetTargets(hosts, turn, details) {
 const rows=rotatedTargets(hosts,turn).map((host,index)=>{
  try{
   const info=details(host);
   const score=darknetTargetValue(info)/(darknetTargetGuesses(info)*darknetAuthCostFactor(info));
   return {host,index,ready:info?.hasSession===true,length:Number.isFinite(info?.passwordLength)?info.passwordLength:Infinity,score:Number.isFinite(score)?score:0};
  }catch{return {host,index,ready:false,length:Infinity,score:0};}
 });
 const ready=rows.filter(r=>r.ready);
 const locked=rows.filter(r=>!r.ready).sort((a,b)=>b.score-a.score||a.length-b.length||a.index-b.index||a.host.localeCompare(b.host));
 return ready.concat(locked).map(r=>r.host);
}
export const darknetDeploymentFile='tasks/dnet-deployment.json';
/** Any top-level script may be deployed: the scout also imports shared modules without the darknet- prefix. */
export function readDarknetDeployment(raw,now=Date.now()){
 try{if(raw.length>20000)return null;const r=JSON.parse(raw);
  if(r.version!==1||!Number.isFinite(r.at)||r.at>now||now-r.at>120000||!Array.isArray(r.files)||r.files.length>64||!r.files.includes('darknet-node.js')||!r.files.every(f=>typeof f==='string'&&(/^(?:[a-z0-9-]+\.js|darknet-[a-z0-9-]+\.txt)$/.test(f)||f==='tasks/dnet-cache-context.json')))return null;
  return [...new Set(r.files)];
 }catch{return null;}
}
export const phishingReportFile=host=>'tasks/dnet-phishing-'+encodeURIComponent(host)+'.json';
const phishingSuffixes={k:1e3,m:1e6,b:1e9,t:1e12,q:1e15,Q:1e18,s:1e21,S:1e24,o:1e27,n:1e30};
function parsePhishingMessageAmount(message,pattern){
 const match=String(message??'').match(pattern);if(!match)return 0;
 const value=Number(String(match[1]).replaceAll(',',''));if(!Number.isFinite(value)||value<=0)return 0;
 const suffix=match[2]||'',factor=phishingSuffixes[suffix];return Number.isFinite(factor)?value*factor:value;
}
/** The native result only carries success/code/message (DarkNet/effects/phishing.ts): code 200 with a
 *  money or cache message, or code 455 (PhishingFailed) with no payout. In BN8 DarknetMoneyMultiplier is
 *  0, so a money message can still say "$0.00 retrieved" while success is true; paid tracks real rewards. */
export function phishingAttemptPayout(result){
 const message=result?.message;
 const nativeMoney=[result?.money,result?.moneyReward,result?.cash].find(n=>Number.isFinite(n)&&n>=0);
 const nativeXp=[result?.charismaXp,result?.charismaExp,result?.xp].find(n=>Number.isFinite(n)&&n>=0);
 const money=nativeMoney!==undefined?nativeMoney:parsePhishingMessageAmount(message,/\$\s*([0-9][0-9,]*(?:\.[0-9]+)?(?:e[+-]?\d+)?)\s*([kmbtqQsSon]?)/);
 const charismaXp=nativeXp!==undefined?nativeXp:parsePhishingMessageAmount(message,/Gained\s+([0-9][0-9,]*(?:\.[0-9]+)?(?:e[+-]?\d+)?)\s*([kmbtqQsSon]?)\s+cha xp/i);
 const cache=result?.success===true&&(result?.cache===true||/cache file/i.test(String(message??'')))?1:0;
 const karma=Number.isFinite(result?.karma)&&result.karma>=0?result.karma:Number.isFinite(result?.karmaLoss)?Math.abs(result.karmaLoss):0;
 return {money,cache,charismaXp,karma,paid:money>0||cache>0||karma>0};
}
export function recordPhishingAttempt(previous,result,{host,pid,threads,reset,started,at}){
 const same=previous?.version===1&&previous.host===host&&previous.pid===pid&&previous.nodeReset===reset.lastNodeReset&&previous.augReset===reset.lastAugReset&&previous.at<=at;
 const old=same?previous:null,valid=n=>Number.isFinite(n)&&n>=0?n:0;
 const code=String(Number.isInteger(result?.code)?result.code:'exception');
 const codes={...(old?.codes||{})};const codeKey=Object.hasOwn(codes,code)||Object.keys(codes).length<16?code:'other';codes[codeKey]=valid(codes[codeKey])+1;
 const failures={...(old?.failures||{})};if(result?.success!==true){const key=Object.hasOwn(failures,code)||Object.keys(failures).length<16?code:'other';failures[key]=valid(failures[key])+1;}
 const payout=phishingAttemptPayout(result);
 return {version:1,host,pid,threads,nodeReset:reset.lastNodeReset,augReset:reset.lastAugReset,since:old?.since??started,at,attempts:valid(old?.attempts)+1,
  successes:valid(old?.successes)+(result?.success===true?1:0),paid:valid(old?.paid)+(payout.paid?1:0),
  money:valid(old?.money)+payout.money,cache:valid(old?.cache)+payout.cache,charismaXp:valid(old?.charismaXp)+payout.charismaXp,karma:valid(old?.karma)+payout.karma,
  codes,failures,durationMs:valid(old?.durationMs)+Math.max(0,at-started)};
}
export const solverCheckpointMaxAgeMs=3600000;
/** Solver checkpoints are only resumable for a live host in the current reset, unless an active maze
 *  lease still owns them. Deleted from home; the matching lease file lives in tasks/dnet-maze-leases.json. */
export function staleSolverCheckpoint(file,raw,{now=Date.now(),reset=null,liveHosts=[],leases=[],maxAgeMs=solverCheckpointMaxAgeMs}={}){
 if(typeof file!=='string'||!/^tasks\/dnet-solver-[^/]+\.json$/.test(file))return null;
 let decoded='';try{decoded=decodeURIComponent(file.slice('tasks/dnet-solver-'.length,-'.json'.length));}catch{return null;}
 let parsed;try{parsed=JSON.parse(raw);}catch{return null;}
 if(parsed?.version!==1||!Array.isArray(parsed.scope))return null;
 const scope=parsed.scope,host=typeof scope[2]==='string'&&scope[2]?scope[2]:decoded;if(!host)return null;
 const live=liveHosts instanceof Set?liveHosts:new Set(liveHosts||[]);
 if((leases||[]).some(l=>l&&Number.isFinite(l.expiresAt)&&l.expiresAt>now&&(l.maze===host||l.host===host||l.scope?.[2]===host)))return null;
 if(reset&&Number.isFinite(reset.lastNodeReset)&&Number.isFinite(reset.lastAugReset)&&(scope[0]!==reset.lastNodeReset||scope[1]!==reset.lastAugReset))return {host,reason:'reset'};
 if(live.has(host))return null;
 const at=parsed.state?.feedback?.checkpointAt;
 if(Number.isFinite(at)&&at<=now)return now-at>maxAgeMs?{host,reason:'stale'}:null;
 return {host,reason:'untracked'};
}
/** Preserve solver Sets, Maps and integer arithmetic without leaking across puzzles. */
export function packSolverProgress(scope,state){
 const raw=JSON.stringify({version:1,scope,state},(_k,v)=>typeof v==='bigint'?{$dnet:'bigint',v:String(v)}:v instanceof Set?{$dnet:'set',v:[...v]}:v instanceof Map?{$dnet:'map',v:[...v]}:v);
 return raw.length<=250000?raw:null;
}
export function restoreSolverProgress(raw,scope){
 if(typeof raw!=='string'||raw.length>250000)return null;
 try{const saved=JSON.parse(raw,(_k,v)=>v?.$dnet==='bigint'?BigInt(v.v):v?.$dnet==='set'?new Set(v.v):v?.$dnet==='map'?new Map(v.v):v);
  return saved.version===1&&JSON.stringify(saved.scope)===JSON.stringify(scope)&&saved.state&&typeof saved.state==='object'&&!Array.isArray(saved.state)?saved.state:null;
 }catch{return null;}
}
export function createAttemptBudget(limit=8,milliseconds=10000,now=()=>Date.now()){
 let used=0;const deadline=now()+milliseconds;
 return ()=>used<limit&&now()<deadline?(used++,true):false;
}
export const lootYieldFile='tasks/dnet-loot-resize.json';
const yieldPriorities={anchor:5,navigator:4,recovery:3,cache:2,promotion:2,migration:1};
export function readLootYield(raw,now=Date.now()){
 try{const r=JSON.parse(raw);return Number.isSafeInteger(r.pid)&&r.pid>0&&Number.isFinite(r.at)&&r.at<=now&&now-r.at<=45000&&Number.isFinite(r.expiresAt)&&r.expiresAt>now&&r.expiresAt<=r.at+45000&&Object.hasOwn(yieldPriorities,r.reason)?r:null;}catch{return null;}
}
/** Ask even a single loot thread to finish its current payout before freeing RAM. */
export async function yieldDarknetLoot(ns,requiredRam,reason,now=Date.now()){
 if(!(requiredRam>0)||!Object.hasOwn(yieldPriorities,reason))return false;
 const prior=readLootYield(ns.read(lootYieldFile),now);
 if(prior&&yieldPriorities[prior.reason]>yieldPriorities[reason])return false;
 const self=ns.getHostname(),free=ns.getServerMaxRam(self)-ns.getServerUsedRam(self);
 if(free>=requiredRam)return true;
 const loot=ns.ps(self).find(p=>p.filename==='darknet-loot.js');
 if(!loot||free+loot.threads*ns.getScriptRam('darknet-loot.js',self)<requiredRam)return false;
 await ns.write(lootYieldFile,JSON.stringify({pid:loot.pid,at:now,expiresAt:now+45000,reason}),'w');
 return false;
}
export async function clearLootYield(ns,reason){
 const request=readLootYield(ns.read(lootYieldFile));if(request?.reason===reason)await ns.rm(lootYieldFile);
}
/** Administrative checkpoint timestamps never count as solver movement. */
export function solverProgressFingerprint(state){
 return JSON.stringify(state,(key,value)=>['checkpointAt','mazeProgressAt','labReports','labPath'].includes(key)?undefined:typeof value==='bigint'?{$dnet:'bigint',v:String(value)}:value instanceof Set?{$dnet:'set',v:[...value]}:value instanceof Map?{$dnet:'map',v:[...value]}:value);
}
/** Phishing caches (src/DarkNet/effects/phishing.ts) are limited to one per 3 minutes network-wide, land on whichever
 *  host's attempt first succeeds after the cooldown, and cost Karma by that host's difficulty + 1 when opened
 *  (effects/cacheFiles.ts). BN14 caches averaged ~7 Karma while difficulty-17/18 hosts were phishing. Ports are
 *  global and free: the manager publishes the hardest phishing hosts on PHISH_GATE_PORT; a worker that finds a phishing
 *  cache records the time on PHISH_CACHE_PORT. */
export const PHISH_GATE_PORT=41,PHISH_CACHE_PORT=42,PHISH_CACHE_COOLDOWN_MS=180000;
/** The `count` hardest hosts with a fresh, live phishing report. */
export function phishingCacheHosts(reports,{now=Date.now(),count=3,maxAgeMs=90000}={}){
 return (Array.isArray(reports)?reports:[]).filter(r=>r?.live&&typeof r.host==='string'&&Number.isFinite(r.difficulty)&&Number.isFinite(r.at)&&r.at<=now&&now-r.at<=maxAgeMs&&
  r.phishing?.version===1&&r.phishing.host===r.host&&Number.isFinite(r.phishing.at)&&now-r.phishing.at<=maxAgeMs)
  .sort((a,b)=>b.difficulty-a.difficulty||(Number(b.phishing.threads)||0)-(Number(a.phishing.threads)||0)||a.host.localeCompare(b.host))
  .slice(0,count).map(r=>r.host);
}
/** How long a non-selected host should hold off so a selected (harder) host takes the next phishing cache. Holds only
 *  while an attempt started now would finish inside [cooldown end, cooldown end + grace); a newer cache moves the
 *  cooldown, and an unknown last cache or a stale gate never holds. */
export function phishingCacheGateWait({self,gate,lastCacheAt,now=Date.now(),attemptMs=5000,cooldownMs=PHISH_CACHE_COOLDOWN_MS,graceMs=30000,gateMaxAgeMs=120000}={}){
 if(!gate||gate.version!==1||!Array.isArray(gate.hosts)||!gate.hosts.length||!Number.isFinite(gate.at)||gate.at>now||now-gate.at>gateMaxAgeMs)return 0;
 if(gate.hosts.includes(self)||!Number.isFinite(lastCacheAt)||lastCacheAt>now)return 0;
 // Not `attempt`: the game would bill codingcontract.attempt (10 GB) to every phishing thread.
 const due=lastCacheAt+cooldownMs,phishMs=Number.isFinite(attemptMs)&&attemptMs>0?attemptMs:5000;
 if(now+phishMs<due||now>=due+graceMs)return 0;
 return Math.max(100,Math.min(5000,due+graceMs-now));
}
/** Port operations through ns.port (v3.0.2); the top-level ns.peek/clearPort/writePort are deprecated and warn on
 *  access, so they are touched only when ns.port is missing. */
export function portOps(ns){
 const p=ns.port;
 if(p&&typeof p.peek==='function')return {peek:n=>p.peek(n),clear:n=>p.clear(n),write:(n,v)=>p.write(n,v)};
 return {peek:n=>ns.peek(n),clear:n=>ns.clearPort(n),write:(n,v)=>ns.writePort(n,v)};
}
export const launchpadResultFile='tasks/dnet-launchpad-result.json';
const darknetLaunchpadGraceMs=30000;
/** One off-home darkweb hand-off step. A signature is only accepted after the home launchpad reports that the
 *  requested launch actually succeeded. Since the result is written on home and synced to cloud hosts every ~10s,
 *  a missing or stale result waits out a grace period after the exec before treating the launch as failed. */
export function darknetLaunchpadAction({codeSignature,launchpadSignature,pending,scouting,launchpadRunning,result,now=Date.now()}){
 if(pending){
  if(launchpadRunning)return {action:'wait',signature:launchpadSignature,pending};
  if(result&&result.pid===pending.pid){
   if(result.ok===true)return {action:'confirmed',signature:pending.signature,pending:null};
   pending=null;
  }else if(Number.isFinite(pending.at)&&now-pending.at<darknetLaunchpadGraceMs)return {action:'wait',signature:launchpadSignature,pending};
  else pending=null;
 }
 if((!scouting||launchpadSignature!==codeSignature)&&!launchpadRunning)return {action:'launch',signature:launchpadSignature,pending};
 return {action:'none',signature:launchpadSignature,pending};
}
/** Keep the cache watcher when loot already has its threads or when a phishing thread still fits beside it. */
export function cacheWatcherFits({lootRam,freeRam,watcherRam=0,lootRunning=false}){
 return !(lootRam>0)||!!lootRunning||freeRam-watcherRam>=lootRam;
}
