import {observeSoAInfiltration} from './soa-policy.js';
import {readNodeRoutePlan} from './node-route-policy.js';
import {redPillInfiltrationChoices,infiltrationYieldsToRedPill} from './red-pill-policy.js';
import {registerAutomation,automationHeartbeat,maintenanceRequested} from './runtime-policy.js';
import { getNsDataThroughFile, getActiveSourceFiles } from './helpers.js';
import { isScriptPaused } from './automation-control.js';
import { activityRecord, activityBusy, claimActivity, releaseActivity, compatibleFocusWorkers } from './activity-coordination.js';
import { transitionActive, transitionFile } from './progression-coordination.js';
import { infiltrationRewardFaction, infiltrationInput, chooseInfiltration, findInfiltrationState, selectRewardFaction, selectedRewardFaction, infiltrationUiDetails, enterInfiltration, marketRecoveryDelay, recordInfiltrationOutcome, infiltrationEntryAllowed } from './infiltration-solvers.js';

const infiltrationStatusFile = 'tasks/infiltration-status.json';
function transitionBusy(ns) {
  let record;
  try { record = JSON.parse(ns.read(transitionFile)); } catch { }
  return transitionActive(record, [...ns.ps('home'),...(()=>{try{ns.disableLog?.('scan');return ns.scan('home').filter(h=>h.startsWith('cloud-run')).flatMap(h=>ns.ps(h));}catch{return [];}})()]);
}
function button(document, pattern) {
  return [...document.querySelectorAll('button')].find(node => !node.disabled && pattern.test(node.textContent.trim()));
}
/** Bladeburner owns combat focus whenever an operation/contract/black op is active. */
export function bladeburnerBusy(ns) {
  try {
    if (typeof ns.bladeburner?.inBladeburner !== 'function' || !ns.bladeburner.inBladeburner()) return false;
    const action = ns.bladeburner.getCurrentAction();
    return !!action && typeof action === 'object' && action.type && action.type !== 'Idle' && action.name !== 'Idle';
  } catch {
    return false;
  }
}
/** Runs the actual puzzle handlers. No synthetic keyboard events or fabricated success. */
export async function playInfiltration(ns, document, state, faction = null, minDemand = 2 / 3, manuallyStarted = false, resolveFaction = null) {
  let lastLease = 0, emptyStageSince = 0, lastStage;
  let factionResolved=false;
  const startedAt = Date.now();
  const controlAllowed=()=>{const lease=activityRecord(ns);return lease?.ownerPid===ns.pid&&lease.kind==='infiltration'&&Number.isFinite(lease.expiresAt)&&!isScriptPaused(ns,ns.getScriptName?.()||'infiltration-manager.js')&&!transitionBusy(ns);};
  while (findInfiltrationState(document) === state) {
    if (!controlAllowed() || Date.now() - startedAt > 10 * 60_000) {
      state.cancel(); return { status: 'interrupted' };
    }
    if (bladeburnerBusy(ns)) {
      state.cancel();
      return { status: 'bladeburner-active' };
    }
    // Keep file writes out of the guard's short reaction window. Its full sequence is under five seconds.
    if (Date.now() - lastLease > 3000 && !Number.isFinite(state.stage.guardingEndTime)) {
      if (!(await claimActivity(ns, 'infiltration'))) { state.cancel(); return { status: 'interrupted' }; }
      if(!controlAllowed()||findInfiltrationState(document)!==state)return {status:'interrupted'};
      automationHeartbeat(ns);
      lastLease = Date.now();
      await ns.write(infiltrationStatusFile, JSON.stringify({ at: Date.now(), pid: ns.pid, status: 'running',
        manuallyStarted,location: state.location?.name, level: state.level, maxLevel: state.maxLevel, stage: state.stage.constructor?.name }), 'w');
    }
    if(!controlAllowed()||findInfiltrationState(document)!==state){state.cancel();return {status:'interrupted'};}
    if (String(state.results).includes('✗')) { state.cancel(); return { status: 'failed' }; }
    const stage = state.stage;
    if (stage !== lastStage) { lastStage = stage; emptyStageSince = Date.now(); }
    const victory = button(document, /^Sell for\b/i);
    if (victory && /Infiltration successful!/i.test(document.body.textContent)) {
      // Optional work metadata is read only at victory, outside puzzle timing windows.
      if(!factionResolved&&typeof resolveFaction==='function'){
        try{const resolved=await resolveFaction();if(resolved===null||typeof resolved==='string')faction=resolved;}catch{}factionResolved=true;
      }
      if(!controlAllowed()||findInfiltrationState(document)!==state){state.cancel();return {status:'interrupted'};}
      if(Date.now()-lastLease>3000){
        if(!(await claimActivity(ns,'infiltration'))){state.cancel();return {status:'interrupted'};}
        lastLease=Date.now();automationHeartbeat(ns);
      }
      let requested=false;
      for(let retry=0;faction&&retry<30;retry++){
        if(!controlAllowed()||findInfiltrationState(document)!==state){state.cancel();return {status:'interrupted'};}
        if(selectedRewardFaction(document,faction)&&button(document,/^Trade for\b/i))break;
        if(!requested)requested=selectRewardFaction(document,faction);
        await ns.sleep(50);
      }
      if(!controlAllowed()||findInfiltrationState(document)!==state){state.cancel();return {status:'interrupted'};}
      const trade = faction && selectedRewardFaction(document, faction) && button(document, /^Trade for\b/i);
      const rewardButton=trade||button(document,/^Sell for\b/i);
      if(!rewardButton){await ns.sleep(50);continue;}
      let cashBefore=null;try{cashBefore=ns.getMoneySources().sinceInstall.infiltration;}catch{}
      rewardButton.click();
      for(let retry=0;retry<30&&findInfiltrationState(document)===state;retry++)await ns.sleep(50);
      if (findInfiltrationState(document) === state) throw new Error('Reward selection did not leave the infiltration');
      let cashReward=null;try{const after=ns.getMoneySources().sinceInstall.infiltration;if(!trade&&Number.isFinite(cashBefore)&&Number.isFinite(after)&&after>=cashBefore)cashReward=after-cashBefore;}catch{}
      return { status: 'completed',cashReward, reward: trade ? 'reputation' : 'money', faction: trade ? faction : null,...(faction&&!trade?{requestedFaction:faction,rewardFallback:'faction-not-confirmed'}:{}), durationMs: Date.now() - startedAt };
    }
    const start = button(document, /^Start$/i);
    if (start && state.gameStartTimestamp < 0) {
      const demand = document.body.textContent.match(/Market demand:\s*([\d.,]+)%/i);
      const multiplier = demand ? Number(demand[1].replaceAll(',', '')) / 100 : NaN;
      if (!manuallyStarted && Number.isFinite(multiplier) && multiplier < minDemand) {
        state.cancel(); return { status: 'market-cooldown', demand: multiplier, retryAfter: marketRecoveryDelay(multiplier, minDemand) };
      }
      if(!controlAllowed()||findInfiltrationState(document)!==state){state.cancel();return {status:'interrupted'};}
      start.click(); await ns.sleep(30); continue;
    }
    const input = infiltrationInput(stage);
    if (Date.now() - emptyStageSince > 30000) { state.cancel(); return { status: 'stage-timeout', stage: stage.constructor?.name }; }
    if (input.missedWindow) { state.cancel(); return { status: 'missed-window' }; }
    if (input.unsupported || (!input.wait && typeof input.key !== 'string')) {
      // Intro and victory are empty models; allow React to render their buttons.
      if (Object.keys(stage).length === 0 && Date.now() - emptyStageSince < 2000) {
        await ns.sleep(20); continue;
      }
      state.cancel(); return { status: 'unsupported-ui', stage: stage.constructor?.name, stageKeys: Object.keys(stage).slice(0,30) };
    }
    if (input.key && state.stage === stage && controlAllowed()) stage.onKey({ key: input.key, altKey: false, ctrlKey: false,
      metaKey: false, shiftKey: false, preventDefault() {} });
    await ns.sleep(20);
  }
  return { status: 'cancelled' };
}

