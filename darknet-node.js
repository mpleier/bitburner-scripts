import {navigatorFile,scheduleNavigator,chooseMazeThreads} from './darknet-navigator-policy.js';
import {charismaGate} from './darknet-charisma-policy.js';
import {ramRecoveryFile,ramRecoveryModel,scheduleRamRecovery} from './darknet-ram-policy.js';
import {prioritizeDarknetTargets,darknetDeploymentFile,readDarknetDeployment,packSolverProgress,restoreSolverProgress,createAttemptBudget,yieldDarknetLoot,readLootYield,clearLootYield,solverProgressFingerprint,darknetDirectlyReachable,stasisLinkedDetails} from './darknet-throughput-policy.js';
import {createDarknetCredentials} from './darknet-credentials.js';
import {AUTH_FAILURE,TIMED_OUT,RETRY_AFTER_MS,DARKNET_CODE_FILES,candidatePasswords,timeoutBackoffMs} from './darknet-crack-policy.js';
import {emptyClues,parseClueText,parseLogClues,mergeClues,clueCandidatePasswords,filterClueCandidates} from './darknet-clues.js';
import { surveyFile, stormRequestFile } from './darknet-storm-policy.js';
import {serviceDarknetAnchor,anchorRequestFile} from './darknet-anchor-policy.js';
import {mazeLeaseOwned,readMazeLease,mazeLeaseIdentity} from './darknet-development-policy.js';
/** Runs on authenticated darknet servers, scouts outward, and tries exact-match candidates. */
import {candidatePasswordTurn,isBlankPassword,solveFeedbackPassword,supportsFeedbackModel,isStalledScout,dictionaryWords,passwordLengthMatches,passwordFormatMatches,modelUsesPuzzleInput} from './darknet-solvers.js';
import { stockSignalFile, chooseStockPromotion } from './darknet-stock-policy.js';
import { frontierFile, chooseMigrationTarget } from './darknet-migration-policy.js';
export function createDarknetProgressReporter(publish, now=()=>Date.now()) {
  let last=-Infinity;
  return async () => {
    const at=now();if(at>=last && at-last<30000)return false;
    try { await publish(true);last=now();return true; } catch { return false; }
  };
}
/** Keep the cache watcher when loot already has its threads or when a phishing thread still fits beside it. */
export function cacheWatcherFits({lootRam,freeRam,watcherRam=0,lootRunning=false}){
 return !(lootRam>0)||!!lootRunning||freeRam-watcherRam>=lootRam;
}
export async function main(ns) {
  const credentials = createDarknetCredentials(ns);
  const candidateFile = "darknet-candidates.txt";
  const nodeFile = "darknet-node.js";
  // Heavy calls live in helpers so this scout fits low-RAM servers (darkweb has
  // 16 GB): loot = openCache + phishingAttack, stasis = one-shot setStasisLink.
  const lootFile = "darknet-loot.js";
  const stasisFile = "darknet-stasis.js";
  const cacheFile = "darknet-cache.js";
  const watcherFile = "darknet-cache-watch.js";
  const promoteFile = 'darknet-promote.js';
  const migrateFile = 'darknet-migrate.js';
  const codeFiles = DARKNET_CODE_FILES;
  let lastMigration = 0;
  let lastLootResize = Date.now();
  const reportedHints = new Map();
  // Retry when the shared credential or candidate files change, not on every mutation.
  const attemptedInputs = new Map();
  const heartbleedAt = new Map(),rejectedCredentials=new Map(),charismaBlocked=new Map();
  let targetTurn=0;let takeAttempt=()=>true;
  let attemptGuard=async()=>true;const solverScopes=new Map();
  const checkpointVersions=new Map(),checkpointOwnership=new Map();
  const nilProgress = new Map();
  const mazeRequests=new Map(),ramSchedule=new Map();let lastMazeSurvey=0;
  const clueState=emptyClues(),savedNamedClues=new Set(),clueFileText=new Map();
  let candidateHost = null;
  // Every ns call is logged by default; keep only what this script prints.
  ns.disableLog("ALL");

  const waitForNetworkChange = async (ms) => {
    if (typeof ns.dnet?.nextMutation !== 'function') return ns.sleep(ms);
    let mutation;
    try { mutation = ns.dnet.nextMutation(); } catch { return ns.sleep(ms); }
    if (!mutation || typeof mutation.then !== 'function') return ns.sleep(ms);
    const next = Promise.resolve(mutation).then(() => {}, () => {});
    return Promise.race([next, ns.sleep(ms)]);
  };

  const hashText = (text) => {
    let h = 5381;
    for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
    return `${text.length}:${h}`;
  };
  const startupRevision = codeFiles.filter(file => ns.fileExists(file, ns.getHostname())).map(file => hashText(ns.read(file))).join('|');
  // Last state copied to each neighbour, so files are only re-sent when they change.

  // Only print a status line when it changes.
  const lastNote = new Map();
  const note = (key, message) => {
    if (lastNote.get(key) === message) return;
    lastNote.set(key, message);
    ns.print(message);
  };
  const heartbeatFile = `tasks/dnet-${encodeURIComponent(ns.getHostname())}.json`;
  let lastHeartbeat = 0;
  const heartbeat = async () => {
    if (Date.now() - lastHeartbeat < 30_000) return;
    const info = ns.dnet.getServerDetails(ns.getHostname());
    await ns.write(heartbeatFile, JSON.stringify({ host: ns.getHostname(), pid: ns.pid, at: Date.now(), version: 3,
      depth: info.depth, difficulty: info.difficulty, revision: startupRevision }), 'w');
    try { await ns.scp(heartbeatFile, 'home', ns.getHostname()); } catch { /* local heartbeat still helps adjacent scouts */ }
    lastHeartbeat = Date.now();
  };

  const harvestNamedClues = async () => {
    for (const row of clueState.named) {
      if (!row?.host || !row.password) continue;
      const key = row.host + '\0' + row.password;
      if (savedNamedClues.has(key) || savedNamedClues.size >= 2048) continue;
      try { await credentials.save(row.host, row.password); savedNamedClues.add(key); } catch { /* retry next pass */ }
    }
  };
  const harvestClueText = async (text, contextHost = null) => {
    mergeClues(clueState, parseClueText(text, { host: contextHost }));
    await harvestNamedClues();
  };
  const harvestClueLogs = async (host, logs) => {
    mergeClues(clueState, parseLogClues(logs, { host }));
    await harvestNamedClues();
  };

  const survey = async (busy, stormHoldId = null) => {
    const host = ns.getHostname(), files = ns.ls(host), info = ns.dnet.getServerDetails(host);
    for (const file of files.filter(file => typeof file === 'string' && file.endsWith('.data.txt')).slice(0, 64)) {
      try {
        const text = ns.read(file);
        if (clueFileText.get(file) === text) continue;
        clueFileText.set(file, text);
        await harvestClueText(text);
      } catch { /* missing or unreadable clue file */ }
    }
    await harvestNamedClues();
    let cacheRewards=null;try{cacheRewards=JSON.parse(ns.read('tasks/dnet-cache-rewards-'+encodeURIComponent(host)+'.json'));}catch{}
    // Cache receipts are per-host; a global last-cache marker would make unrelated hosts
    // look pending and block reward coverage (and therefore StormSeed).
    const lastCacheAt=Number.isFinite(cacheRewards?.at)&&cacheRewards.host===host?cacheRewards.at:0;
    let phishing=null;try{phishing=JSON.parse(ns.read('tasks/dnet-phishing-'+encodeURIComponent(host)+'.json'));}catch{}
    let ramResult=null;try{ramResult=JSON.parse(ns.read('tasks/dnet-ram-result.json'));}catch{}
    const priorityHandoff=!!readLootYield(ns.read('tasks/dnet-loot-resize.json'));
    const workReasons=[...new Set([...(priorityHandoff?['priority RAM handoff']:[]),...ns.ps(host).filter(p=>[cacheFile,stasisFile,migrateFile,ramRecoveryFile,navigatorFile,lootFile].includes(p.filename)).map(p=>p.filename===cacheFile?'cache collection':p.filename===stasisFile?'anchor/stasis':p.filename===ramRecoveryFile?'RAM recovery':p.filename===navigatorFile?'maze navigation':p.filename===lootFile?'loot':'migration'),...([...mazeRequests.values()].some(r=>r.owned&&r.scope?.[3]!==ramRecoveryModel&&Date.now()-r.at<90000)?['cracking']:[]),...(stormHoldId?['maintenance hold']:[])])];
    const report = { charismaBlocked:[...charismaBlocked.values()].filter(t=>Date.now()-t.at<=120000).slice(0,16),workReasons,phishing,rooted:typeof ns.hasRootAccess==="function"&&ns.hasRootAccess(host),depth:info.depth,modelId:info.modelId,passwordLength:info.passwordLength,passwordFormat:info.passwordFormat,data:info.data,isStationary:info.isStationary,hasSession:info.hasSession,maxRam:ns.getServerMaxRam(host),cacheRewards, lastCacheAt, stormHoldId, solverProgress:hashText(solverProgressFingerprint({feedback:[...nilProgress],candidates:[...attemptedInputs].map(([host,state])=>[host,state.signature,state.cursor])})), version: 1, host, pid: ns.pid, at: Date.now(), busy:busy||priorityHandoff||[...mazeRequests.values()].some(r=>r.owned&&Date.now()-r.at<90000),
      mazeRequests:[...mazeRequests.values()].slice(0,8),blockedRam: info.blockedRam,ramRecovery:{schedule:[...ramSchedule.values()].slice(-8),result:ramResult}, caches: files.filter(file => file.endsWith('.cache')).length,
      contractFiles: files.filter(file => file.endsWith('.cct')).sort(),
      contracts: files.filter(file => file.endsWith('.cct')).length, seed: files.includes('STORM_SEED.exe'),
      clues: clueState,
      neighbours: ns.dnet.probe().filter(name => name !== host) };
    const file = surveyFile(host);
    await ns.write(file, JSON.stringify(report), 'w');
    try { await ns.scp(file, 'home', host); } catch { /* stale reports block storms */ }
  };

  const reportProgress=createDarknetProgressReporter(async busy=>{await heartbeat();await survey(busy);});
  // authenticate() and heartbleed() both finish faster with more script threads, and the speed is
  // the calling script's thread count. This scout stays at one thread so the loot helper keeps its
  // RAM, so network calls are delegated to a small worker sized to whatever RAM is free right now.
  const authWorker = 'darknet-auth.js', bleedWorker = 'darknet-bleed.js';
  let workerSerial = 0;
  const hostFreeRam = () => { try { const host = ns.getHostname(); return ns.getServerMaxRam(host) - ns.getServerUsedRam(host); } catch { return 0; } };
  const workerThreads = (file, extraRam = 0) => {
    try { const ram = ns.getScriptRam(file, ns.getHostname()); const cap = file === authWorker || file === bleedWorker ? 32 : 8; return ram > 0 ? Math.min(cap, Math.floor((hostFreeRam() + extraRam) / ram)) : 0; } catch { return 0; }
  };
  const runWorker = async (file, threads, values) => {
    const output = '/Temp/dnet-call-' + ns.pid + '-' + (++workerSerial) + '.json';
    let pid = 0;
    try { pid = ns.exec(file, ns.getHostname(), threads, ...values, output); } catch { return null; }
    if (!pid) return null;
    const deadline = Date.now() + 180000;
    while (Date.now() < deadline && ns.isRunning(pid)) await ns.sleep(20);
    let result = null;
    try { result = JSON.parse(ns.read(output) || 'null'); } catch { result = null; }
    try { ns.rm(output, ns.getHostname()); } catch { }
    return result;
  };
  // Fewer threads than this cannot beat the worker spawn and file handoff.
  const threadedCall = async (file, values, direct, minimumThreads = 4) => {
    const threads = workerThreads(file);
    if (threads < minimumThreads) return direct();
    const result = await runWorker(file, threads, values);
    return result || direct();
  };
  // A worker's successful authenticate grants the session to the worker, not to this scout.
  const claimSession = async (host, password) => {
    try { if (ns.dnet.connectToSession(host, password).success) return { success: true, code: 200, message: 'session claimed' }; } catch { }
    try { return await ns.dnet.authenticate(host, password); } catch (error) { return { success: false, code: 500, message: String(error) }; }
  };
  // A feedback solve issues many authenticate + heartbleed round trips. When borrowing the loot
  // helper's RAM buys a multi-threaded network call, pause it for this bounded pass and put it
  // back afterwards; nothing else ever shrinks the helper.
  const withLootPaused = async fn => {
    const host = ns.getHostname();
    let loot = null;
    try { loot = ns.ps(host).find(p => p.filename === lootFile) || null; } catch { loot = null; }
    if (!loot) return fn();
    const helperRam = (loot.threads || 1) * (ns.getScriptRam(lootFile, host) || 0);
    if (workerThreads(authWorker) >= 4 || workerThreads(authWorker, helperRam) < 4) return fn();
    let stopped = false;
    try { stopped = ns.kill(loot.pid); } catch { stopped = false; }
    if (!stopped) return fn();
    note(host + ':solve', host + ': loot paused for this solve so authentication can use ' + workerThreads(authWorker) + ' threads.');
    try { return await fn(); }
    finally {
      try { if (!ns.ps(host).some(p => p.filename === lootFile)) ns.exec(lootFile, host, loot.threads || 1); } catch { }
    }
  };
  // Server details can be sparse: for many models the hint and the puzzle data only appear in the
  // scraped log lines. Mine them once per host and puzzle shape so both the candidate path and the
  // feedback path receive the same inputs, instead of probing blind (or trying an empty password).
  const minedDetails = new Map();
  const mineDetails = async (host, info) => {
    if (!modelUsesPuzzleInput(info?.modelId)) return info;
    const needData = !String(info?.data ?? '').trim(), needHint = !String(info?.passwordHint ?? '').trim();
    if (!needData && !needHint) return info;
    const key = [host, info?.modelId, info?.passwordLength, info?.passwordFormat].join('|'), now = Date.now();
    let cached = minedDetails.get(key);
    if (!cached || now - cached.at > 120000) {
      let data = '', hint = '';
      try {
        const scraped = await readLogs(host, { peek: true, logsToCapture: 200 });
        for (const line of [...(scraped?.logs || [])].reverse()) {
          const record = typeof line === 'string' ? JSON.parse(line) : line;
          if (!data && typeof record?.data === 'string' && record.data.trim()) data = record.data;
          if (!hint && typeof record?.message === 'string' && record.message.trim()) hint = record.message;
        }
      } catch { /* fall back to the server-provided details */ }
      cached = { at: now, data, hint };
      minedDetails.set(key, cached);
    }
    if (!cached.data && !cached.hint) return info;
    return { ...info, data: needData ? cached.data : info.data, passwordHint: needHint ? cached.hint : info.passwordHint };
  };

  const targetLogOwned=async host=>{const request=mazeRequests.get(host);return !request||await mazeLeaseOwned(ns,request.scope);};
  const readLogs=async (host,options)=>{
    if(!await targetLogOwned(host))return {success:false,code:409,logs:[],message:'Waiting for target grant'};
    await reportProgress();
    try {
      const result=await threadedCall(bleedWorker,[host,JSON.stringify(options||{})],()=>ns.dnet.heartbleed(host,options));
      if(result?.logs?.length)await harvestClueLogs(host,result.logs);
      return result;
    }
    finally { await reportProgress(); }
  };
  const readCandidates = () => [...new Set(ns.read(candidateFile).split(/\r?\n/).map(x => x.trim()).filter(x => x && !x.startsWith("#")))];
  const candidatesFor = (info, words, host = candidateHost) => {
    const withClues = [...words, ...clueCandidatePasswords(clueState, info, host)];
    return filterClueCandidates(candidatePasswords(info, withClues), clueState, host);
  };
  // v3 renamed ns.formatRam -> ns.format.ram; use whichever exists.
  const fmtRam = (v) => {
    try { if (ns.format && typeof ns.format.ram === "function") return ns.format.ram(v); } catch {}
    try { return ns.formatRam(v); } catch {}
    return `${Number(v).toFixed(2)}GB`;
  };
  // getServerDetails() omits the stasis/backdoor flags; both allow remote exec, so read the live links.
  const stasisLinked = () => { try { return ns.dnet.getStasisLinkedServers(); } catch { return []; } };
  const executionState = (host) => {
    try {
      const d = stasisLinkedDetails(ns.dnet.getServerDetails(host), host, stasisLinked());
      if (d?.isOnline === false) return {ready:false,reason:'offline'};
      let directHosts=[];try{directHosts=ns.dnet.probe();}catch{}
      if (!darknetDirectlyReachable(host, d, directHosts)) return {ready:false,reason:'not directly connected'};
      if (d?.hasSession === false) return {ready:false,reason:'no authenticated session'};
      return {ready:true,reason:'session ready'};
    } catch (error) { return {ready:false,reason:'session check unavailable: '+String(error)}; }
  };
  // Result codes are numeric (DarknetResponseCodeType): 401 = wrong password,
  // 408 = request timed out (password may or may not have been right).
  // The caller already holds fresh server details for this host; re-fetching them per attempt costs
  // a native round trip on every guess, so reuse the known snapshot whenever it is available.
  const darknetInstability = () => {
    try {
      if (typeof ns.dnet?.getDarknetInstability !== 'function') return null;
      const value = ns.dnet.getDarknetInstability();
      if (!value || typeof value !== 'object') return null;
      const chance = Number(value.authenticationTimeoutChance), multiplier = Number(value.authenticationDurationMultiplier);
      return { authenticationTimeoutChance: Number.isFinite(chance) ? Math.max(0, Math.min(1, chance)) : 0,
        authenticationDurationMultiplier: Number.isFinite(multiplier) && multiplier >= 1 ? multiplier : 1 };
    } catch { return null; }
  };
  const tryPassword = async (host, password, known) => {
    try {
      const details = known ?? ns.dnet.getServerDetails(host);
      if (!passwordLengthMatches(details, password))
        return {success:false,code:AUTH_FAILURE,message:'Candidate length mismatch'};
    } catch { }
    let result;
    for (let tries = 0; tries < 3; tries++) {
      if(!await attemptGuard()||!takeAttempt())return result||{success:false,code:408,message:"Target turn budget reached"};
      await reportProgress();
      try {
        const threads = workerThreads(authWorker);
        if (threads >= 4) {
          const delegated = await runWorker(authWorker, threads, [host, password]);
          result = delegated ? (delegated.success ? await claimSession(host, password) : delegated) : await ns.dnet.authenticate(host, password);
        } else result = await ns.dnet.authenticate(host, password);
      }
      finally { await reportProgress(); }
      if (result.success || Number(result.code) !== TIMED_OUT) break;
      // 408 is retryable: keep solver progress and back off according to current instability.
      const delay = timeoutBackoffMs(darknetInstability(), tries);
      if (delay > 0) await ns.sleep(delay);
    }
    return result;
  };
  // One exec and one file handoff can cover several candidates, which is most of the per-guess
  // overhead on dictionary hosts. Returns null when a batch would not beat a direct attempt.
  const tryPasswordBatch = async (host, passwords, info) => {
    if (!Array.isArray(passwords) || passwords.length < 2) return null;
    const threads = workerThreads(authWorker);
    if (threads < 4) return null;
    let details = info;
    if (!details) { try { details = ns.dnet.getServerDetails(host); } catch { details = null; } }
    const batch = passwords.slice(0, 8).filter(password => passwordLengthMatches(details, password));
    if (batch.length < 2) return null;
    if (!await attemptGuard()) return null;
    let granted = 0;
    for (let i = 0; i < batch.length; i++) if (!takeAttempt()) break; else granted++;
    if (!granted) return null;
    const send = batch.slice(0, granted);
    await reportProgress();
    const delegated = await runWorker(authWorker, threads, [host, JSON.stringify(send)]);
    await reportProgress();
    if (!delegated) return null;
    if (!delegated.success) return { success: false, code: Number(delegated.code) || AUTH_FAILURE, tried: Number(delegated.tried) || send.length };
    const password = String(delegated.password ?? send[0]);
    const session = await claimSession(host, password);
    return session?.success ? { ...session, password } : session;
  };

  const trySavedPassword = async (host, password, info) => {    const formatOk = !password || passwordFormatMatches(info, password);
    if (!passwordLengthMatches(info, password) || !formatOk)
      return {success:false,code:AUTH_FAILURE,message:'Candidate length mismatch'};
    // Native reconnect has no authentication delay. Stationary/story servers retain the normal path.
    if (info.isStationary === false && password.length <= 100) {
      try { if (ns.dnet.connectToSession(host, password).success) return { success: true, code: 200 }; }
      catch { /* Old API or missing access: authenticate normally. */ }
    }
    return tryPassword(host, password, info);
  };

  const authenticate = async (host,info,saved,candidates) => {
    attemptGuard=async()=>true;
    if(info.hasSession){charismaBlocked.delete(host);return authenticateTurn(host,info,saved,candidates);}
    if(info.modelId==='(The Labyrinth)'&&ns.hasRootAccess(host)){mazeRequests.delete(host);charismaBlocked.delete(host);return true;}    let scope=null;
    try{const c=JSON.parse(ns.read('tasks/dnet-cache-context.json'));if([c.nodeReset,c.augReset].every(Number.isFinite))scope=[c.nodeReset,c.augReset,host,info.modelId,info.passwordLength,info.passwordFormat,info.data];}catch{}
    // Only native wrong-password responses invalidate this puzzle's saved credential.
    if(scope&&!isBlankPassword(info)&&typeof saved==='string'){
      const identity=JSON.stringify(scope),rejected=rejectedCredentials.get(host);
      if(rejected?.identity!==identity||rejected.password!==saved){
        const result=await trySavedPassword(host,saved,info);
        if(result?.success){rejectedCredentials.delete(host);nilProgress.delete(host);if(mazeRequests.delete(host))await survey(false);return true;}
        if(Number(result?.code)!==AUTH_FAILURE)return false;
        rejectedCredentials.set(host,{identity,password:saved});
      }
      candidates=candidates.filter(password=>password!==saved);saved=undefined;
    }
    if(!isBlankPassword(info)&&charismaGate(info,ns.getPlayer().skills.charisma,supportsFeedbackModel(info))){
      const changed=mazeRequests.delete(host);checkpointOwnership.delete(host);
      charismaBlocked.set(host,{host,modelId:info.modelId,required:info.requiredCharismaSkill,at:Date.now()});
      note(host+':charisma',host+': needs '+info.requiredCharismaSkill+' Charisma before feedback solving.');
      if(changed||Date.now()-lastMazeSurvey>=15000){await survey(false);lastMazeSurvey=Date.now();}
      return false;
    }
    charismaBlocked.delete(host);
    if(info.modelId==='(The Labyrinth)'){
      if(!scope)return false;
      const source=ns.getHostname(),processes=ns.ps(source);
      if(processes.some(p=>p.filename===navigatorFile&&p.args?.[0]===host&&p.args?.[1]===JSON.stringify(scope))){mazeRequests.delete(host);return false;}
      const ram=ns.getScriptRam(navigatorFile,source),loot=processes.find(p=>p.filename===lootFile);
      let capacity=ns.getServerMaxRam(source)-ns.getServerUsedRam(source)+(loot?loot.threads*ns.getScriptRam(lootFile,source):0);
      // Labyrinth first: when the navigator does not fit, evict the loot collector instead of waiting.
      // Cache work resumes once the maze is solved, so spending its RAM here is the cheap trade.
      if(ram>0&&capacity<ram&&loot){try{ns.kill(loot.pid);}catch{}capacity=ns.getServerMaxRam(source)-ns.getServerUsedRam(source);}
      if(!(ram>0)||capacity<ram){mazeRequests.delete(host);note(host+':maze-ram',host+': waiting for a navigator source with enough RAM.');return false;}
      const grant=await readMazeLease(ns,scope);
      let expectedMs=null;
      try{const threads=chooseMazeThreads(Math.min(64,Math.floor(capacity/ram)),n=>ns.formulas.dnet.getAuthenticateTime(info,n,ns.getPlayer()));const quote=ns.formulas.dnet.getAuthenticateTime(info,threads,ns.getPlayer());if(Number.isFinite(quote)&&quote>0)expectedMs=quote;}catch{}
      mazeRequests.delete(host);mazeRequests.set(host,{maze:host,scope,at:Date.now(),progressAt:0,owned:!!grant,expectedMs});
      if(Date.now()-lastMazeSurvey>=15000){await survey(!!grant);lastMazeSurvey=Date.now();}
      if(grant)await scheduleNavigator(ns,host,scope,ns.pid);
      return false;
    }
    const coordinated=scope&&!isBlankPassword(info)&&typeof saved!=='string',shared=coordinated;
    const file='tasks/dnet-solver-'+encodeURIComponent(host)+'.json';
    if(coordinated){
      const identity=JSON.stringify(scope);if(solverScopes.get(host)!==identity){nilProgress.delete(host);attemptedInputs.delete(host);checkpointVersions.delete(host);solverScopes.set(host,identity);}
      attemptGuard=async()=>mazeLeaseIdentity(await readMazeLease(ns,scope))===checkpointOwnership.get(host);
      const lease=await readMazeLease(ns,scope),owned=!!lease;
      mazeRequests.delete(host);mazeRequests.set(host,{maze:host,scope,at:Date.now(),progressAt:nilProgress.get(host)?.checkpointAt||0,owned});
      if(Date.now()-lastMazeSurvey>=15000){await survey(owned);lastMazeSurvey=Date.now();}
      if(!owned){checkpointOwnership.delete(host);return false;}
      const owner=mazeLeaseIdentity(lease);
      if(checkpointOwnership.get(host)!==owner){
        // Re-read only on a new grant. A failed transfer must be retried, never
        // replaced by this scout's older state.
        let restored=null;
        if(ns.fileExists(file,'home')){
          if(!await ns.scp(file,ns.getHostname(),'home'))return false;
          restored=restoreSolverProgress(ns.read(file),scope);
        }
        nilProgress.set(host,restored?.feedback||{});attemptedInputs.set(host,restored?.candidates||{});
        checkpointVersions.set(host,solverProgressFingerprint({feedback:nilProgress.get(host),candidates:attemptedInputs.get(host)}));
        checkpointOwnership.set(host,owner);
      }
    }
    // Only after the target grant is ours: minig hints/data from scraped logs would otherwise
    // spend a heartbleed capture on a host this scout is not allowed to touch yet.
    candidateHost = host;
    const informed=await mineDetails(host,info);
    if(informed!==info){info=informed;candidates=candidatesFor(info,candidates);}
    const result=await authenticateTurn(host,info,saved,candidates);
    if(shared&&mazeLeaseIdentity(await readMazeLease(ns,scope))===checkpointOwnership.get(host)){
      if(result){await ns.rm(file);await ns.rm(file,'home');mazeRequests.delete(host);await survey(false);}
      else try{
        if(!nilProgress.has(host))nilProgress.set(host,{});
        const feedback=nilProgress.get(host),candidates=attemptedInputs.get(host)||{};
        const version=solverProgressFingerprint({feedback,candidates});
        if(version!==checkpointVersions.get(host)){
          feedback.checkpointAt=Date.now();const raw=packSolverProgress(scope,{feedback,candidates});
          if(raw){await ns.write(file,raw,'w');if(!await ns.scp(file,'home',ns.getHostname()))throw Error('Checkpoint upload failed');checkpointVersions.set(host,version);const request=mazeRequests.get(host);if(request){request.progressAt=feedback.checkpointAt;request.at=Date.now();}} 
        }
      }catch(error){ns.print('Solver checkpoint deferred: '+String(error));}
    }
    return result;
  };
  const authenticateTurn = async (host, info, saved, candidates) => {
    if (info.hasSession){if(mazeRequests.get(host)?.scope?.[3]!==ramRecoveryModel&&mazeRequests.delete(host))await survey(false);return true;}
    if (!isBlankPassword(info) && supportsFeedbackModel(info)) {
      if (!nilProgress.has(host)) nilProgress.set(host, {});
      const progress = nilProgress.get(host);
      if (typeof saved === "string" && progress.rejectedSaved !== saved) {
        const result = await trySavedPassword(host, saved, info);
        if (result.success) { nilProgress.delete(host); return true; }
        if (Number(result.code) !== AUTH_FAILURE) return false;
        progress.rejectedSaved = saved;
      }
      if (ns.getPlayer().skills.charisma < info.requiredCharismaSkill) {
        note(`${host}:nil`, `${host}: ${info.modelId} solving needs ${info.requiredCharismaSkill} Charisma for Heartbleed.`);
        return false;
      }
      // Deterministic models derive the password from their own data (for example CloudBlare's
      // "type the numbers" digits), and authenticate() has already mined log-only hint/data. Try
      // that derivation before probing: the generic feedback loop has no positional hint to learn
      // from and would otherwise repeat an unrelated guess (such as a numeric default) forever.
      const minedDigits = String(info.data ?? '').replace(/\D+/g, '');
      const preferred = minedDigits && passwordLengthMatches(info, minedDigits)
        ? [minedDigits, ...candidates.filter(candidate => candidate !== minedDigits)] : candidates;
      for (const candidate of preferred.slice(0, 4)) {
        if (candidate === saved || !passwordLengthMatches(info, candidate)) continue;
        const result = await tryPassword(host, candidate, info);
        if (result?.success) {
          await credentials.save(host, candidate);
          nilProgress.delete(host);
          note(host + ':derived', host + ': derived password matched; saved in credential store.');
          return true;
        }
        if (Number(result?.code) !== AUTH_FAILURE) return false;
      }
      const solution=await withLootPaused(()=>solveFeedbackPassword({...info,hostname:host,probeBudget:8},password=>tryPassword(host,password,info),()=>readLogs(host,{peek:true,logsToCapture:200}),progress,null,null,passwords=>tryPasswordBatch(host,passwords,info)));
      if (!solution.success) {
        note(`${host}:nil`, `${host}: ${info.modelId} waiting: ${solution.reason}${solution.code ? ` (${solution.code})` : ""}.`);
        return false;
      }
      await credentials.save(host, solution.password);
      nilProgress.delete(host);
      if(mazeRequests.delete(host))await survey(false);
      note(`${host}:nil`, `${host}: ${info.modelId} solved using feedback; saved in credential store.`);
      return true;
    }
    if(!attemptedInputs.has(host))attemptedInputs.set(host,{});
    const result=await candidatePasswordTurn({...info,hostname:host},saved,candidates,attemptedInputs.get(host),
      password=>tryPassword(host,password,info),password=>trySavedPassword(host,password,info),Date.now(),8,RETRY_AFTER_MS,passwords=>tryPasswordBatch(host,passwords,info));
    if(result.success) {
      if(result.saved)return true;
      await credentials.save(host, result.password);
      note(host+':candidate',host+': candidate matched; saved in credential store.');
      return true;
    }
    if(result.reason==='exhausted')ns.print(host+': no match in '+candidates.length+' candidates; retrying in '+RETRY_AFTER_MS/60000+' min or when inputs change.');
    else if(result.reason==='interrupted')note(host+':candidate',host+': candidate check interrupted ('+result.code+'); progress retained.');
    return false;
  };

  while (true) {
    try {
      // Run the helpers on this server with whatever RAM the scout leaves free.
      const self = ns.getHostname();
      // Acknowledge only between exploration passes. Keep authentication/migration idle until expiry.
      if(ns.fileExists(stormRequestFile,'home'))try{
        if(await ns.scp(stormRequestFile,self,'home')){
          const request=JSON.parse(ns.read(stormRequestFile));
          if(typeof request.id==='string'&&request.id&&Number.isFinite(request.at)&&request.at<=Date.now()&&Date.now()-request.at<30000){
            await survey(ns.ps(self).some(p=>[cacheFile,stasisFile,migrateFile,ramRecoveryFile,navigatorFile].includes(p.filename)),request.id);
            await heartbeat();await ns.sleep(1000);continue;
          }
        }
      }catch{ /* No verified hold request: continue normal exploration. */ }
      await survey(false);
      await heartbeat();
      const freeRam = () => ns.getServerMaxRam(self) - ns.getServerUsedRam(self);
      const procRunning = (file) => ns.ps(self).some((p) => p.filename === file);
      const linked = ns.dnet.getStasisLinkedServers();
      let stasisStarted = await serviceDarknetAnchor(ns);
      // Stasis-link selection is manager-owned; this scout only executes the
      // manager's current prepare/apply/release phase.
      // Open any .cache file on this server. The loot helper does this too, so the
      // one-shot is only needed when loot isn't running (e.g. not enough RAM yet).
      let cacheStarted = false;
      if (!stasisStarted && ns.ls(self, ".cache").length > 0 && ns.fileExists(cacheFile, self)
          && !procRunning(cacheFile)) {
        const ram = ns.getScriptRam(cacheFile, self);
        if (!(ram > 0)) note(`${self}:cache`, `${self}: cache file waiting; cache script RAM unavailable.`);
        else {
          if (freeRam() < ram) {
            // openCache only works on the current server, so free RAM locally: stop the
            // watcher first, then phishing, just long enough to open the pending cache.
            for (const name of [watcherFile, lootFile]) {
              if (freeRam() >= ram) break;
              for (const p of ns.ps(self).filter(p => p.filename === name)) {
                try { ns.kill(p.pid); } catch { }
                if (freeRam() >= ram) break;
              }
            }
          }
          if (freeRam() >= ram) cacheStarted = ns.exec(cacheFile, self, 1) > 0;
          else {
            // A cache is a finite reward; make phishing yield its RAM rather than leaving the
            // cache blocked behind loot until the next survey.
            if (!await yieldDarknetLoot(ns, ram, 'cache')) note(`${self}:cache`, `${self}: cache file waiting; needs ${fmtRam(ram)} free RAM, ${fmtRam(freeRam())} available.`);
          }
          if (cacheStarted) await clearLootYield(ns, 'cache');
        }
      }
      // A completed labyrinth can leave its cache on a directly connected server. The
      // navigator may already have exited, so let an adjacent scout open it from here.
      // The opener on the neighbour cannot authenticate itself: without a session
      // claim in this process the exec fails silently and the cache stays pending
      // forever (the Labyrinth reward-cache gap). Credentials are already cached by
      // refresh(), so this adds no file traffic on every scout pass.
      if (!stasisStarted && typeof ns.dnet?.probe === 'function') {
        const known = await credentials.refresh();
        for (const neighbour of ns.dnet.probe()) {
          try {
            const caches = ns.ls(neighbour, '.cache');
            if (!caches.length || ns.ps(neighbour).some(p => p.filename === cacheFile)) continue;
            let sessioned = false;
            try { sessioned = ns.dnet.getServerDetails(neighbour)?.hasSession === true; } catch { }
            if (!sessioned) {
              const password = known.get(neighbour);
              if (typeof password !== 'string' || !password) continue;
              sessioned = (await claimSession(neighbour, password))?.success === true;
            }
            if (!sessioned) continue;
            const deploy = [cacheFile, 'darknet-reward-policy.js', ...(ns.fileExists('tasks/dnet-cache-context.json', self) ? ['tasks/dnet-cache-context.json'] : [])];
            if (!ns.fileExists(cacheFile, neighbour) && !await ns.scp(deploy, neighbour, self)) continue;
            const ram = ns.getScriptRam(cacheFile, neighbour);
            if (ram > 0 && ns.getServerMaxRam(neighbour) - ns.getServerUsedRam(neighbour) >= ram && ns.exec(cacheFile, neighbour, 1) > 0)
              note(`${neighbour}:cache`, `${neighbour}: opened ${caches.length} cache file(s) via adjacent scout ${self}.`);
          } catch { /* Neighbour may be offline or not directly executable. */ }
        }
      }
      // Persistent neighbour cache sweep: edges appear and disappear while this scout runs, so keep a watcher
      // instead of relying only on the one-shot check above — but never at the price of the last phishing thread.
      // On a 16 GB host the scout's 7.55 leaves 8.45 free; the 5.2 watcher took that down to 3.25, below the 3.95 a
      // phishing thread costs, so the only live host ran zero threads and earned nothing (measure: getMoneySources
      // sinceInstall.darknet === 0 while a watcher was resident). The scout's own scan below and the adjacent
      // one-shot above still cover caches, so the watcher is the thing to drop when RAM is short.
      if (!stasisStarted && typeof ns.getScriptRam === 'function') {
        const watcherRam = ns.getScriptRam(watcherFile, self), lootRam = ns.getScriptRam(lootFile, self);
        const roomForLoot = ram => cacheWatcherFits({lootRam, freeRam: freeRam(), watcherRam: ram, lootRunning: procRunning(lootFile)});
        if (procRunning(watcherFile) && !roomForLoot(0)) ns.kill(watcherFile, self);
        if (!procRunning(watcherFile) && ns.fileExists(watcherFile, self) && watcherRam > 0 && freeRam() >= watcherRam && roomForLoot(watcherRam)) ns.exec(watcherFile, self, 1);
      }
      // Give one promotion thread space before allocating the remaining RAM to phishing.
      if (!stasisStarted && !cacheStarted && ns.fileExists(promoteFile, self) && !procRunning(promoteFile)) {
        try {
          if (ns.fileExists(stockSignalFile, 'home') && await ns.scp(stockSignalFile, self, 'home') &&
              chooseStockPromotion(JSON.parse(ns.read(stockSignalFile)))) {
            const ram = ns.getScriptRam(promoteFile, self);
            if(await yieldDarknetLoot(ns,ram,'promotion')){if(ns.exec(promoteFile,self,1))await clearLootYield(ns,'promotion');}
          }
        } catch { /* No current stock signal or TIX access: keep phishing. */ }
      }
      // The stasis and cache one-shots need their RAM first; loot is sized on the next pass.
      if (!stasisStarted && !cacheStarted && !readLootYield(ns.read('tasks/dnet-loot-resize.json')) && ns.fileExists(lootFile, self) && !procRunning(lootFile)) {
        const ram = ns.getScriptRam(lootFile, self);
        const threads = ram > 0 ? Math.floor(freeRam() / ram) : 0;
        if (threads >= 1) ns.exec(lootFile, self, threads);
        else note(`${self}:loot`, `${self}: not enough free RAM for the loot helper (${fmtRam(ram)} per thread, ${fmtRam(freeRam())} free).`);
      }
      const known = await credentials.refresh();
      const candidates = [...new Set([...readCandidates(), ...dictionaryWords(ns)])];
      // Only home supplies executable files, including newly added dependencies.
      let homeFiles=null;
      try{if(ns.fileExists(darknetDeploymentFile,'home')&&await ns.scp(darknetDeploymentFile,self,'home'))homeFiles=readDarknetDeployment(ns.read(darknetDeploymentFile));}catch{}
      for (const host of prioritizeDarknetTargets(ns.dnet.probe(),targetTurn++,host=>ns.dnet.getServerDetails(host))) {
        takeAttempt=createAttemptBudget(16,15000);
        try {
        if (host === self) continue;
        const info = ns.dnet.getServerDetails(host);
        if (info.isOnline === false) continue;
        if (!known.has(host)) {
          const hint = `${info.passwordHint || "none"} (format ${info.passwordFormat || "unknown"}, length ${info.passwordLength ?? "?"})`;
          if (reportedHints.get(host) !== hint) {
            ns.print(`${host} (depth ${info.depth}) is visible. Trying candidate words. Hint: ${hint}`);
            reportedHints.set(host, hint);
          }
        }
        const hostCandidates = candidatesFor(info, candidates, host);
        const authenticated = await authenticate(host, info, known.get(host), hostCandidates);
        if (!authenticated) {
          const charisma = ns.getPlayer().skills.charisma;
          const required = ns.dnet.getServerRequiredCharismaLevel(host);
          const lastPeek = heartbleedAt.get(host) || 0;
          if (info.modelId!=='(The Labyrinth)'&&charisma >= required && Date.now() - lastPeek > 10 * 60_000 && await targetLogOwned(host)) {
            heartbleedAt.set(host, Date.now());
            try {
              const result = await readLogs(host, { peek: true, logsToCapture: 200 });
              if (result?.logs?.length) ns.print(`${host}: heartbleed log clue: ${JSON.stringify(result.logs)}`);
            } catch (error) { ns.print(`${host}: heartbleed unavailable: ${String(error)}`); }
          }
          continue;
        }
        // Only reallocate while the owner still blocks RAM; it is slow and fails
        // with NoBlockRAM once there is nothing left to free.
        if(!(info.blockedRam>0)&&mazeRequests.get(host)?.scope?.[3]===ramRecoveryModel)mazeRequests.delete(host);
        if(info.blockedRam>0){
          try{
            const context=JSON.parse(ns.read('tasks/dnet-cache-context.json'));
            if([context.nodeReset,context.augReset].every(Number.isFinite)){
              const scope=[context.nodeReset,context.augReset,host,ramRecoveryModel,info.modelId],lease=await readMazeLease(ns,scope);
              mazeRequests.delete(host);mazeRequests.set(host,{maze:host,scope,at:Date.now(),progressAt:0,owned:!!lease});
              if(Date.now()-lastMazeSurvey>=15000){await survey(!!lease);lastMazeSurvey=Date.now();}
              const note=(reason,extra={})=>{ramSchedule.delete(host);ramSchedule.set(host,{at:Date.now(),target:host,blockedRam:info.blockedRam,reason,...extra});};
              if(lease)await scheduleRamRecovery(ns,host,{...info,hasSession:true},scope,mazeLeaseIdentity(lease),note,known.get(host));else note('no-lease');
            }
          }catch(error){ns.print(host+': RAM worker deferred: '+String(error));}
        }
        const scout = ns.ps(host).find(p => p.filename === nodeFile);
        const statusFile = `tasks/dnet-${encodeURIComponent(host)}.json`;
        try {
          if (scout && ns.fileExists(statusFile, host) && await ns.scp(statusFile, self, host)) {
            const status = JSON.parse(ns.read(statusFile));
            // Revision upgrades belong exclusively to the home manager.
            if (isStalledScout(scout, status)) {
              if(!homeFiles||!await ns.scp(homeFiles,host,'home'))continue;
              ns.kill(scout.pid);
              for (const process of ns.ps(host)) if ([lootFile, stasisFile, cacheFile, promoteFile, migrateFile,ramRecoveryFile].includes(process.filename)) ns.kill(process.pid);
              note(`${host}:restart`, `${host}: restarting stalled scout.`);
            }
          }
        } catch { /* only restart when a matching stale heartbeat is verified */ }
        if (!ns.ps(host).some(p => p.filename === nodeFile)) {
          if(!homeFiles||!await ns.scp(homeFiles,host,'home')){note(host+':sync',host+': waiting for current deployment from home.');continue;}
          const ram = ns.getScriptRam(nodeFile, host);
          const free = ns.getServerMaxRam(host) - ns.getServerUsedRam(host);
          const session = executionState(host);
          if (!session.ready) {
            note(`${host}:scout`, `${host}: scout deferred (${session.reason}); ${fmtRam(free)} free, ${fmtRam(ram)} required.`);
          } else if (ram > 0 && free >= ram) {
            // One thread: the scout on that server starts its own loot helper.
            const pid = ns.exec(nodeFile, host, 1);
            if (!pid) note(`${host}:scout`, `${host}: scout exec rejected (${executionState(host).reason}); ${fmtRam(free)} free, ${fmtRam(ram)} required.`);
            else note(`${host}:scout`, `${host}: scout started (${fmtRam(ram)}).`);
          } else note(`${host}:scout`, `${host}: scout needs ${fmtRam(ram)} free RAM; ${fmtRam(free)} available.`);
        }
        } catch (error) { ns.print(`${host}: skipped after a server/network error: ${String(error)}`); }
      }
      if (Date.now() - lastMigration > 300000 && ns.fileExists(migrateFile, self) && !procRunning(migrateFile)) {
        try {
          if (await ns.scp(frontierFile, self, 'home')) {
            const neighbours = ns.dnet.probe().filter(host => host !== self).map(host => ({ host,
              ...ns.dnet.getServerDetails(host), stasis: linked.includes(host), scoutRunning: ns.ps(host).some(p => p.filename === nodeFile) }));
            const target = chooseMigrationTarget(neighbours, JSON.parse(ns.read(frontierFile)));
            if (target) {
              const ram = ns.getScriptRam(migrateFile, self);
              const ready=await yieldDarknetLoot(ns,ram,'migration');
              const threads = ready ? Math.min(16, Math.floor(freeRam() / ram)) : 0;
              if (threads && ns.exec(migrateFile, self, threads, target)){lastMigration = Date.now();await clearLootYield(ns,'migration');}
            }
          }
        } catch { /* Network changes: leave scouts and stasis links in place. */ }
      }
      // Ask the worker to finish its action and yield; never kill an in-flight payout.
      const loot = ns.ps(self).find(p => p.filename === lootFile);
      if (!stasisStarted && !cacheStarted && loot && Date.now()-lastLootResize >= 120000) {
        const ram = ns.getScriptRam(lootFile, self);
        const extra = ram > 0 ? Math.floor(freeRam()/ram) : 0;
        if (extra >= Math.max(1, Math.ceil(loot.threads/4))&&!readLootYield(ns.read('tasks/dnet-loot-resize.json'))) {
          await ns.write('tasks/dnet-loot-resize.json', JSON.stringify({pid:loot.pid,at:Date.now(),expiresAt:Date.now()+45000}), 'w');
          lastLootResize = Date.now();
        }
      }
      await survey(ns.ps(self).some(p => [cacheFile, stasisFile, migrateFile,ramRecoveryFile,navigatorFile].includes(p.filename)));
      await waitForNetworkChange(15_000);
    } catch (error) {
      ns.print(`Darknet scout recovered: ${String(error)}`);
      await waitForNetworkChange(15_000);
    }
  }
}