/** Write the benign pause note before the kill. Autopilot reads it from home, so a cloud run must publish it there
 *  immediately; waiting for cloud-sync.js (every ~10 s) lets the script check first and count a crash strike. */
export async function pauseWorkForFactionsWorker(ns, previousWorker) {
  if (!previousWorker) return false;
  const file = 'tasks/work-for-factions-exit.json';
  try {
    await ns.write(file, JSON.stringify({at:Date.now(), pid:previousWorker.pid, reason:'paused', args:previousWorker.args}), 'w');
    if (ns.getHostname() !== 'home') await ns.scp(file, 'home', ns.getHostname());
  } catch { }
  return ns.kill(previousWorker.pid);
}

/** Resolve manual rewards at victory; a missing Source File never blocks puzzle assistance. */
export async function resolveInfiltrationReward(ns,options,sourceFiles,location){
  let work=null;
  if(sourceFiles?.[4]&&!options['money-only']&&!options.faction)try{
    work=await getNsDataThroughFile(ns,'ns.singularity.getCurrentWork()','/Temp/infiltration-manual-work.txt',[],false,1,0,true);
  }catch{}
  let redPillReward=null;
  if(!options['money-only']&&!options.faction&&location)try{
    const choices=redPillInfiltrationChoices([ns.infiltration.getInfiltration(location)],readNodeRoutePlan(ns)?.redPill);
    redPillReward=choices.sort((a,b)=>b.reward.tradeRep-a.reward.tradeRep)[0]?.redPillReward??null;
  }catch{}
  return infiltrationRewardFaction(options,ns.getPlayer(),work,redPillReward);
}

export async function main(ns) {
 registerAutomation(ns);
  ns.disableLog('ALL');
  const options = ns.flags([['manual-only', false], ['ignore-node-route', false], ['interval', 20000], ['max-difficulty', 1.5], ['money-only', false], ['faction', ''], ['min-demand', 2 / 3]]);
  const interval = Number(options.interval), minDemand = Number(options['min-demand']);
  if (!Number.isFinite(interval) || interval < 1000 || !Number.isFinite(minDemand) || minDemand <= 0 || minDemand >= 1 ||
      !Number.isFinite(Number(options['max-difficulty'])) || Number(options['max-difficulty']) < 0) {
    ns.print('Use interval >= 1000ms, nonnegative max-difficulty, and min-demand between 0 and 1.'); return;
  }
  if (isScriptPaused(ns, ns.getScriptName())) return;
  if ([...ns.ps('home'),...(()=>{try{ns.disableLog?.('scan');return ns.scan('home').filter(h=>h.startsWith('cloud-run')).flatMap(h=>ns.ps(h));}catch{return [];}})()].some(p => p.filename === ns.getScriptName() && p.pid !== ns.pid)) return;
  const sourceFiles = await getActiveSourceFiles(ns);
  if (!sourceFiles[4]) ns.print('Singularity unavailable: assisting manually started infiltrations only.');
  const document = globalThis['document'];
  if (!document) { ns.print('Infiltration UI is unavailable.'); return; }
  let active = null;
  const reset = ns.getResetInfo(), historyFile = 'tasks/infiltration-history.json';
  let history = {}, retryAt = 0,nextEntryAt=0,lastReport=0,lastReportedStatus='';
  let soaIncome=null;try{soaIncome=JSON.parse(ns.read('tasks/soa-infiltration-income.json'));}catch{}
  try { const saved = JSON.parse(ns.read(historyFile)); if (saved.augReset === reset.lastAugReset && saved.nodeReset === reset.lastNodeReset) {
    history = saved.locations || {}; retryAt = Number(saved.retryAt) || 0;
  } } catch { }
  ns.atExit(() => { try { active?.cancel(); } finally { releaseActivity(ns); } });
  while (!isScriptPaused(ns,ns.getScriptName())) {
 automationHeartbeat(ns);
    let result = { status: 'waiting' }, previousWorker, enteredUi = false, target;
    try {
      // Detect an existing UI before automatic-entry cooldowns or maintenance.
      const manual=findInfiltrationState(document);
      if(manual&&!activityBusy(ns)&&!transitionBusy(ns)){
        if(!(await claimActivity(ns,'infiltration'))){result.status='activity-busy';continue;}
        active=manual;
        if(active.location?.name)target={location:{name:active.location.name}};
        const player=ns.getPlayer();
        const faction=infiltrationRewardFaction(options,player);
        result=await playInfiltration(ns,document,active,faction,minDemand,true,()=>resolveInfiltrationReward(ns,options,sourceFiles,active.location?.name));
        result.manuallyStarted=true;result.location=active.location?.name;
        if(result.location)target={location:{name:result.location}};
        continue;
      }
      if(options['manual-only']||!sourceFiles[4]){result.status='waiting-for-manual-infiltration';continue;}
      const route=readNodeRoutePlan(ns);
      if(!options['ignore-node-route']&&route?.selected==='bladeburner'){
        result={status:'prioritizing-bladeburner',reason:'Automatic entry waits while Bladeburner has priority; infiltration stops its action even with Simulacrum'};continue;
      }
      if(Date.now()<nextEntryAt){result.status='waiting-for-entry';continue;}
      if(maintenanceRequested(ns)){result.status='maintenance';continue;}
      if (activityBusy(ns)) { result.status = 'activity-busy'; continue; }
      if (transitionBusy(ns)) { result.status = 'priority-transition'; continue; }
      if (retryAt > Date.now()) { result = { status: 'market-cooldown', retryAfter: retryAt - Date.now() }; continue; }
      if (manual) { result.status = 'manual-infiltration-busy'; continue; }
      if (!compatibleFocusWorkers(ns, [...ns.ps('home'),...(()=>{try{ns.disableLog?.('scan');return ns.scan('home').filter(h=>h.startsWith('cloud-run')).flatMap(h=>ns.ps(h));}catch{return [];}})()])) { result.status = 'waiting-for-worker-update'; continue; }
      const work = await getNsDataThroughFile(ns, 'ns.singularity.getCurrentWork()', '/Temp/infiltration-work.txt');
      if (['GRAFTING', 'CREATE_PROGRAM'].includes(work?.type)) { result.status = work.type === 'GRAFTING' ? 'graft-active' : 'program-creation-active'; continue; }
      if (bladeburnerBusy(ns)) { result.status = 'bladeburner-active'; continue; }
      if (ns.getPlayer().hp.current < ns.getPlayer().hp.max * 0.9) { result.status = 'needs-healing'; continue; }
      const locations = ns.infiltration.getPossibleLocations().map(location => ns.infiltration.getInfiltration(location.name));
      const player = ns.getPlayer();
      let faction = infiltrationRewardFaction(options,player,work);
      if (options.faction && !options['money-only'] && !player.factions.includes(options.faction)) { result.status = 'faction-unavailable'; continue; }
      const pill=readNodeRoutePlan(ns)?.redPill;
      if(infiltrationYieldsToRedPill(pill)){result.status=pill.stage==='commit'?'waiting-for-daedalus-training':'waiting-for-red-pill';continue;}
      const redChoices=!options['money-only']&&!options.faction?redPillInfiltrationChoices(locations,pill):[];
      target = chooseInfiltration(redChoices.length?redChoices:locations, player.city, Number(options['max-difficulty']), { history, reputation: redChoices.length>0||!!faction, interval,
        canTravel: player.money >= 200000 + Math.max(0, Number(ns.read('reserve.txt')) || 0) });
      if (!target) { result.status = 'no-eligible-location'; continue; }
      if(target.redPillReward) {
        faction=infiltrationRewardFaction(options,player,work,target.redPillReward);
        let pace;try{pace=JSON.parse(ns.read('tasks/daedalus-work-rate.json'));}catch{}
        const statSum=['hacking','strength','defense','dexterity','agility','charisma'].reduce((t,k)=>t+player.skills[k],0);
        const valid=pace?.at<=Date.now()&&Date.now()-pace.at<600000&&pace.augReset===reset.lastAugReset&&pace.nodeReset===reset.lastNodeReset&&
          Number.isFinite(pace.rate)&&pace.rate>0&&pace.statSum>0&&statSum/pace.statSum>=.8&&statSum/pace.statSum<=1.25&&
          pace.factionMult>0&&Math.abs(player.mults.faction_rep/pace.factionMult-1)<.1;
        const record=history[target.location.name]||{};
        const seconds=(record.durationMs>0?record.durationMs:(target.maxClearanceLevel+5)*3000)/1000+interval/1000+(target.location.city===player.city?0:5);
        const reliability=((record.successes||0)+2)/((record.successes||0)+(record.failures||0)+2);
        const effectiveRate=target.reward.tradeRep*minDemand*reliability/seconds;
        if(valid&&effectiveRate<pace.rate*1.25){result={status:'prioritizing-daedalus-work',workRepPerSecond:pace.rate,infiltrationRepPerSecond:effectiveRate};target=null;continue;}
      }
      previousWorker = [...ns.ps('home'),...(()=>{try{ns.disableLog?.('scan');return ns.scan('home').filter(h=>h.startsWith('cloud-run')).flatMap(h=>ns.ps(h));}catch{return [];}})()].find(p => /(^|\/)work-for-factions\.js$/.test(p.filename));
      const resumeRam = previousWorker ? ns.getScriptRam(previousWorker.filename, 'home') : 0;
      if (!(await claimActivity(ns, 'infiltration', resumeRam))) { result.status = 'activity-busy'; continue; }
      if(!infiltrationEntryAllowed(ns,ns.pid,!options['ignore-node-route'])){result.status='priority-changed';continue;}
      // Pausing the worker is not a crash: leave the benign exit note autopilot's launch cooldown reads, so it does not
      // strike work-for-factions ("exited repeatedly") or back off relaunching it. This script resumes it afterwards.
      await pauseWorkForFactionsWorker(ns, previousWorker);
      await ns.sleep(500);
      const entered = await getNsDataThroughFile(ns,
        `(() => { if(!(${infiltrationEntryAllowed.toString()})(ns,ns.args[3],!ns.args[4]))return false; if(["GRAFTING","CREATE_PROGRAM"].includes(ns.singularity.getCurrentWork()?.type) || (${bladeburnerBusy.toString()})(ns)) return false; ns.singularity.stopAction(); const p=ns.getPlayer(); if(p.city!==ns.args[0] && (p.money<200000 + Math.max(0,Number(ns.read("reserve.txt"))||0) || !ns.singularity.travelToCity(ns.args[0]))) return false; return ns.singularity.goToLocation(ns.args[1]); })()`,
        '/Temp/infiltration-enter.txt', [target.location.city, target.location.name, !!(sourceFiles[6] || sourceFiles[7]),ns.pid,!!options['ignore-node-route']]);
      if (!entered) continue;
      if (sourceFiles[6] || sourceFiles[7]) {
        const combat = await getNsDataThroughFile(ns,
          `!(${infiltrationEntryAllowed.toString()})(ns,ns.args[0],!ns.args[1]) ? "interrupted" : (${bladeburnerBusy.toString()})(ns) ? "bladeburner-active" : "inactive"`, '/Temp/infiltration-stop-combat.txt',[ns.pid,!!options['ignore-node-route']]);
        if (combat === 'interrupted') {result.status='interrupted';continue;}
        if (combat === 'bladeburner-active') { result.status = 'bladeburner-active'; continue; }
      }
      await ns.sleep(150);
      if(!infiltrationEntryAllowed(ns,ns.pid,!options['ignore-node-route'])){result.status='interrupted';continue;}
      const enter = button(document, /infiltrate/i);
      if (!enter) { result = { status: 'entry-ui-unavailable' }; continue; }
      if (!enterInfiltration(enter)) { result = { status: 'unsupported-entry-ui', ui: infiltrationUiDetails(document) }; continue; }
      enteredUi = true;
      for (let retry = 0; retry < 30 && !active; retry++) { await ns.sleep(50); active = findInfiltrationState(document); }
      if (!active) { result = { status: 'unsupported-ui', ui: infiltrationUiDetails(document) }; continue; }
      result = await playInfiltration(ns, document, active, faction, minDemand);
      result.location = target.location.name;
    } catch (error) { result = { status: 'error', error: String(error) }; }
    finally {
      try {
        if (active&&findInfiltrationState(document)===active) active.cancel();
        else if (!active&&enteredUi&&!activityBusy(ns)&&!transitionBusy(ns)) button(document, /^Cancel(?: Infiltration)?$/i)?.click();
      } catch { }
      active = null;
      releaseActivity(ns);
      if (previousWorker && !activityBusy(ns) && !transitionBusy(ns) && !isScriptPaused(ns, previousWorker.filename) &&
          ![...ns.ps('home'),...(()=>{try{ns.disableLog?.('scan');return ns.scan('home').filter(h=>h.startsWith('cloud-run')).flatMap(h=>ns.ps(h));}catch{return [];}})()].some(p => p.filename === previousWorker.filename))
        ns.run(previousWorker.filename, previousWorker.threads||1, ...previousWorker.args);
      if(result.status==='completed'){soaIncome=observeSoAInfiltration(soaIncome,{reset,ownerPid:ns.pid,at:Date.now(),result,automatic:!options['manual-only']&&!!sourceFiles[4]});await ns.write('tasks/soa-infiltration-income.json',JSON.stringify(soaIncome),'w');}
      if (target) { result.location ||= target.location.name; history[target.location.name] = recordInfiltrationOutcome(history[target.location.name], result); }
      if (result.status === 'market-cooldown') retryAt = Date.now() + (result.retryAfter || 60000);
      if(target||result.status==='market-cooldown')await ns.write(historyFile, JSON.stringify({ augReset: reset.lastAugReset, nodeReset: reset.lastNodeReset, retryAt, locations: history }), 'w');
      if(Date.now()-lastReport>=5000||lastReportedStatus!==result.status){
        await ns.write(infiltrationStatusFile,JSON.stringify({at:Date.now(),pid:ns.pid,...result}),'w');
        if(lastReportedStatus!==result.status)ns.print(`Infiltration: ${result.status}${result.location?' at '+result.location:''}${result.error?': '+result.error:''}`);
        lastReport=Date.now();lastReportedStatus=result.status;
      }
      if(!['waiting-for-entry','waiting-for-manual-infiltration'].includes(result.status))nextEntryAt=Date.now()+Math.max(interval,result.retryAfter||0);
      // Fast passive polling does not change the configured automatic-entry interval.
      await ns.sleep(200);
    }
  }
}
