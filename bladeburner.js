import {chooseBladeburnerFarm,farmingDamage,bladeburnerFarmStartAllowed} from './bladeburner-farming-policy.js';
import {quoteBladeburnerSkillThroughputs,bladeburnerRankRunway} from './bladeburner-rank-acceleration-policy.js';
import {bladeburnerRankDetour,bladeburnerSwitchWorthwhile} from './bladeburner-rank-policy.js';
import {quoteSupportSleeveGrowth,planSupportReplacement,supportReplacementStartAllowed,quoteNextSupportTarget} from './bladeburner-support-economics-policy.js';
import {observeBbStatReadiness} from './bb-stat-development-policy.js';
import {scoreBladeburnerCityFallback} from './bladeburner-city-fallback-policy.js';
import {quotePlayerTrainingStamina} from './player-training-stamina-policy.js';
import {bladeburnerStaminaGrowthSource,valueBladeburnerStaminaGrowth,rankBladeburnerStaminaGrowth} from './bladeburner-growth-stamina-policy.js';
import {captureNativeTrainingObservation} from './player-training-calibration-policy.js';
import {dispatchPlayerCombatTraining} from './player-training-dispatch-policy.js';
import {bladeburnerTrainingMilestone,bladeburnerTrainingPayoff} from './bladeburner-training-policy.js';
import {blackOpHospitalCost,observeBlackOpCash,observeBlackOpImprovement,decideBlackOpRisk,blackOpRiskStartAllowed,blackOpBonusComparison} from './black-op-risk-policy.js';
import {blackOpRiskQuoteSource,blackOpFailureHp} from './black-op-risk-source.js';
import {readBladeburnerSnapshot} from './bladeburner-snapshot-policy.js';
import {readBladeburnerTrainingProgress,readBladeburnerMissionProgress,bladeburnerMissionProgress} from './bladeburner-growth-clock-policy.js';
import {bladeburnerCapabilityKey,bladeburnerCityMaintenanceKey,captureBladeburnerCityEnvironment,bladeburnerCityEnvironmentChanged,captureBladeburnerStatAnchor,bladeburnerStatsChanged,bladeburnerSquadKey} from './bladeburner-capability-policy.js';
import {earlyBladeburnerGrowth,combatXpValue,bladeburnerGrowthChoice,planBladeburnerGrowthLevels,bladeburnerCityGrowthScore,quoteBladeburnerCityTraining,applyBladeburnerTrainingBaseline,refreshBladeburnerTrainingVitals} from './combat-growth-policy.js';
import {bladeburnerRankSupply} from './bladeburner-reserve-policy.js';
import {hasBladeburnerHashWorker} from './hash-spending-policy.js';
import {blackOpMetadata,bladeburnerDifficulty,bladeburnerXpWeights} from './bladeburner-action-data.js';
import {trainBladeburnerEntrySource,stopBladeburnerEntrySource} from './node-route-selection-policy.js';
import {readNodeRoutePlan} from './node-route-policy.js';
import {registerAutomation,automationHeartbeat,maintenanceRequested} from './runtime-policy.js';
import {bladeburnerSkillContext,bladeburnerSurplusAvailable,bladeburnerStockGuard,readBladeburnerMaintenance,probeBladeburnerCities,chooseBladeburnerCity,bladeburnerRecoveryTarget,bladeburnerSkillGoal,bladeburnerStaminaChance,bladeburnerActionCandidates,bladeburnerPlanCacheValid,bladeburnerActionCompleted,bladeburnerActionInterrupted,bladeburnerTrainingProgress,isBlackOp,nextSkill,nextBladeburnerProgressSkill,bladeburnerDevelopmentAction,raidCities,recoveryRequired,optionsError,requiredBladeburnerTeam,prepareBladeburnerTeam,bladeburnerTeamPreparationWindow,bladeburnerRecruitmentBudget,bladeburnerRankRate,rankBladeburnerActions,spendBladeburnerSkills,bladeburnerRecruitmentDecision,bladeburnerRecruitmentTiming,planBladeburnerLevels,planBladeburnerTeams,startBladeburnerPlannedAction,bladeburnerWorkAllowed} from './bladeburner-policy.js';
import {isScriptPaused} from './automation-control.js';
import {achievementActionAllowed} from './achievement-policy.js';
import { activityBusy, markActivitySupport, activityGuard, claimActivity, releaseActivity } from './activity-coordination.js';
import { log, disableLogs, getConfiguration, instanceCount, runCommand, getNsDataThroughFile, getFilePath, getActiveSourceFiles, formatNumberShort, formatDuration } from './helpers.js'

const cityNames = ["Sector-12", "Aevum", "Volhaven", "Chongqing", "New Tokyo", "Ishima"];
const antiChaosOperation = "Stealth Retirement Operation"; // Note: Faster and more effective than Diplomacy at reducing city chaos
const simulacrumAugName = "The Blade's Simulacrum"; // This augmentation lets you do bladeburner actions while busy
// Recheck ownership in the temporary worker immediately before a mutation.
const bbMutationGuard=`!(${maintenanceRequested.toString()})(ns) && !${activityGuard} && ns.read("remote-control/paused/bladeburner.js.txt").trim()!=="true" && (${achievementActionAllowed.toString()})(ns,"bladeburner") && !/black/i.test(ns.bladeburner.getCurrentAction()?.type||"")`;


// In general, we buy the affordable skill upgrade with the lowest adjusted cost, but to tweak the priority of various skills,
// we use the following configuration to change their relative cost. Higher number means lower priority
// Note: Ideally we could emphasize Tracer "early-game" and Digital Observer "late-game", but this is too much of a pain to solve for
const costAdjustments = {
    "Overclock": 0.8, // Speed up contracts/operations. More important now that sleeves remove the operation count bottleneck
    "Reaper": 1.2, // Combat boost. Early effect is paltry (because stats are so low), will get plenty of points late game
    "Evasive System": 1.2, // Dex/Agi boost. Mildly deprioritized for same reasoning as above.
    "Cloak": 1.5, // Cheap, and stealth ends up with plenty of boost, so we don't need to invest in Cloak as much.
    "Hyperdrive": 2, // Improves stats gained, but not Rank gained. Less useful if training outside of BB
    "Tracer": 2, // Only boosts Contract success chance, which are relatively easy to begin with.
    "Cyber's Edge": 5, // Boosts stamina, but contract counts are much more limiting than stamina, so isn't really needed
    "Hands of Midas": 10 // Improves money gain. It is assumed that Bladeburner will *not* be a main source of income
};

// Some bladeburner info gathered at startup and cached
let skillNames, generalActionNames, contractNames, operationNames, remainingBlackOpsNames, blackOpsRanks;
let inFaction, haveSimulacrum, lastBlackOpComplete, lowStaminaTriggered, lowHealthTriggered, timesTrained, currentTaskEndTime, maxRankNeeded, lastAssignedTask;
let ownedSourceFiles;
let player = (/**@returns{Player}*/() => undefined)();
let resetInfo = (/**@returns{ResetInfo}*/() => undefined)(); // Information about the current bitnode
let options,teamBudget,teamLastTick,lastAssignedCount,ownsRecruitment=false;
let interruptionWarnings=new Map();
let rankSamples=[],blackOpRiskHistory=null,blackOpCashHistory=null,blackOpChanceCache=null;
let cityPlanCache=null,lastCapabilityKey=null;
let levelPlanCache=null,actionProgress=null,lastStartDeferral=null;
const teamStatusFile='tasks/bladeburner-team.json';
const stockIntentFile='tasks/bladeburner-stock-guard.json';
let surplusGuardPid=0,surplusGuardAttemptAt=0,ownsSurplus=false;

const argsSchema = [
    ['disable-recruitment', false],
    ['disable-black-op-risk',false], // Retain the standard threshold for every Black Op.
    ['black-op-min-success',.3], // Adaptive Black Ops never go below this probability (below .9 only when improvement is over an hour away).
    ['disable-level-optimization',false],
    ['growth-horizon-seconds',300], // Short projection used to compare delayed Hyperdrive XP with immediate capability. // Retain native action levels and autolevel settings.
    ['team-cap',30], // Maximum squad needed to bridge a Black Op success threshold.
    ['team-trial-size', 2], // Recruit up to this many members for a bounded rank-grind Operations trial (0 disables).
    ['recruitment-budget-minutes',10], // At most this many minutes recruiting per rolling hour.
    ['disable-adaptive-farming',false],
    ['farming-min-success',.9], // Minimum conservative chance for costed routine missions; BlackOps remain separate.
    ['contract-farming-min-success',.5], // Lower floor for Contracts, which lose no rank on failure (only time, stamina and priced HP).
    ['success-threshold', 0.99], // Black Ops gate: a failed Black Op costs HP, so it stays strict
    ['operation-success-threshold', 0.5], // Ordinary operations/contracts: attempt the best action above this
    ['chaos-recovery-threshold', 50], // Prefer to do "Stealth Retirement" operations to reduce chaos when it reaches this number
    ['max-chaos', 100], // If chaos exceeds this amount in every city, we will reluctantly resort to diplomacy to reduce it.
    ['toast-upgrades', false], // Set to true to toast each time a skill is upgraded
    ['toast-operations', false], // Set to true to toast each time we switch operations
    ['toast-relocations', false], // Set to true to toast each time we change cities
    ['low-stamina-pct', 0.5], // Switch to no-stamina actions when we drop below this stamina percent
    ['high-stamina-pct', 0.6], // Switch back to stamina-consuming actions when we rise above this stamina percent
    ['disable-external-training', false], // Keep capability training inside Bladeburner only
    ['training-limit', 50], // Maximum 30-second Training equivalents per pending Black Op; 0 disables Training
    ['update-interval', 2000], // How often to refresh bladeburner status
    ['ignore-busy-status', false], // If set to true, we will attempt to do bladeburner tasks even if we are currently busy and don't have The Blade's Simulacrum
    ['allow-raiding-highest-pop-city', false], // Set to true, we will allow Raid to be used even in our highest-population city (disabled by default)
    ['stealth-retirement-reserve',20], // Keep this many whole missions for chaos recovery; farm only guarded surplus.
    ['reserved-action-count', 200], // Some operation types are "reserved" for chaos reduction / population estimate increase. Start by reserving this many, reduced automatically as we approach maxRankNeeded
    ['disable-spending-hashes', false], // Set to true to not spawn spend-hacknet-hashes.js to spend hashes on bladeburner
];
export function autocomplete(data, _) {
    data.flags(argsSchema);
    return [];
}

/** @param {NS} ns */
export async function main(ns) {
 registerAutomation(ns);
    if(isScriptPaused(ns,ns.getScriptName()))return;
    await markActivitySupport(ns);
    const runOptions = getConfiguration(ns, argsSchema);
    if (!runOptions || await instanceCount(ns) > 1) return; // Prevent multiple instances of this script from being started, even with different args.
    const invalid=optionsError(runOptions);if(invalid)return log(ns,'ERROR: '+invalid,true,'error');
    blackOpRiskHistory=null;blackOpCashHistory=null;
    ownsRecruitment=false;ownsSurplus=false;surplusGuardPid=0;surplusGuardAttemptAt=0;lastStartDeferral=null;cityPlanCache=null;lastCapabilityKey=null;levelPlanCache=null;actionProgress=null;nextHashWorkerCheck=0;hashWorkerStatus='';
    options = runOptions; // We don't set the global "options" until we're sure this is the only running instance
    disableLogs(ns, ['sleep'])
    log(ns, 'INFO: Bladeburner ETA-aware interruption guard active (scheduled completion is not an interruption).');
    player = await getNsDataThroughFile(ns, 'ns.getPlayer()');
    resetInfo = await getNsDataThroughFile(ns, 'ns.getResetInfo()');
    let savedTeamBudget;try{savedTeamBudget=JSON.parse(ns.read(teamStatusFile));}catch{}
    try{for(const file of ['tasks/bladeburner-sleeve-plan.json',teamStatusFile]){const saved=JSON.parse(ns.read(file));if(saved&&saved.nodeReset!==resetInfo.lastNodeReset)await ns.write(file,'','w');}}catch{}
    const teamStartup=Date.now();
    teamLastTick=savedTeamBudget?.nodeReset===resetInfo.lastNodeReset&&savedTeamBudget.recruiting&&Number.isFinite(savedTeamBudget.at)&&savedTeamBudget.at<=teamStartup?savedTeamBudget.at:teamStartup;
    teamBudget=bladeburnerRecruitmentBudget(savedTeamBudget,resetInfo.lastNodeReset,teamStartup);
    ns.atExit(()=>{try{const name=ns.bladeburner.getCurrentAction()?.name;if(ownsRecruitment&&name==='Recruitment'||ownsSurplus&&name===antiChaosOperation)ns.bladeburner.stopBladeburnerAction();}catch{}});
    // Ensure we have access to bladeburner
    ownedSourceFiles = await getActiveSourceFiles(ns);
    if (!(7 in ownedSourceFiles) && !(6 in ownedSourceFiles))
        return log(ns, "ERROR: You have not yet unlocked the bladeburner API (need SF6/SF7 or to be in BN6/BN7)", true, 'error');
    if (resetInfo.currentNode == 8)
        return log(ns, "ERROR: Bladeburner is completely disabled in Bitnode 8 :`(\nHappy stonking", true, 'error');
    // Ensure we've joined bladeburners before proceeding further
    try {
        if(!await beingInBladeburner(ns))return;
        await gatherBladeburnerInfo(ns);
    } catch(err) { return log(ns,'WARNING: Bladeburner API unavailable or initialization failed: '+String(err),false,'warning'); }
    // Start the main loop which monitors stats and changes activities as needed
    while (!isScriptPaused(ns,ns.getScriptName()) && achievementActionAllowed(ns,'bladeburner')) {
 automationHeartbeat(ns);
        try { await mainLoop(ns); }
        catch (err) {
            log(ns, `WARNING: bladeburner.js Caught (and suppressed) an unexpected error in the main loop:\n` +
                (typeof err === 'string' ? err : err.message || JSON.stringify(err)), false, 'warning');
        }
        const nextTaskComplete = currentTaskEndTime - Date.now();
        await ns.sleep(Math.min(options['update-interval'], nextTaskComplete > 0 ? nextTaskComplete : Number.MAX_VALUE));
    }
}

// Calculate how long we've been in the current bitnode
function getTimeInBitnode() { return Date.now() - resetInfo.lastNodeReset; }

// Ram dodging helper to execute a parameterless bladeburner function
const getBBInfo = async (ns, strFunction, ...args) =>
    await getNsDataThroughFile(ns, `ns.bladeburner.${strFunction}`, null, args);
// Ram-dodging helper to get information for each item in a list (bit hacky). Temp script will be created such that
// the first argument recieved is an array of values to map, and any additional arguments are appended afterwards.
// The strFunction should contain a '%' sign indicating where the elements from the list should be mapped to a single call.
const getBBDict = async (ns, strFunction, elements, ...args) => await getNsDataThroughFile(ns,
    `Object.fromEntries(JSON.parse(ns.args[0]).map(e => [e, ns.bladeburner.${strFunction.replace('%', 'e')}]))`,
    `/Temp/bladeburner-${strFunction.split('(')[0]}-all.txt`, [JSON.stringify(elements), ...args]);
// Helper for dual-parameter bladeburner functions e.g. getActionCountRemaining(actionType, action)
const getBBDictByActionType = async (ns, strFunction, actionType, elements) =>
    await getBBDict(ns, `${strFunction}(ns.args[1], %)`, elements, actionType);

/** @param {NS} ns
 * Gather all one-time bladeburner info using ram-dodging scripts. */
async function gatherBladeburnerInfo(ns) {
    skillNames = await getBBInfo(ns, 'getSkillNames()');
    generalActionNames = await getBBInfo(ns, 'getGeneralActionNames()');
    contractNames = (await getBBInfo(ns, 'getContractNames()')).reverse(); // Reversed to put in order of highest rep to lowest
    operationNames = (await getBBInfo(ns, 'getOperationNames()')).reverse(); // Reversed to put in order of highest rep to lowest
    // Blackops data is a bit special, each can be completed one time, they should be done in order
    const blackOpsNames = await getBBInfo(ns, 'getBlackOpNames()');
    blackOpsRanks = await getBBDict(ns, 'getBlackOpRank(%)', blackOpsNames);
    const blackOpsToBeDone = await getBBDictByActionType(ns, 'getActionCountRemaining', "Black Operations", blackOpsNames);
    remainingBlackOpsNames = blackOpsNames.filter(n => blackOpsToBeDone[n] === 1)
        .sort((b1, b2) => blackOpsRanks[b1] - blackOpsRanks[b2]);
    log(ns, `There are ${remainingBlackOpsNames.length} remaining BlackOps operations to complete in order:\n` +
        remainingBlackOpsNames.map(n => `${n} (${blackOpsRanks[n]})`).join(", "));
    maxRankNeeded = Math.max(1,...Object.values(blackOpsRanks));
    // Check if we have the aug that lets us do bladeburner while otherwise busy
    haveSimulacrum = null; // Refreshed before work decisions, including after grafting.
    lastCanWorkCheckIdle = true;
    // Initialize some flags that may change over time
    lastAssignedTask = null;interruptionWarnings=new Map();
    lastAssignedCount = null;
    lastBlackOpComplete = false; // Flag will track whether we've notified the user that the last black-op is ready
    lowHealthTriggered = false;
    lowStaminaTriggered = false; // Flag will track whether we've previously switched to stamina recovery to reduce noise
    timesTrained = 0; // Lifetime observation retained for per-milestone quota accounting
    currentTaskEndTime = 0; // When set to a date, we will not assign new tasks until that date.
    inFaction = player.factions.includes("Bladeburners"); // Whether we've joined the Bladeburner faction yet
}

// Helpers to determine the the dict keys with the lowest/highest value (returns an array [key, minValue] for destructuring)
const getMinKeyValue = (dict, filteredKeys = null) => (filteredKeys || Object.keys(dict)).reduce(([k, min], key) =>
    dict[key] < min ? [key, dict[key]] : [k, min], [null, Number.MAX_VALUE]);
const getMaxKeyValue = (dict, filteredKeys = null) => (filteredKeys || Object.keys(dict)).reduce(([k, max], key) =>
    dict[key] > max ? [key, dict[key]] : [k, max], [null, -Number.MAX_VALUE]);

/** @param {NS} ns
 * The main loop that decides what we should be doing in bladeburner. */
async function mainLoop(ns) {
    ensureBladeburnerHashWorker(ns);
    // Get player's updated rank
    const rank = await getBBInfo(ns, 'getRank()');
    await ns.write('tasks/hash-bladeburner-state.json',JSON.stringify({at:Date.now(),ownerPid:ns.pid,nodeReset:resetInfo.lastNodeReset,augReset:resetInfo.lastAugReset,joined:true,rank}),'w');
    // Ensure we're in the bladeburner faction ASAP
    if (!inFaction) await tryJoinFaction(ns, rank);
    // Preserve every active Black Op before choosing a city or a replacement action.
    const observedAction=await getBBInfo(ns,'getCurrentAction()');
    const teamNow=Date.now();
    let developmentSaved;try{developmentSaved=JSON.parse(ns.read('tasks/bladeburner-development.json'));}catch{}
    const developmentNow=teamNow;
    const trainingProgress=bladeburnerTrainingProgress(developmentSaved,resetInfo,developmentNow,ns.pid,observedAction?.name==='Training');
    timesTrained=trainingProgress.trainingTotal;
    const developmentContinuing=developmentSaved?.augReset===resetInfo.lastAugReset&&developmentSaved?.budget?.nodeReset===resetInfo.lastNodeReset&&developmentSaved?.training&&observedAction?.name==='Training';
    const developmentBudget=bladeburnerRecruitmentBudget(developmentSaved?.budget,resetInfo.lastNodeReset,developmentNow,developmentSaved?.at??developmentNow,developmentContinuing,600000);
    if(isBlackOp(observedAction)||rankSamples.length&&rank<rankSamples.at(-1).rank)rankSamples=[];
    rankSamples.push({at:teamNow,rank});
    rankSamples=rankSamples.filter(sample=>teamNow-sample.at<=300000).slice(-180);
    const rankSpan=teamNow-rankSamples[0].at;
    const measuredRankRate=rankSpan>=60000&&rank>rankSamples[0].rank?(rank-rankSamples[0].rank)*1000/rankSpan:null;
    teamBudget=bladeburnerRecruitmentBudget(teamBudget,resetInfo.lastNodeReset,teamNow,teamLastTick,observedAction?.name==='Recruitment');
    teamLastTick=teamNow;
    // Persist accounting even while Black Ops, maintenance, or other activity owns the player.
    let previousTeamPlan;try{const saved=JSON.parse(ns.read(teamStatusFile));if(saved.nodeReset===resetInfo.lastNodeReset)previousTeamPlan=saved;}catch{}
    await ns.write(teamStatusFile,JSON.stringify({...previousTeamPlan,at:teamNow,pid:ns.pid,...teamBudget,state:isBlackOp(observedAction)?'protected-black-op':previousTeamPlan?.state||'observing',budgetMinutes:options['recruitment-budget-minutes'],recruiting:observedAction?.name==='Recruitment'}),'w');
    if(isBlackOp(observedAction)){lastAssignedTask=observedAction.name;return;}
    if(maintenanceRequested(ns)) {
        await ns.write(teamStatusFile,JSON.stringify({at:teamNow,pid:ns.pid,...teamBudget,state:'maintenance',reason:'Controller maintenance',budgetMinutes:options['recruitment-budget-minutes'],recruiting:observedAction?.name==='Recruitment'}),'w');
        if(ownsRecruitment&&observedAction?.name==='Recruitment')
            await getNsDataThroughFile(ns,'ns.isRunning(ns.args[0])&&ns.bladeburner.getCurrentAction()?.name==="Recruitment"?ns.bladeburner.stopBladeburnerAction():false','/Temp/bladeburner-stop-recruitment.txt',[ns.pid]);
        return;
    }
    // See if we are able to do bladeburner work
    if (!(await canDoBladeburnerWork(ns))) {
        // A prior recruitment target cannot reserve sleeves while player work prevents using the team.
        await ns.write(teamStatusFile,JSON.stringify({at:Date.now(),pid:ns.pid,...teamBudget,state:'waiting-for-player',reason:'Player activity prevents Bladeburner work',budgetMinutes:options['recruitment-budget-minutes'],recruiting:false}),'w');
        return;
    }

    // NEXT STEP: Gather data needed to determine what and where to work
    // If any blackops have been completed, remove them from the list of remaining blackops
    const blackOpsToBeDone = await getBBDictByActionType(ns, 'getActionCountRemaining', "Black Operations", remainingBlackOpsNames);
    remainingBlackOpsNames = remainingBlackOpsNames.filter(n => blackOpsToBeDone[n] === 1);
    const nextBlackOp = remainingBlackOpsNames.length === 0 ? null : remainingBlackOpsNames[0];
    let trainingMilestone=bladeburnerTrainingMilestone(developmentSaved?.trainingMilestone,{reset:resetInfo,ownerPid:ns.pid,target:nextBlackOp,total:timesTrained,externalTotal:Math.max(0,Number(developmentSaved?.externalTrainingTotal)||0),limit:options['training-limit'],now:Date.now()});
    // If we have completed the last bladeburner operation notify the user that they can leave the BN
    if (nextBlackOp == null && !lastBlackOpComplete) {
        const msg = `Bladeburner has completed the last BlackOp! (At ${formatDuration(getTimeInBitnode())}). ` +
            `You can destroy the Bitnode on the Bladeburner > BlackOps tab.`;
        log(ns, `SUCCESS: ${msg}`, true, 'success');
        // Autopilot handles departure; avoid a blocking completion popup.
        lastBlackOpComplete = true;
    }

    // Gather the count of available contracts / operations
    const contractCounts = await getBBDictByActionType(ns, 'getActionCountRemaining', "Contracts", contractNames);
    const operationCounts = await getBBDictByActionType(ns, 'getActionCountRemaining', "Operations", operationNames);
    // Define a helper that gets the count for an action based only on the name (type is auto-determined)
    const getCount = actionName => contractNames.includes(actionName) ? contractCounts[actionName] :
        operationNames.includes(actionName) ? operationCounts[actionName] :
            generalActionNames.includes(actionName) ? Number.POSITIVE_INFINITY :
                remainingBlackOpsNames.includes(actionName) ? 1 : 0;
    // Create some quick-reference collections of action names that are limited in count and/or reserved for special purpose
    const limitedActions = operationNames.concat(contractNames);
    if (nextBlackOp) limitedActions.unshift(nextBlackOp);
    const stockReserve=options['stealth-retirement-reserve'];
    const guardReady=await ensureSurplusStockGuard(ns,getCount(antiChaosOperation),stockReserve);
    if(ownsSurplus&&!guardReady){
        try{if(ns.bladeburner.getCurrentAction()?.name===antiChaosOperation)ns.bladeburner.stopBladeburnerAction();}catch{}
        ownsSurplus=false;
    }
    // Population reserves keep Tracking/Investigation/Undercover whole so the success-chance estimate can be
    // sharpened. That is only worth paying while the next Black Op still needs the estimate: once it clears the
    // threshold, the estimate is redundant and those whole actions are the only rank supply left. Chaos protection
    // (stealth reserve) is kept either way, because chaos moves the real chance, not just the estimate.
    let nextBlackOpChanceReady=false;
    // One RAM-dodged quote per half minute: this loop runs every update-interval, and spawning a temp script
    // every tick to re-learn the same success chance would cost more than the reserve it saves.
    if(nextBlackOp&&(!blackOpChanceCache||blackOpChanceCache.name!==nextBlackOp||Date.now()-blackOpChanceCache.at>30000)){
        try{
            const chance=await getNsDataThroughFile(ns,'ns.bladeburner.getActionEstimatedSuccessChance(ns.args[0], ns.args[1])',
                '/Temp/bladeburner-blackop-chance.txt',['Black Operations',nextBlackOp]);
            blackOpChanceCache={name:nextBlackOp,at:Date.now(),ready:Array.isArray(chance)&&chance.length===2&&chance.every(v=>Number.isFinite(v)&&v>=options['success-threshold'])};
        }catch{blackOpChanceCache=null;}
    }
    nextBlackOpChanceReady=!!blackOpChanceCache&&blackOpChanceCache.name===nextBlackOp&&blackOpChanceCache.ready;
    const rankReserves={stealth:stockReserve,population:nextBlackOpChanceReady?0:options['reserved-action-count'],maxRank:maxRankNeeded,guardReady};
    const reservedActions=limitedActions.filter(name=>bladeburnerRankSupply(name,getCount(name),rank,rankReserves)===0);
    await ns.write('tasks/bladeburner-rank-reserves.json',JSON.stringify({...rankReserves,at:Date.now(),ownerPid:ns.pid,nodeReset:resetInfo.lastNodeReset,augReset:resetInfo.lastAugReset,guardPid:guardReady?surplusGuardPid:0}),'w');
    if (nextBlackOp && rank < blackOpsRanks[nextBlackOp]) reservedActions.push(nextBlackOp); // Remove blackop from "available actions" if we have insufficient rank.
    const unreservedActions = limitedActions.filter(o => !reservedActions.includes(o));
    // Quote only currently usable, unreserved work after refreshing counts and Black Ops.
    await spendSkillPoints(ns,unreservedActions.filter(name=>name!==nextBlackOp&&getCount(name)>=1).map(name=>[name,contractNames.includes(name)?'Contracts':'Operations']));
    //log(ns, 'Unreserved Action Counts: ' + unreservedActions.map(a => `${a}: ${getCount(a)}`).join(", ")); // Debug log to see what unreserved actions remain
    //log(ns, 'Reserved Action Counts: ' + reservedActions.map(a => `${a}: ${getCount(a)}`).join(", ")); // Debug log to see what unreserved actions remain

    // NEXT STEP: Determine which city to work in
    // Get the population, communities, and chaos in each city
    const cityGrowthTarget=nextBlackOp&&rank>=blackOpsRanks[nextBlackOp]?nextBlackOp:null;
    const cityState=await readBladeburnerSnapshot(ns,getNsDataThroughFile,cityNames,cityGrowthTarget,resetInfo);
    const capabilityKey=bladeburnerCapabilityKey(cityState.capabilities,resetInfo);
    if(capabilityKey===null||capabilityKey!==lastCapabilityKey){cityPlanCache=null;levelPlanCache=null;}
    lastCapabilityKey=capabilityKey;
    const populationByCity=cityState.population,communitiesByCity=cityState.communities,chaosByCity=cityState.chaos;
    let goToCity, population, travelReason, goingRaiding = false;

    // SPECIAL CASE: GO TO LOWEST-POPULATION CITY
    // If the only operations left to us are "Raid" (reduces population by a %, which, counter-intuitively, is bad for us),
    // thrash the city with the lowest population (but still having some communities to enable Raid).
    if (getCount("Raid") > 0 && unreservedActions.every(c => getCount(c) == 0)) {
        const raidableCities = raidCities(cityNames,populationByCity,communitiesByCity,options['allow-raiding-highest-pop-city']); // Cities with at least one community
        // Only allow Raid if we would not be raiding our highest-population city (need to maintain at least one)

        goingRaiding = raidableCities.length > 0;
        if (goingRaiding) { // Select the raid-able city with the smallest population
            [goToCity, population] = getMinKeyValue(populationByCity, raidableCities);
            travelReason = `Lowest population (${formatNumberShort(population)}) city with communities (${communitiesByCity[goToCity]}) to use up ${getCount("Raid")} Raid operations`;
        }// else log(ns, `INFO: Cannot use up raid operations because there are ${raidableCities.length} cities with communities. ` +
        //    `(--allow-raiding-highest-pop-city is set to ${options['allow-raiding-highest-pop-city']})`);
    }
    // SPECIAL CASE: GO TO HIGHEST-CHAOS CITY
    if (!goToCity && unreservedActions.every(c => getCount(c) == 0)) {
        let [maxChaosCity, maxChaos] = getMaxKeyValue(chaosByCity, cityNames);
        // If all we have left is "Stealth Retirement Operation", switch to the city with the most chaos (if it's a decent amount), and use them up.
        if (getCount("Stealth Retirement Operation") >= 1 && maxChaos > options['chaos-recovery-threshold']) {
            goToCity = maxChaosCity;
            travelReason = `Highest-chaos (${maxChaos.toFixed(1)}) city to use up Stealth Retirement Operations`;
        } else if (maxChaos > options['max-chaos']) {
            goToCity = maxChaosCity;
            travelReason = `Nothing better to do, and city chaos ${maxChaos.toFixed(1)} is above --max-chaos threshold ${options['max-chaos']} - should use Diplomacy`;
        }
    } // Also, if we have nothing to do (even no Stealth Retirement), but chaos is above 'max-chaos' in some city, switch to it to do Diplomacy

    let currentCity=cityState.currentCity;
    // Compare safe levels across cities; retain current levels when optimization is disabled.
    if(!goToCity&&Date.now()>currentTaskEndTime)try {
        const cities=cityNames.filter(city=>chaosByCity[city]<=options['chaos-recovery-threshold']);
        const candidates=cities.length?cities:cityNames;
        const actions=unreservedActions.filter(name=>name!==nextBlackOp&&getCount(name)>=1).map(name=>[name,contractNames.includes(name)?'Contracts':'Operations']);
        const squadKey=bladeburnerSquadKey(cityState.squads);
        if(squadKey===null)cityPlanCache=null;
        const cityStats=captureBladeburnerStatAnchor(cityState.stats);
        if(bladeburnerStatsChanged(cityPlanCache?.stats,cityStats))cityPlanCache=null;
        const cityEnvironment=captureBladeburnerCityEnvironment(candidates,populationByCity,chaosByCity);
        const maintenanceKey=bladeburnerCityMaintenanceKey(cityState.maintenance);
        const reserveSupply=actions.map(([name])=>[name,Math.min(30,bladeburnerRankSupply(name,getCount(name),rank,rankReserves))]);
        const key=JSON.stringify([cityGrowthTarget,candidates,actions,options['update-interval'],options['success-threshold'],options['disable-level-optimization'],maintenanceKey,rankReserves,reserveSupply,currentCity,squadKey,cityState.trainingVitals?.stamina?.[1]??null,Math.min(121000,Math.floor(Math.max(0,cityState.maintenance?.bonusMs??0)/1000)*1000),Math.min(30,Math.max(0,(120000-developmentBudget.spentMs)/1000))]);
        if(!cityPlanCache||cityPlanCache.key!==key||maintenanceKey===null||bladeburnerCityEnvironmentChanged(cityPlanCache.environment,cityEnvironment)||Date.now()-cityPlanCache.at>=15000){
            const rows=await getNsDataThroughFile(ns,`(() => {const b=ns.bladeburner,p=ns.getPlayer(),stamina=b.getStamina(),cyber=1+.02*b.getSkillLevel("Cyber\'s Edge"),agility=p.skills.agility*(1+.02*b.getSkillLevel("Reaper"))*(1+.04*b.getSkillLevel("Evasive System"));const metadata=JSON.parse(ns.args[7]||'null'),combatXpValue=(${combatXpValue.toString()}),rawGrowth=(${bladeburnerGrowthChoice.toString()}),rankRate=(${bladeburnerRankRate.toString()}),context=metadata?{metadata,speedWeight:.25,growthSupply:JSON.parse(ns.args[11]??'null'),player:p,effective:{strength:1+.02*b.getSkillLevel("Reaper"),defense:1+.02*b.getSkillLevel("Reaper"),dexterity:(1+.02*b.getSkillLevel("Reaper"))*(1+.04*b.getSkillLevel("Evasive System")),agility:(1+.02*b.getSkillLevel("Reaper"))*(1+.04*b.getSkillLevel("Evasive System"))},inferLevels:true}:null,hyperdrive=context?b.getSkillLevel("Hyperdrive"):0,weights=JSON.parse(ns.args[8]||'{}'),data=JSON.parse(ns.args[4]);const growth=context?(${bladeburnerStaminaGrowthSource})(b,context,hyperdrive,rawGrowth,ns.args[10]??30,ns.args[12]??2):rawGrowth;const rows=(${probeBladeburnerCities.toString()})(b,JSON.parse(ns.args[0]),JSON.parse(ns.args[1]),ns.args[2],()=>ns.isRunning(ns.args[3])&&(${bbMutationGuard}),JSON.parse(ns.args[4]),(${bladeburnerRankRate.toString()}),(${bladeburnerStaminaChance.toString()}),{...(${readBladeburnerMaintenance.toString()})(b,p.skills.charisma,ns.args[6],{sleeves:ns.sleeve,success:ns.args[2],difficulty:JSON.parse(ns.args[4]),forecast:(${bladeburnerStaminaChance.toString()})}),stamina,regen:(.0085+stamina[1]/70000)*Math.pow(agility,.17)*cyber*p.mults.bladeburner_stamina_gain,hrc:stamina[1]*.01/60},ns.args[5]?null:(${planBladeburnerLevels.toString()}),()=>(${readBladeburnerMaintenance.toString()})(b,p.skills.charisma,ns.args[6],{sleeves:ns.sleeve,success:ns.args[2],difficulty:JSON.parse(ns.args[4]),forecast:(${bladeburnerStaminaChance.toString()})}),context?(name)=>(chance,metrics)=>(${bladeburnerCityGrowthScore.toString()})(chance,metrics,data[name],weights[name],context,hyperdrive,rankRate,growth,context.growthSupply?(context.growthSupply[name]??null):undefined):null,context?(candidates)=>(${scoreBladeburnerCityFallback.toString()})(candidates,context,hyperdrive,weights,data,growth,rankRate):null);const trainingBaseline=context?(${quoteBladeburnerCityTraining.toString()})(b,ns.args[9],context,(${bladeburnerStaminaChance.toString()}),growth):null;return rows?.map(row=>({...row,objective:context?'combat-xp':'rank',scoreBasis:context?(growth.staminaAdjusted?'stamina-effective-competence':'xp-competence'):'rank',trainingBaseline}))??null;})()`,'/Temp/bladeburner-city-plan.txt',[JSON.stringify(candidates),JSON.stringify(actions),options['success-threshold'],ns.pid,JSON.stringify(bladeburnerDifficulty),options['disable-level-optimization'],options['chaos-recovery-threshold'],JSON.stringify(cityGrowthTarget?blackOpMetadata[cityGrowthTarget]??null:null),JSON.stringify(bladeburnerXpWeights),cityGrowthTarget||'',Math.min(30,Math.max(0,(120000-developmentBudget.spentMs)/1000)),JSON.stringify(Object.fromEntries(reserveSupply)),Math.max(1,(options['update-interval']??2000)/1000)]);
            if(!Array.isArray(rows)||rows.length!==candidates.length||candidates.some(city=>!rows.some(row=>row?.city===city))||rows.some(row=>!Number.isFinite(row.score)||row.score<0))throw Error('City probe did not complete');
            cityPlanCache={key,at:Date.now(),rows,environment:cityEnvironment,stats:cityStats};
        }
        const trainingBaseline=refreshBladeburnerTrainingVitals(cityPlanCache.rows?.[0]?.trainingBaseline,cityState.trainingVitals,cityGrowthTarget,currentCity,resetInfo,blackOpMetadata[cityGrowthTarget]?.baseDifficulty,bladeburnerStaminaChance);
        const trainingBaselineAllowed=!!trainingBaseline&&bladeburnerTrainingPayoff(trainingMilestone,trainingBaseline,Math.max(0,...cityPlanCache.rows.map(r=>Number.isFinite(r.score)?r.score:0)),Date.now());
        const cityRows=applyBladeburnerTrainingBaseline(cityPlanCache.rows,currentCity,trainingBaselineAllowed?trainingBaseline:null,
            {rank,requiredRank:cityGrowthTarget?blackOpsRanks[cityGrowthTarget]:NaN,threshold:options['success-threshold'],remainingMs:120000-developmentBudget.spentMs,trainingEnabled:trainingMilestone.eligible,enabled:!!cityGrowthTarget&&!lowHealthTriggered&&!lowStaminaTriggered,lowStaminaPct:options['low-stamina-pct']},bladeburnerDevelopmentAction);
        const choice=chooseBladeburnerCity(cityRows,currentCity);
        if(choice&&chaosByCity[choice.city]<=options['chaos-recovery-threshold']){goToCity=choice.city;population=populationByCity[goToCity];travelReason=(choice.objective==='combat-xp'?'Best estimated combat-growth rate: ':'Best estimated sustained rank rate: ')+(choice.objective==='combat-xp'?choice.score.toPrecision(3):choice.score.toFixed(3))+'/sec using '+choice.action+(choice.level===null?'':' level '+choice.level);}
    } catch(error) {cityPlanCache=null;ns.print('City throughput planning unavailable; using population fallback: '+String(error));}

    // GENERAL FALLBACK: GO TO HIGHEST-POPULATION CITY
    if (!goToCity) { // Otherwise, cities with higher populations give better operation chances
        // Try to narrow down the cities we wish to work in to the ones with no chaos penalties
        let acceptableCities = cityNames.filter(city => chaosByCity[city] <= options['chaos-recovery-threshold']);
        // Pick the city (within chaos thresholds) with the highest population to maximize success chance.
        // If no city is within thresholds, stay among the least chaotic ones: picking by population alone moved BN6.2
        // from Aevum (chaos 79) to Chongqing (chaos 12.6m, 2% Assassination) for a 1% larger population.
        const leastChaos = Math.min(...cityNames.map(city => chaosByCity[city]).filter(Number.isFinite));
        const calmest = cityNames.filter(city => chaosByCity[city] <= Math.max(leastChaos * 2, options['chaos-recovery-threshold']));
        [goToCity, population] = getMaxKeyValue(populationByCity, acceptableCities.length > 0 ? acceptableCities : calmest.length > 0 ? calmest : cityNames);
        travelReason = `Highest population (${formatNumberShort(population)}) city, with chaos ${chaosByCity[goToCity].toFixed(1)}` +
            (acceptableCities.length == 0 ? ` (all cities above chaos threshold of ${options['chaos-recovery-threshold']})` : '');
    }

    // Change cities if we aren't blocked on our last task, and found a better city to work in
    if (currentCity != goToCity && Date.now() > currentTaskEndTime && (await switchToCity(ns, goToCity, travelReason)))
        currentCity = goToCity;

    const rankGap=nextBlackOp?Math.max(0,blackOpsRanks[nextBlackOp]-rank):0;
    const rankEtaMs=rankGap===0?0:measuredRankRate>0?rankGap/measuredRankRate*1000:null;
    // Support sleeves can prepare in parallel. Human recruitment still yields to useful rank work below the gate.
    const preparingTeam=rankGap>0&&bladeburnerTeamPreparationWindow(rankEtaMs,options['recruitment-budget-minutes']);
    let teamPlan={state:'not-needed',reason:!nextBlackOp?'All Black Ops are complete':options['team-cap']===0?'Team use disabled by team cap':rank<blackOpsRanks[nextBlackOp]?'More rank is required before the next Black Op':'No recruitment target'};
    if(options['team-cap']>0&&nextBlackOp&&(rankGap===0||preparingTeam)){
      try{teamPlan=await getNsDataThroughFile(ns,`ns.isRunning(ns.args[3])&&(${bbMutationGuard}) ? (${prepareBladeburnerTeam.toString()})({getTeamSize:(...a)=>ns.bladeburner.getTeamSize(...a),setTeamSize:(...a)=>ns.bladeburner.setTeamSize(...a),getActionEstimatedSuccessChance:(...a)=>ns.bladeburner.getActionEstimatedSuccessChance(...a),getStamina:()=>ns.bladeburner.getStamina()},ns.args[0],ns.args[1],ns.args[2],(${requiredBladeburnerTeam.toString()}),(${bladeburnerStaminaChance.toString()}),ns.args[4]) : {state:"protected-work"}`,'/Temp/bladeburner-team-plan.txt',[nextBlackOp,options['success-threshold'],options['team-cap'],ns.pid,blackOpMetadata[nextBlackOp]?.baseDifficulty??null]);}
      catch(error){teamPlan={state:'unavailable',error:String(error)};}
    }
    let teamTrial=false,teamTrialTarget=0;
    if(rankGap>0&&!preparingTeam&&!options['disable-recruitment']){
      teamTrialTarget=Math.max(0,Math.min(Number.isInteger(options['team-trial-size'])?options['team-trial-size']:0,options['team-cap']));
      if(teamTrialTarget>0)try{
        const currentTeam=await getNsDataThroughFile(ns,'ns.bladeburner.getTeamSize()','/Temp/bladeburner-team-size.txt');
        if(Number.isInteger(currentTeam)&&currentTeam>=0){
          teamTrial=true;
          teamPlan=currentTeam>=teamTrialTarget?{state:'ready',available:currentTeam,required:teamTrialTarget,reason:'Rank-grind team trial active'}:{state:'needs-recruitment',available:currentTeam,required:teamTrialTarget,reason:'Bounded rank-grind team trial'};
        }
      }catch{}
    }
    let teamSleeves={supporting:null,healthy:null};
    try{teamSleeves=await getNsDataThroughFile(ns,'(() => {try{const ids=Array.from({length:ns.sleeve.getNumSleeves()},(_,i)=>i);return {supporting:ids.filter(i=>ns.sleeve.getTask(i)?.type==="SUPPORT").length,healthy:ids.filter(i=>{const s=ns.sleeve.getSleeve(i);return s.shock===0&&s.sync>=100;}).length};}catch{return {supporting:null,healthy:null};}})()','/Temp/bladeburner-team-sleeves.txt');}catch{}
    Object.assign(teamPlan,{rankGap,rankEtaMs,measuredRankRate,preparingTeam,supportingSleeves:teamSleeves.supporting,healthySleeves:teamSleeves.healthy,teamCap:options['team-cap'],trial:teamTrial,trialTarget:teamTrialTarget});
    await ns.write(teamStatusFile,JSON.stringify({at:Date.now(),pid:ns.pid,...teamBudget,...teamPlan,target:nextBlackOp,budgetMinutes:options['recruitment-budget-minutes'],recruiting:observedAction?.name==='Recruitment'}),'w');
    let levelPlans={},rankBonusMs=null;
    if(!options['disable-level-optimization'])try {
        const actions=limitedActions.filter(name=>getCount(name)>0&&name!==nextBlackOp).map(name=>[name,contractNames.includes(name)?'Contracts':'Operations']);
        const planning=await getNsDataThroughFile(ns,`(() => {const b=ns.bladeburner,p=ns.getPlayer(),stamina=b.getStamina(),skills=Object.fromEntries(b.getSkillNames().map(name=>[name,b.getSkillLevel(name)]));let bonusMs=0;try{bonusMs=b.getBonusTime();}catch{}return {bonusMs,maintenance:(${readBladeburnerMaintenance.toString()})(b,p.skills.charisma,ns.args[1],{sleeves:ns.sleeve,success:ns.args[2],difficulty:JSON.parse(ns.args[3]),forecast:(${bladeburnerStaminaChance.toString()})}),skills,population:b.getCityEstimatedPopulation(b.getCity()),stats:p.skills,exp:p.exp,mults:p.mults,stamina,team:b.getTeamSize(),actions:JSON.parse(ns.args[0]).map(([name,type])=>[name,type,b.getActionCurrentLevel(type,name),b.getActionMaxLevel(type,name),b.getActionAutolevel(type,name),type==="Operations"?b.getTeamSize(type,name):0])};})()`,'/Temp/bladeburner-planning-context.txt',[JSON.stringify(actions),options['chaos-recovery-threshold'],options['success-threshold'],JSON.stringify(bladeburnerDifficulty)]);
        rankBonusMs=planning.bonusMs;
        const effectiveAgility=planning.stats.agility*(1+.02*(planning.skills.Reaper||0))*(1+.04*(planning.skills['Evasive System']||0));
        const staminaSkill=1+.02*(planning.skills["Cyber's Edge"]||0);
        const recovery={...planning.maintenance,stamina:planning.stamina,actions:bladeburnerDifficulty,regen:(.0085+planning.stamina[1]/70000)*Math.pow(effectiveAgility,.17)*staminaSkill*planning.mults.bladeburner_stamina_gain,hrc:planning.stamina[1]*.01/60};
        const maintenance=planning.maintenance,control=maintenance?.chaosControl,cleanup=control?.cleanup;
        // Keep count/stamina noise from defeating the existing short-lived cache.
        const maintenanceKey=[maintenance?.recruitment,control?.time,control?.charisma,control?.threshold,control?.sleeveLogRate,cleanup?[cleanup.team,Math.floor(cleanup.count),cleanup.time,cleanup.gain,cleanup.loss,cleanup.chance,cleanup.rawChance,cleanup.staminaCost,cleanup.threshold,Math.floor(50*cleanup.stamina[0]/Math.max(1e-9,cleanup.stamina[1])),cleanup.stamina[1]]:null];
        const growthContext=nextBlackOp&&rankGap===0?{speedWeight:.25,metadata:blackOpMetadata[nextBlackOp],growthSupply:Object.fromEntries(actions.map(([name])=>[name,Math.min(30,bladeburnerRankSupply(name,getCount(name),rank,rankReserves))])),player:{skills:planning.stats,exp:planning.exp,mults:planning.mults},effective:{strength:1+.02*(planning.skills.Reaper||0),defense:1+.02*(planning.skills.Reaper||0),dexterity:(1+.02*(planning.skills.Reaper||0))*(1+.04*(planning.skills['Evasive System']||0)),agility:(1+.02*(planning.skills.Reaper||0))*(1+.04*(planning.skills['Evasive System']||0))},inferLevels:true}:null;
        const key=JSON.stringify([growthContext?.metadata,growthContext?.growthSupply,currentCity,Math.floor(chaosByCity[currentCity]*2),Math.floor(planning.population/1000000),planning.stats,planning.mults,planning.skills,maintenanceKey,planning.stamina[1],planning.team,planning.actions,teamPlan.required,teamSleeves.supporting,Math.floor(50*planning.stamina[0]/Math.max(1e-9,planning.stamina[1])),Math.min(121000,Math.floor(Math.max(0,planning.bonusMs??0)/1000)*1000),Math.min(30,Math.max(0,(120000-developmentBudget.spentMs)/1000))]);
        if(bladeburnerPlanCacheValid(levelPlanCache,key,Date.now()))levelPlans=levelPlanCache.plans;
        else {
            levelPlans=await getNsDataThroughFile(ns,`(()=>{const combatXpValue=(${combatXpValue.toString()}),allowed=()=>ns.isRunning(ns.args[2])&&(${bbMutationGuard}),context=JSON.parse(ns.args[7]),growth=context?(${bladeburnerStaminaGrowthSource})(ns.bladeburner,context,ns.args[8],(${bladeburnerGrowthChoice.toString()}),ns.args[10]??30):null;return context?(${planBladeburnerGrowthLevels.toString()})(ns.bladeburner,JSON.parse(ns.args[0]),ns.args[1],allowed,ns.args[3],ns.args[4],JSON.parse(ns.args[5]),JSON.parse(ns.args[6]),context,ns.args[8],JSON.parse(ns.args[9]),(${planBladeburnerTeams.toString()}),(${planBladeburnerLevels.toString()}),(${bladeburnerRankRate.toString()}),growth,(${bladeburnerStaminaChance.toString()})):(${planBladeburnerTeams.toString()})(ns.bladeburner,JSON.parse(ns.args[0]),ns.args[1],(${bladeburnerRankRate.toString()}),allowed,(${planBladeburnerLevels.toString()}),ns.args[3],ns.args[4],JSON.parse(ns.args[5]),JSON.parse(ns.args[6]),(${bladeburnerStaminaChance.toString()}));})()`,'/Temp/bladeburner-level-plan.txt',[JSON.stringify(actions),options['success-threshold'],ns.pid,Number.isInteger(teamPlan.required)?((teamPlan.trial)?0:teamPlan.required):options['team-cap'],options['team-cap'],JSON.stringify(teamSleeves.supporting),JSON.stringify(recovery),JSON.stringify(growthContext),planning.skills.Hyperdrive||0,JSON.stringify(bladeburnerXpWeights),Math.min(30,Math.max(0,(120000-developmentBudget.spentMs)/1000))]);
            levelPlanCache={key,at:Date.now(),plans:levelPlans};
        }
    } catch(error) {ns.print('Level planning unavailable; retaining native levels: '+String(error));}

    // Gather the success chance of contracts (based on our current city)
    const contractChances = await getBBDictByActionType(ns, 'getActionEstimatedSuccessChance', "Contracts", contractNames);
    const operationChances = await getBBDictByActionType(ns, 'getActionEstimatedSuccessChance', "Operations", operationNames);
    const nativeActionChances={...contractChances,...operationChances};
    for(const [name,plan]of Object.entries(levelPlans)) {
        if(contractNames.includes(name))contractChances[name]=plan.chance;
        else operationChances[name]=plan.chance;
    }
    const stamina = await getBBInfo(ns, `getStamina()`);
    const blackOpsRawChance = nextBlackOp === null ? [0, 0] : // Rank eligibility is separate from combat capability.
        (await getBBDictByActionType(ns, 'getActionEstimatedSuccessChance', "Black Operations", [nextBlackOp]))[nextBlackOp];
    const blackOpsChance=nextBlackOp?bladeburnerStaminaChance(blackOpsRawChance,stamina,blackOpMetadata[nextBlackOp]?.baseDifficulty)||[0,0]:[0,0];
    const blackOpStaminaBlocked=!!nextBlackOp&&rank>=blackOpsRanks[nextBlackOp]&&stamina[0]<stamina[1]*.99&&(teamPlan.state==='needs-stamina'||blackOpsRawChance[0]>=options['success-threshold']&&blackOpsChance[0]<options['success-threshold']);
    // Define some helpers for determining min/max chance for each action
    const getChance = actionName => contractNames.includes(actionName) ? contractChances[actionName] :
        operationNames.includes(actionName) ? operationChances[actionName] :
            generalActionNames.includes(actionName) ? [1, 1] : nextBlackOp == actionName ? blackOpsChance : [0, 0];
    const minChance = actionName => getChance(actionName)[0];
    const maxChance = actionName => getChance(actionName)[1];

    // Fetch live action rewards and durations together. Older APIs can retain list-order selection.
    let actionMetrics={},farmingContext=null,adaptiveFarm=null;
    try {
        const actions=limitedActions.map(name=>[name,name===nextBlackOp?'Black Operations':contractNames.includes(name)?'Contracts':'Operations']);
        const quotedMetrics=await getNsDataThroughFile(ns,
            `(() => {const api=ns.bladeburner,data=JSON.parse(ns.args[2]),maintenance=(${readBladeburnerMaintenance.toString()})(api,ns.getPlayer().skills.charisma,ns.args[1],{sleeves:ns.sleeve,success:ns.args[3],difficulty:data,forecast:(${bladeburnerStaminaChance.toString()})});const p=ns.getPlayer(),stamina=api.getStamina(),cyber=1+.02*api.getSkillLevel("Cyber's Edge"),effectiveAgility=p.skills.agility*(1+.02*api.getSkillLevel("Reaper"))*(1+.04*api.getSkillLevel("Evasive System")),regen=(.0085+stamina[1]/70000)*Math.pow(effectiveAgility,.17)*cyber*p.mults.bladeburner_stamina_gain;return {context:{hp:p.hp,money:p.money,reserve:Math.max(0,Number(ns.read("reserve.txt"))||0),hrcTime:api.getActionTime("General","Hyperbolic Regeneration Chamber")},metrics:Object.fromEntries(JSON.parse(ns.args[0]).map(([name,type])=>{const metrics={time:api.getActionTime(type,name),gain:api.getActionRankGain(type,name),loss:api.getActionRankLoss(type,name),level:type==="Black Operations"?1:api.getActionCurrentLevel(type,name),autoLevel:type==="Black Operations"?false:api.getActionAutolevel(type,name)};if(type!=="Black Operations"&&maintenance.chaosControl&&data[name]?.chaos)metrics.chaosControl={...maintenance.chaosControl,effect:data[name].chaos};if(type==="Operations"){metrics.team=api.getTeamSize(type,name);metrics.recruitment=maintenance.recruitment;}if(data[name]){metrics.difficulty=data[name].base*Math.pow(data[name].factor,metrics.level-1);metrics.count=api.getActionCountRemaining(type,name);metrics.staminaCost=.285*(Math.pow(metrics.difficulty,.28)+metrics.difficulty/650);metrics.staminaRegen=regen;metrics.hrcRegen=stamina[1]*.01/60;}return [name,metrics];}))};})()`,
            '/Temp/bladeburner-action-metrics.txt',[JSON.stringify(actions),options['chaos-recovery-threshold'],JSON.stringify(bladeburnerDifficulty),options['success-threshold']]);
        actionMetrics=quotedMetrics.metrics;farmingContext=quotedMetrics.context;
    } catch { /* Reward APIs unavailable: keep the existing ordering. */ }
    const nativeFarmingMetrics={...actionMetrics};
    const nativeFarmingChances=Object.fromEntries(Object.entries(nativeFarmingMetrics).filter(([name])=>nativeActionChances[name]).map(([name,m])=>[name,bladeburnerStaminaChance(nativeActionChances[name],stamina,m.difficulty)||[0,0]]));
    // Native levels also receive the forecast when level optimization is disabled or no safe plan exists.
    for(const name of [...contractNames,...operationNames])if(!levelPlans[name]){
        const data=bladeburnerDifficulty[name],level=actionMetrics[name]?.level;
        if(data&&Number.isSafeInteger(level)&&level>=1){
            const chances=contractNames.includes(name)?contractChances:operationChances;
            chances[name]=bladeburnerStaminaChance(chances[name],stamina,data.base*Math.pow(data.factor,level-1))||[0,0];
        }
    }
    for(const [name,plan]of Object.entries(levelPlans))actionMetrics[name]={...actionMetrics[name],...plan.metrics};
    const actionChances={...contractChances,...operationChances,...(nextBlackOp?{[nextBlackOp]:blackOpsChance}:{})};

    const statReadiness=observeBbStatReadiness(developmentSaved?.statReadiness,{target:nextBlackOp,nodeReset:resetInfo.lastNodeReset,augReset:resetInfo.lastAugReset,city:currentCity,chance:blackOpsChance,threshold:options['success-threshold'],at:Date.now(),rankEtaMs});
    await ns.write('tasks/bladeburner-sleeve-plan.json',JSON.stringify({at:Date.now(),pid:ns.pid,nodeReset:resetInfo.lastNodeReset,augReset:resetInfo.lastAugReset,chaos:chaosByCity[currentCity],target:nextBlackOp,rankReady:!!nextBlackOp&&rank>=blackOpsRanks[nextBlackOp],preparingStats:statReadiness.preparingStats,rankEtaMs,statEtaMs:statReadiness.statEtaMs,statStalled:statReadiness.statStalled,chance:nextBlackOp?blackOpsChance:null,threshold:options['success-threshold'],farmingUncertain:bladeburnerActionCandidates(unreservedActions.filter(name=>name!==nextBlackOp),Object.fromEntries(unreservedActions.map(name=>[name,getCount(name)])),actionChances,options['success-threshold']).uncertain.length>0,rankSupply:bladeburnerRankRunway(unreservedActions.filter(name=>name!==nextBlackOp&&getChance(name)?.[0]>=options['success-threshold']).map(name=>{const metrics=actionMetrics[name],timing={},rate=metrics?bladeburnerRankRate(getChance(name),metrics,timing):null;return {name,supply:bladeburnerRankSupply(name,getCount(name),rank,rankReserves),time:metrics?.time,duty:timing.duty,rate};}),rankBonusMs),...(typeof stamina!=='undefined'&&Array.isArray(stamina)&&stamina.length>=2?{stamina:[stamina[0],stamina[1]],staminaPct:stamina[1]>0?stamina[0]/stamina[1]:null,staminaThreshold:typeof options!=='undefined'&&Number.isFinite(options['low-stamina-pct'])?options['low-stamina-pct']:undefined}:{}),...(typeof teamPlan!=='undefined'&&teamPlan&&Number.isInteger(teamPlan.available)?{teamSize:teamPlan.available,sleeveSize:Number.isInteger(teamPlan.supportingSleeves)?teamPlan.supportingSleeves:0,teamRequired:Number.isInteger(teamPlan.required)?teamPlan.required:null}:{}),...(typeof trainingMilestone!=='undefined'?{trainingEnabled:!!trainingMilestone?.eligible}:{}),counts:Object.fromEntries(unreservedActions.filter(a=>a!==nextBlackOp).map(a=>[a,getCount(a)]))}),'w');
    // NEXT STEP: Pick the action we should be working on.
    let bestActionName, reason,surplusSelected=false;
    const actionSummaryString = (action) => `Success Chance: ${(100 * minChance(action)).toFixed(1)}%` +
        (maxChance(action) - minChance(action) < 0.001 ? '' : ` to ${(100 * maxChance(action)).toFixed(1)}%`) + `, Remaining: ${getCount(action)}`

    // Trigger stamina recovery if we drop below our --low-stamina-pct configuration, and remain trigered until we've recovered to --high-stamina-pct
    // Stamina snapshot above also feeds the post-cost Black Op estimate.
    const staminaPct = stamina[0] / stamina[1];
    const recoveryActions=unreservedActions.filter(name=>name!==nextBlackOp&&getCount(name)>=1).map(name=>{
        const data=bladeburnerDifficulty[name],metrics=actionMetrics[name];
        const level=levelPlans[name]?.level??metrics?.level;
        const difficulty=data&&Number.isSafeInteger(level)?data.base*Math.pow(data.factor,level-1):NaN;
        // Keep native-level chances separate from post-cost plan estimates.
        // Changed-level plans cannot reuse these native-level quotes.
        const chance=nativeActionChances[name]?.[0];
        return levelPlans[name]&&levelPlans[name].level!==levelPlans[name].currentLevel?null:{chance,cost:.285*(Math.pow(difficulty,.28)+difficulty/650),...metrics};
    });
    const recoveryTarget=bladeburnerRecoveryTarget(stamina,recoveryActions,options['success-threshold'],options['high-stamina-pct']);
    const nativeTrainingObservation=captureNativeTrainingObservation(ns,observedAction?.name==='Training');
    player=nativeTrainingObservation.player;
    trainingMilestone=bladeburnerTrainingMilestone(developmentSaved?.trainingMilestone,{reset:resetInfo,ownerPid:ns.pid,target:nextBlackOp,total:timesTrained,externalTotal:Math.max(0,Number(developmentSaved?.externalTrainingTotal)||0),limit:options['training-limit'],now:Date.now(),observe:true,training:observedAction?.name==='Training',player,background:nativeTrainingObservation.background,workIdle:nativeTrainingObservation.workIdle,clock:nativeTrainingObservation.clock});
    const recovery=recoveryRequired(player.hp.current/Math.max(1,player.hp.max),staminaPct,{health:lowHealthTriggered,stamina:lowStaminaTriggered},options['low-stamina-pct'],recoveryTarget);
    lowHealthTriggered=recovery.health;lowStaminaTriggered=recovery.stamina;
    // If we are suffering a stamina penalty, perform an action that consumes no stamina
    if(lowHealthTriggered) {
        bestActionName='Hyperbolic Regeneration Chamber';reason='Recovering health before combat';
    } else if (lowStaminaTriggered) {
        bestActionName = chaosByCity[currentCity] > options['max-chaos'] ? "Diplomacy" : "Hyperbolic Regeneration Chamber";
        reason = `Stamina is low: ${(100 * staminaPct).toFixed(1)}% < ${(100 * options['low-stamina-pct']).toFixed(1)}%`
    } else if(blackOpStaminaBlocked){
        bestActionName='Hyperbolic Regeneration Chamber';reason='Recovering stamina for the next Black Op success roll';
    } else if(nextBlackOp&&rank>=blackOpsRanks[nextBlackOp]&&minChance(nextBlackOp)>=options['success-threshold']) {
        bestActionName=nextBlackOp;
        reason='Black Op ready: '+actionSummaryString(nextBlackOp);
    } // If current city chaos is greater than our threshold, keep it low with "Stealth Retirement" if odds are good
    else if (chaosByCity[currentCity] > options['chaos-recovery-threshold'] && getCount(antiChaosOperation) >= 1 && minChance(antiChaosOperation) > 0.99) {
        bestActionName = antiChaosOperation;
        reason = `Chaos is high: ${chaosByCity[currentCity].toFixed(2)} > ${options['chaos-recovery-threshold']} (--chaos-recovery-threshold) ${actionSummaryString(bestActionName)}`;
    } // If current city chaos is very high, we should be very wary of the snowballing effects, and try to reduce it.
    else if (chaosByCity[currentCity] > options['max-chaos']) {
        bestActionName = getCount(antiChaosOperation) >= 1 && minChance(antiChaosOperation) > 0.8 ? antiChaosOperation : "Diplomacy";
        reason = `Out of ${antiChaosOperation}s, and chaos ${chaosByCity[currentCity].toFixed(2)} is higher than --max-chaos ${options['max-chaos']}`;
    } // If we've previously detemined we will be raiding the lowest-population city
    else if (goingRaiding && minChance("Raid") >= options['success-threshold']) { // Use the same conservative probability as the native start guard.
        bestActionName = "Raid";
        reason = `Only remaining Operations. ${actionSummaryString(bestActionName)}`;
    } else { // Prefer reliable actions with the highest expected net rank per second.
        const candidateActions=unreservedActions.filter(a=>getCount(a)>=1);
        const candidates=bladeburnerActionCandidates(candidateActions,Object.fromEntries(candidateActions.map(a=>[a,getCount(a)])),actionChances,options['success-threshold']);
        const populationUncertain=candidates.uncertain.length>0;
        bestActionName=rankBladeburnerActions(candidates.reliable,actionChances,actionMetrics,nextBlackOp,bladeburnerRankRate)[0];
        // Field Analysis before farming when a higher-value action is only estimate-blocked: the native interval's
        // low end is scaled by pop/popEst, so a 64% population overestimate showed every operation (Assassination
        // included) at 61%-100% while the real chance was ~100%, and farming then ran Bounty Hunter instead (BN6.2,
        // 2026-12-01; Bladeburner Action.getEstimatedSuccessChance).
        // A zero low end (no population estimate, e.g. Raid in a city with no communities) is not estimate-blocked.
        const estimateBlocked=candidates.uncertain.some(a=>actionChances[a]?.[0]>0);
        if(!options['disable-adaptive-farming']&&farmingContext&&!estimateBlocked){
          const freshCash=blackOpCashHistory?.nodeReset===resetInfo.lastNodeReset&&blackOpCashHistory.augReset===resetInfo.lastAugReset&&Date.now()-blackOpCashHistory.at<60000?blackOpCashHistory.rate:null;
          adaptiveFarm=chooseBladeburnerFarm(candidateActions.filter(name=>name!==nextBlackOp&&name!==antiChaosOperation),nativeFarmingChances,nativeFarmingMetrics,{...farmingContext,baselineRate:bestActionName?bladeburnerRankRate(actionChances[bestActionName],actionMetrics[bestActionName]):0,threshold:options['success-threshold'],floor:Math.min(options['success-threshold'],options['farming-min-success']),contractFloor:options['contract-farming-min-success'],cashRate:freshCash},bladeburnerRankRate,blackOpHospitalCost);
          if(adaptiveFarm){bestActionName=adaptiveFarm.name;actionMetrics[bestActionName]=nativeFarmingMetrics[bestActionName];actionChances[bestActionName]=nativeFarmingChances[bestActionName];(contractNames.includes(bestActionName)?contractChances:operationChances)[bestActionName]=actionChances[bestActionName];levelPlans[bestActionName]={level:adaptiveFarm.level,currentLevel:adaptiveFarm.level,autoLevel:actionMetrics[bestActionName].autoLevel,currentTeam:actionMetrics[bestActionName].team,chance:actionChances[bestActionName],metrics:actionMetrics[bestActionName],score:adaptiveFarm.score,...(actionMetrics[bestActionName].team!==undefined?{team:actionMetrics[bestActionName].team}:{})};}
        }
        surplusSelected=bestActionName===antiChaosOperation;
        if (bestActionName) // If we found something to do, log details about its success chance range
            reason = (adaptiveFarm?.name===bestActionName?'Risk-adjusted rank farming: ':'')+actionSummaryString(bestActionName);

        // If there were no operations/contracts, resort to a "General" action which always have 100% chance, but take longer and gives less reward
        if (!bestActionName) {
            if (populationUncertain) { // Lower population uncertainty
                bestActionName = "Field Analysis";
                reason = `High population uncertainty in ${currentCity}`;
            } // If all (non-reserved) operation counts are 0, and chaos isn't too high, Incite Violence to get more work (logic above should subsequently reduce chaos)
            else if (unreservedActions.every(a => getCount(a) == 0) && cityNames.every(c => chaosByCity[c] < options['max-chaos'])) {
                bestActionName = "Incite Violence";
                let [maxChaosCity, maxChaos] = getMaxKeyValue(chaosByCity, cityNames);
                reason = `No work available, and max city chaos is ${maxChaos.toFixed(1)} in ${maxChaosCity}, ` +
                    `which is less than --max-chaos threshold ${options['max-chaos']}`;
            } // Otherwise, consider training
            else if (unreservedActions.some(a => maxChance(a) < options['success-threshold']) && // Only if we aren't at 100% chance for everything
                staminaPct > options['high-stamina-pct'] && trainingMilestone.eligible && 120000-developmentBudget.spentMs>=30000) { // Only if we have plenty of stamina and have barely trained
                bestActionName = "Training";
                reason = `Bounded milestone training (${trainingMilestone.used.toFixed(1)}/${trainingMilestone.limit}), and ` +
                    `actions are below success threshold: ` + unreservedActions.filter(a => maxChance(a) < options['success-threshold'])
                        .map(a => `${a} (${(100 * maxChance(a)).toFixed(1)}%)`).join(", ");
            } else { // Otherwise, Field Analysis
                bestActionName = "Field Analysis"; // Gives a little rank, and improves population estimate. Best we can do when there's nothing else.
                reason = `Nothing better to do`;
            }
        }
        // Recruitment is reserved for a bounded, useful squad that unlocks a pending Black Op.

    }


    let developmentAction=bladeburnerDevelopmentAction({rank,requiredRank:nextBlackOp?blackOpsRanks[nextBlackOp]:NaN,chance:blackOpsChance,threshold:options['success-threshold'],remainingMs:120000-developmentBudget.spentMs,trainingEnabled:trainingMilestone.eligible,allowBeforeRank:true});
    let growthChoice=null,effective=null,growthHyperdrive=null,growthComparisons=null,rankDetour=null;
    const chanceBlocked=!!nextBlackOp&&rank>=blackOpsRanks[nextBlackOp]&&Array.isArray(blackOpsChance)&&blackOpsChance.every(Number.isFinite)&&blackOpsChance[0]<options['success-threshold'];
    const preparingChance=!!nextBlackOp&&rank<blackOpsRanks[nextBlackOp]&&Array.isArray(blackOpsChance)&&blackOpsChance.every(Number.isFinite)&&blackOpsChance[1]<options['success-threshold'];
    if((chanceBlocked||preparingChance)&&!blackOpStaminaBlocked&&!lowHealthTriggered&&!lowStaminaTriggered&&chaosByCity[currentCity]<=options['chaos-recovery-threshold']){
      if(developmentAction==='Field Analysis'){bestActionName=developmentAction;reason='Narrowing the next Black Op success estimate';}
      else try{
        const q=await getNsDataThroughFile(ns,`(()=>{const b=ns.bladeburner,reaper=1+.02*b.getSkillLevel("Reaper"),evasive=1+.04*b.getSkillLevel("Evasive System");let bonusMs=0;try{bonusMs=b.getBonusTime();}catch{}const trainingTime=b.getActionTime("General","Training");return {missionProgress:(${readBladeburnerMissionProgress.toString()})(b),trainingProgressMs:(${readBladeburnerTrainingProgress.toString()})(b,trainingTime),bonusMs,player:ns.getPlayer(),stamina:b.getStamina(),cyber:b.getSkillLevel("Cyber's Edge"),hyperdrive:b.getSkillLevel("Hyperdrive"),trainingTime,effective:{strength:reaper,defense:reaper,dexterity:reaper*evasive,agility:reaper*evasive}};})()`,`/Temp/bladeburner-growth-context.txt`);
        effective=q.effective;growthHyperdrive=q.hyperdrive;
        const actions=unreservedActions.filter(name=>name!==nextBlackOp&&getCount(name)>=1&&minChance(name)>=options['success-threshold']).flatMap(name=>{
          const base=actionMetrics[name],plan=levelPlans[name],type=contractNames.includes(name)?'Contracts':'Operations';
          return (plan?.variants?.length?plan.variants:[{level:plan?.level??base?.level,metrics:base,chance:getChance(name)}]).map(v=>{
            const m=v.metrics,data=bladeburnerDifficulty[name],level=v.level,chance=v.chance??getChance(name),timing={};
            const net=m?chance[0]*m.gain-(1-chance[0])*m.loss:0,rate=m?bladeburnerRankRate(chance,m,timing):null;
            const progressMs=m?bladeburnerMissionProgress(q.missionProgress,{name,type,city:currentCity,level,time:m.time,team:type==='Operations'?(plan?.team??m.team):0,restart:!!(plan&&(level!==plan.currentLevel||plan.autoLevel||plan.team!==undefined&&plan.team!==plan.currentTeam))}):0;
            return m&&data&&Number.isSafeInteger(level)&&chance[0]>=options['success-threshold']&&net>0&&Number.isFinite(rate)?{name,level,progressMs,supply:bladeburnerRankSupply(name,getCount(name),rank,rankReserves),time:m.time,difficulty:data.base*Math.pow(data.factor,level-1),chance:chance[0],weights:bladeburnerXpWeights[name],rankPerCycle:timing.duty>0?rate*m.time/(1000*timing.duty):null,duty:timing.duty,recovery:timing.regeneration}:null;
          }).filter(Boolean);
        });
        const growthContext={speedWeight:.25,metadata:blackOpMetadata[nextBlackOp],player:q.player??player,effective,inferLevels:true};
        const nativeTraining=bladeburnerGrowthChoice([],growthContext,{...q,trainingAllowed:true});
        const trainingStamina=quotePlayerTrainingStamina(growthContext,{stamina:q.stamina,cyber:q.cyber,time:q.trainingTime,progressMs:q.trainingProgressMs??0,bonusMs:Number.isFinite(q.bonusMs)&&q.bonusMs>=0?q.bonusMs:0});
        const growthHorizon=Math.min(30,Math.max(0,(120000-developmentBudget.spentMs)/1000));
        const valuedGrowth=rankBladeburnerStaminaGrowth(actions.map(a=>bladeburnerGrowthChoice([a],growthContext,{...q,trainingAllowed:false})),nativeTraining,trainingStamina,{trainingAllowed:developmentAction==='Training',seconds:growthHorizon,switchSeconds:Math.max(1,(options['update-interval']??2000)/1000)});
        growthChoice=valuedGrowth.choice;growthComparisons=valuedGrowth.byName;
        const missionGrowth=valuedGrowth.mission;
        if(growthChoice?.kind==='training'&&!bladeburnerTrainingPayoff(trainingMilestone,growthChoice,missionGrowth?.score||0,Date.now()))growthChoice=missionGrowth;
        const rankWork=preparingChance?(valuedGrowth.byName?.[bestActionName]??valueBladeburnerStaminaGrowth(bladeburnerGrowthChoice(actions.filter(a=>a.name===bestActionName),growthContext,q),nativeTraining,trainingStamina,growthHorizon)):null;
        if(preparingChance){rankDetour=bladeburnerRankDetour(growthChoice,rankWork,{rankEtaMs,rankGap:Math.max(0,blackOpsRanks[nextBlackOp]-rank),statEtaMs:statReadiness.statEtaMs,windowSeconds:growthHorizon});if(!earlyBladeburnerGrowth(growthChoice,rankWork,{rankEtaMs,remainingMs:120000-developmentBudget.spentMs})||!rankDetour.allowed)growthChoice=null;}
        if(growthChoice){
          const plan=levelPlans[growthChoice.name],variant=plan?.variants?.find(v=>v.level===growthChoice.level);
          if(variant&&variant.level!==plan.level){
            levelPlans={...levelPlans,[growthChoice.name]:{...plan,...variant}};actionMetrics[growthChoice.name]=variant.metrics;
            (contractNames.includes(growthChoice.name)?contractChances:operationChances)[growthChoice.name]=variant.chance;
          }
          bestActionName=growthChoice.name;surplusSelected=bestActionName===antiChaosOperation;reason='Developing capability for '+nextBlackOp+'; estimated effective competence gain '+growthChoice.score.toPrecision(3)+'/sec';}
      }catch(error){if(developmentAction&&!preparingChance&&(developmentAction!=='Training'||trainingMilestone.nativeUsed<trainingMilestone.probeUntil)){bestActionName=developmentAction;reason='Bounded combat training; growth quotes unavailable';}}
    }
    await ns.write('tasks/bladeburner-development.json',JSON.stringify({at:developmentNow,pid:ns.pid,augReset:resetInfo.lastAugReset,nodeReset:resetInfo.lastNodeReset,trainingTotal:timesTrained,externalTrainingTotal:Math.max(0,Number(developmentSaved?.externalTrainingTotal)||0),trainingMilestone,statReadiness,preparingStats:statReadiness.preparingStats,speedWeight:.25,preparingChance,effective,growthChoice,growthHyperdrive,rankDetour,growthSupply:growthChoice?bladeburnerRankSupply(growthChoice.name,getCount(growthChoice.name),rank,rankReserves):0,chanceBlocked:!!nextBlackOp&&rank>=blackOpsRanks[nextBlackOp]&&Array.isArray(blackOpsChance)&&blackOpsChance.every(Number.isFinite)&&blackOpsChance[0]<options['success-threshold'],budget:developmentBudget,target:nextBlackOp,metadata:blackOpMetadata[nextBlackOp]||null,training:observedAction?.name==='Training',action:developmentAction,reason:developmentAction?'Next Black Op chance is blocking progress':'Training budget exhausted, disabled, or rank/chance prerequisites not met'}),'w');
    let supportReplacement=null;
    let recruitmentDecision={recruit:false,reason:teamPlan.reason||teamPlan.state};
    let previousInvestment;try{previousInvestment=JSON.parse(ns.read('tasks/bladeburner-support-investment.json'));}catch{}
    const investmentActive=previousInvestment?.ownerPid===ns.pid&&previousInvestment.nodeReset===resetInfo.lastNodeReset&&previousInvestment.augReset===resetInfo.lastAugReset&&previousInvestment.expiresAt>Date.now();
    const replacementCandidate=!investmentActive&&readNodeRoutePlan(ns)?.selected==='bladeburner'&&teamPlan.state==='ready'&&teamPlan.supportingSleeves>0&&bestActionName!==nextBlackOp&&rankGap>0&&measuredRankRate>0&&remainingBlackOpsNames.length>1&&['Contracts','Operations'].some(type=>type==='Contracts'?contractNames.includes(bestActionName):operationNames.includes(bestActionName));
    await ns.write('tasks/bladeburner-levels.json',JSON.stringify({at:Date.now(),pid:ns.pid,city:currentCity,plans:levelPlans}),'w');
    if(!options['disable-recruitment']&&(teamPlan?.state==='needs-recruitment'||replacementCandidate)&&!blackOpStaminaBlocked&&!lowHealthTriggered&&!lowStaminaTriggered&&chaosByCity[currentCity]<=options['chaos-recovery-threshold']&&generalActionNames.includes('Recruitment')){
      const estimate=await getNsDataThroughFile(ns,'(() => {let supportingSleeves=null;try{supportingSleeves=Array.from({length:ns.sleeve.getNumSleeves()},(_,i)=>ns.sleeve.getTask(i)).filter(task=>task?.type==="SUPPORT").length;}catch{}return {chance:ns.bladeburner.getActionEstimatedSuccessChance("General","Recruitment"),duration:ns.bladeburner.getActionTime("General","Recruitment"),progress:ns.bladeburner.getCurrentAction()?.name==="Recruitment"?ns.bladeburner.getActionCurrentTime():0,supportingSleeves,bonusMs:ns.bladeburner.getBonusTime()};})()','/Temp/bladeburner-recruitment-estimate.txt');
      if(teamPlan.state==='needs-recruitment'){
      recruitmentDecision=bladeburnerRecruitmentDecision(teamPlan,estimate.chance,estimate.duration,options['recruitment-budget-minutes']*60000-teamBudget.spentMs,estimate.progress,estimate.supportingSleeves,estimate.bonusMs);
      if(!teamTrial)recruitmentDecision=bladeburnerRecruitmentTiming(recruitmentDecision,rankGap,preparingTeam,bladeburnerRankRate(getChance(bestActionName),actionMetrics[bestActionName]));
      if(teamTrial&&recruitmentDecision.recruit)recruitmentDecision={...recruitmentDecision,reason:'Bounded rank-grind team trial'};
      }else try{
        const following=remainingBlackOpsNames[1];
        const targetQuote=await getNsDataThroughFile(ns,`(${quoteNextSupportTarget.toString()})(ns,ns.args[0],ns.args[1],ns.args[2],ns.args[3],ns.args[4],ns.args[5],(chance,stamina)=>(${bladeburnerStaminaChance.toString()})(chance,stamina,ns.args[6]),()=>ns.isRunning(ns.args[7])&&(${bbMutationGuard}))`,'/Temp/bladeburner-support-lookahead.txt',[nextBlackOp,following,teamPlan.required,options['team-cap'],blackOpsRanks[nextBlackOp],options['success-threshold'],blackOpMetadata[following]?.baseDifficulty,ns.pid]);
        if(!targetQuote)throw Error('No verified following Black Op bottleneck');
        const quote=await getNsDataThroughFile(ns,`(${quoteSupportSleeveGrowth.toString()})(ns,JSON.parse(ns.args[0]),JSON.parse(ns.args[1]),(${combatXpValue.toString()}))`,'/Temp/bladeburner-support-xp.txt',[JSON.stringify(blackOpMetadata[following]),JSON.stringify(targetQuote.effective)]);
        const context={metadata:blackOpMetadata[following],player,effective:targetQuote.effective,inferLevels:true},data=bladeburnerDifficulty[bestActionName],level=levelPlans[bestActionName]?.level??actionMetrics[bestActionName]?.level;
        if(!data||!Number.isSafeInteger(level)||level<1||!Number.isFinite(targetQuote.hyperdrive)||targetQuote.hyperdrive<0)throw Error('Current mission XP cost unavailable');
        const difficulty=data.base*Math.pow(data.factor,level-1),factor=(Math.pow(difficulty,.28)+difficulty/650)*(1+.1*targetQuote.hyperdrive);
        const ownRates=Object.fromEntries(Object.entries(bladeburnerXpWeights[bestActionName]||{}).map(([key,weight])=>[key,weight*factor*(key==='intelligence'?.003:1)]));
        const ownScore=combatXpValue(ownRates,context);
        if(!(ownScore>0))throw Error('Current mission XP cost unavailable');
        const competence=Object.entries(context.metadata.weights).reduce((v,[key,weight])=>v+weight*Math.pow(player.skills[key]*(context.effective[key]??1),context.metadata.decays[key]),0);
        let horizonSeconds=Math.min(900,Math.max(0,options['growth-horizon-seconds']));
        const route=readNodeRoutePlan(ns),eta=route?.routes?.bladeburner?.etaMs;if(Number.isFinite(eta)&&eta>=0)horizonSeconds=Math.min(horizonSeconds,eta/1000*.8);
        let install;try{install=JSON.parse(ns.read('tasks/augmentation-wait-plan.json'));}catch{}
        if(install?.active&&install.nodeReset===resetInfo.lastNodeReset&&install.augReset===resetInfo.lastAugReset&&install.expiresAt>Date.now()&&Number.isFinite(install.plan?.etaMs)&&install.plan.etaMs>=0&&Number.isFinite(install.at)&&install.at<=Date.now()&&Date.now()-install.at<120000&&ns.isRunning(install.ownerPid))horizonSeconds=Math.min(horizonSeconds,Math.max(0,install.plan.etaMs-(Date.now()-install.at))/1000*.8);
        recruitmentDecision=planSupportReplacement({plan:teamPlan,quote,ownScore,competence,chance:targetQuote.chance[0],threshold:options['success-threshold'],rankGap:Math.max(0,blackOpsRanks[following]-rank),rankEtaMs:Math.max(0,blackOpsRanks[following]-rank)/measuredRankRate*1000,requiredRank:blackOpsRanks[nextBlackOp],horizonSeconds,budgetMs:options['recruitment-budget-minutes']*60000-teamBudget.spentMs,estimate,decision:bladeburnerRecruitmentDecision});
        if(recruitmentDecision.recruit){
            supportReplacement={...recruitmentDecision,at:Date.now(),target:nextBlackOp,evaluationTarget:following,ownerPid:ns.pid,nodeReset:resetInfo.lastNodeReset,augReset:resetInfo.lastAugReset};
            supportReplacement.investmentGoal={at:supportReplacement.at,expiresAt:supportReplacement.at+horizonSeconds*1000,ownerPid:ns.pid,nodeReset:resetInfo.lastNodeReset,augReset:resetInfo.lastAugReset,currentTarget:nextBlackOp,target:following,workers:[recruitmentDecision.sleeve],chance:targetQuote.chance,threshold:options['success-threshold']};
        }
      }catch{recruitmentDecision={recruit:false,reason:'Support opportunity-cost quote unavailable'};}

      if(recruitmentDecision.recruit){bestActionName='Recruitment';reason=recruitmentDecision.reason+' for '+nextBlackOp;}
    } else if(teamPlan?.state==='needs-recruitment')recruitmentDecision.reason=options['disable-recruitment']?'Recruitment disabled by option':'Waiting for health, stamina, or city chaos recovery';
    await ns.write(teamStatusFile,JSON.stringify({at:Date.now(),pid:ns.pid,...teamBudget,...teamPlan,target:nextBlackOp,budgetMinutes:options['recruitment-budget-minutes'],recruiting:observedAction?.name==='Recruitment',reason:recruitmentDecision.reason,supportReplacement,expectedRecruitmentMs:recruitmentDecision.expectedMs}),'w');
    // Risk applies only to the pending one-shot Black Op. Ordinary work retains its configured threshold.
    let blackOpRisk={adaptive:false,threshold:options['success-threshold'],reason:options['disable-black-op-risk']?'Adaptive Black Op risk disabled':nextBlackOp&&rank>=blackOpsRanks[nextBlackOp]&&blackOpsChance[0]<options['black-op-min-success']?'Below adaptive Black Op probability floor':'Standard Black Op threshold'};
    if(nextBlackOp&&rank>=blackOpsRanks[nextBlackOp]&&blackOpsChance[0]>=options['black-op-min-success']&&blackOpsChance[0]<options['success-threshold']&&!options['disable-black-op-risk'])try{
        const q=await getNsDataThroughFile(ns,blackOpRiskQuoteSource,'/Temp/bladeburner-black-op-risk.txt',[nextBlackOp,ns.pid]);
        q.p=bladeburnerStaminaChance(q.rawChance,q.stamina,blackOpMetadata[nextBlackOp]?.baseDifficulty)?.[0]??NaN;
        q.supporting=teamSleeves.supporting;
        // Keep the 31.1 GB risk quote below 32 GB: collect the 1 GB money API separately.
        q.moneySources=await getNsDataThroughFile(ns,'(()=>{try{return ns.getMoneySources().sinceInstall;}catch{return null;}})()','/Temp/bladeburner-cash-sources.txt');
        blackOpCashHistory=observeBlackOpCash(blackOpCashHistory,q);
        blackOpRiskHistory=observeBlackOpImprovement(blackOpRiskHistory,q,options['success-threshold']);
        const waits=[];
        if(blackOpRiskHistory.waitMs!==null)waits.push({ms:blackOpRiskHistory.waitMs,workMs:blackOpRiskHistory.workMs,units:'wall',chance:options['success-threshold'],source:'observed-growth'});
        if(!options['disable-recruitment']&&teamPlan.state==='needs-recruitment'&&Number.isSafeInteger(teamPlan.required)&&teamPlan.required>q.totalTeam&&Number.isFinite(q.recruit?.time)&&q.recruit.time>0)
            waits.push({ms:(teamPlan.required-q.totalTeam)*q.recruit.time,units:'work',chance:options['success-threshold'],source:'optimistic-recruitment'});
        const failureRank=Math.max(0,q.rank-q.loss*1.1);
        const rankRecovery=unreservedActions.filter(name=>name!==nextBlackOp&&minChance(name)>=options['success-threshold']).map(name=>{
            const m=actionMetrics[name],p=minChance(name);
            return {rate:m?bladeburnerRankRate(getChance(name),m):null,supply:bladeburnerRankSupply(name,getCount(name),failureRank,rankReserves),net:m?p*m.gain-(1-p)*m.loss:0};
        });
        blackOpRisk=decideBlackOpRisk(q,{enabled:!lowHealthTriggered&&!lowStaminaTriggered&&observedAction?.name!=='Recruitment'&&chaosByCity[currentCity]<=options['chaos-recovery-threshold'],threshold:options['success-threshold'],floor:options['black-op-min-success'],target:nextBlackOp,ownerPid:ns.pid,reset:resetInfo,requiredRank:blackOpsRanks[nextBlackOp],difficulty:blackOpMetadata[nextBlackOp]?.baseDifficulty,hpLoss:blackOpFailureHp[nextBlackOp],observedRankRate:measuredRankRate,rankRecovery,waits,cashIncome:blackOpCashHistory,portfolio:(()=>{try{return JSON.parse(ns.read('tasks/stock-status.json'));}catch{return null;}})()});
        if(blackOpRisk.adaptive){bestActionName=nextBlackOp;surplusSelected=false;reason='Adaptive Black Op: '+(100*q.p).toFixed(1)+'% success; estimated advantage '+formatDuration(blackOpRisk.savingMs);}
    }catch(error){blackOpRisk={adaptive:false,threshold:options['success-threshold'],reason:'Risk quote unavailable: '+String(error).slice(0,160)};}
    await ns.write('tasks/bladeburner-risk.json',JSON.stringify({at:Date.now(),pid:ns.pid,target:nextBlackOp,chance:blackOpsChance,floor:options['black-op-min-success'],nodeReset:resetInfo.lastNodeReset,augReset:resetInfo.lastAugReset,...blackOpRisk}),'w');
    // Detect our current action (API returns an object like { "type":"Operations", "name":"Investigation" })
    const currentAction = await getBBInfo(ns, `getCurrentAction()`);
    const farmSurplus=surplusSelected&&bestActionName===antiChaosOperation;
    // Special case: If the user has manually kicked off the last BlackOps, don't interrupt it, let it be our last task
    if(isBlackOp(currentAction)){lastAssignedTask=currentAction.name;return;}
    // Warn only when an assigned action switches before its ETA elapses; a normal completion goes idle on schedule. Ignore if our last assigned task has run out of actions.
    if (bladeburnerActionInterrupted(lastAssignedTask,currentAction?.name,getCount(lastAssignedTask),currentTaskEndTime,Date.now()) && !(lastAssignedTask===antiChaosOperation&&!currentAction?.name&&Math.floor(getCount(antiChaosOperation))<=stockReserve)) {
        const key=lastAssignedTask+'->'+(currentAction?.name||'idle'),now=Date.now();
        if(!interruptionWarnings.has(key)||now-interruptionWarnings.get(key)>=60000){
            log(ns, `WARNING: Bladeburner action "${lastAssignedTask}" changed unexpectedly to "${currentAction?.name||'idle'}". Reselecting an action; another player activity or native automation may have interrupted it.`,false,'warning');
            interruptionWarnings.set(key,now);if(interruptionWarnings.size>32)interruptionWarnings.delete(interruptionWarnings.keys().next().value);
        }
    }
    let trainingBoundary=!currentAction?.name;
    const tryExternalTraining=async(parallelMission=false)=>{
        if((parallelMission?!(haveSimulacrum&&['Contracts','Operations'].includes(currentAction?.type)&&bestActionName===currentAction.name&&(chanceBlocked||statReadiness.preparingStats)&&!farmSurplus&&!ownsSurplus):bestActionName!=='Training')||options['disable-external-training']||!(4 in ownedSourceFiles)||!nextBlackOp||lowHealthTriggered||lowStaminaTriggered||!parallelMission&&!trainingBoundary||trainingMilestone.used>=trainingMilestone.limit||120000-developmentBudget.spentMs<1000)return false;
        const result=await dispatchPlayerCombatTraining(ns,{parent:ns.pid,at:Date.now(),target:nextBlackOp,nodeReset:resetInfo.lastNodeReset,augReset:resetInfo.lastAugReset,boundary:true,parallelMission,mission:parallelMission?{name:currentAction.name,type:currentAction.type}:null,remainingMs:120000-developmentBudget.spentMs,rankGap,rankRate:measuredRankRate});
        if(!result?.started&&!result?.bbStopped)return false;
        if(!parallelMission){lastAssignedTask=null;currentTaskEndTime=0;actionProgress=null;}
        ns.print('INFO: External combat conditioning: '+result.choice.kind+' '+result.choice.name+'; '+result.reason+'.');return true;
    };
    if (currentAction?.name) {
        try {
            const progress=await getNsDataThroughFile(ns,'(() => {const b=ns.bladeburner,a=b.getCurrentAction();if(!a)return null;let successes=null;if(["Contract","Contracts","Operation","Operations"].includes(a.type))try{successes=b.getActionSuccesses(a.type,a.name);}catch{}let metrics=null;try{if(["Contract","Contracts","Operation","Operations"].includes(a.type)){const type=/^Contract/.test(a.type)?"Contracts":"Operations";metrics={level:b.getActionCurrentLevel(type,a.name),time:b.getActionTime(type,a.name),gain:b.getActionRankGain(type,a.name),loss:b.getActionRankLoss(type,a.name),chance:b.getActionEstimatedSuccessChance(type,a.name),team:type==="Operations"?b.getTeamSize(type,a.name):0};}}catch{}return {...a,successes,progress:b.getActionCurrentTime(),metrics};})()','/Temp/bladeburner-action-progress.txt');
            if(bladeburnerActionCompleted(actionProgress,progress)){currentTaskEndTime=0;trainingBoundary=true;}
            actionProgress=progress;
        }catch{actionProgress=null;}


        if(trainingBoundary&&await tryExternalTraining())return;
        if (!lastAssignedTask) { // Leave a log acknowledging if we just started up and there was an activity already underway.
            log(ns, `INFO: At startup, Bladeburner was already doing "${currentAction?.name}", ` +
                (bestActionName != currentAction.name ? `but we would prefer to do "${bestActionName}", so we will be switching.` :
                    `which is what we were planning to do, so we will leave the current task alone.`));
            lastAssignedTask = currentAction.name;
            mainLoop.lastActionSwitchAt=Date.now();
        }
        // Preserve an assigned action until its first completion; recovery may interrupt ordinary combat.
        const interrupted=lastAssignedTask!==currentAction.name;
        const count=getCount(currentAction.name);
        if(!interrupted&&operationNames.includes(currentAction.name)&&Number.isFinite(lastAssignedCount)&&count<lastAssignedCount)currentTaskEndTime=0;
        lastAssignedCount=count;
        const urgent=lowHealthTriggered||lowStaminaTriggered||currentAction.name==='Recruitment'&&(teamBudget.spentMs>=options['recruitment-budget-minutes']*60000||bestActionName!=='Recruitment');
        const levelChange=levelPlans[bestActionName]&&(levelPlans[bestActionName].level!==levelPlans[bestActionName].currentLevel||levelPlans[bestActionName].autoLevel||levelPlans[bestActionName].team!==undefined&&levelPlans[bestActionName].team!==levelPlans[bestActionName].currentTeam);
        let keepIncumbent=false;
        if(!urgent&&!interrupted&&chaosByCity[currentCity]<=options['chaos-recovery-threshold']&&bestActionName!==currentAction.name&&bestActionName!==nextBlackOp&&[...contractNames,...operationNames].includes(bestActionName)&&[...contractNames,...operationNames].includes(currentAction.name)){
            const old=actionProgress?.metrics,data=bladeburnerDifficulty[currentAction.name];
            const difficulty=old&&data&&Number.isSafeInteger(old.level)?data.base*Math.pow(data.factor,old.level-1):NaN;
            const chance=old?bladeburnerStaminaChance(old.chance,stamina,difficulty):null;
            if(chance?.[0]>=options['success-threshold']){
                const metrics={...actionMetrics[currentAction.name],...old,staminaCost:.285*(Math.pow(difficulty,.28)+difficulty/650)};
                const incumbentGrowth=growthComparisons?.[currentAction.name];
                const beforeScore=growthChoice?(incumbentGrowth?.level===old.level?incumbentGrowth.score:null):bladeburnerRankRate(chance,metrics);
                const afterScore=growthChoice?growthChoice.score:bladeburnerRankRate(getChance(bestActionName),actionMetrics[bestActionName]);
                keepIncumbent=!bladeburnerSwitchWorthwhile({beforeScore,afterScore,timeMs:old.time,progressMs:actionProgress.progress,switchSeconds:options['update-interval']/1000,heldMs:Date.now()-(mainLoop.lastActionSwitchAt??Date.now())});
            }
        }
        if(bestActionName===currentAction.name&&!levelChange||!urgent&&!interrupted&&Date.now()<currentTaskEndTime||keepIncumbent){
            if(bestActionName===currentAction.name&&!levelChange&&await tryExternalTraining(true))return;
            // A deferred switch must not make the guard cancel a partial mission.
            const keepFarm=currentAction.name===antiChaosOperation&&(farmSurplus||ownsSurplus)&&!(bestActionName===antiChaosOperation&&!farmSurplus);
            await publishBladeburnerStockIntent(ns,keepFarm?'farm':currentAction.name===antiChaosOperation?'cleanup':'idle',stockReserve);
            ownsSurplus=keepFarm;
            return;
        }
    } // Otherwise prior action was stopped or ended and no count remain, so we should start a new one regardless of expected currentTaskEndTime

    // Change actions if we're not currently doing the desired action
    await publishBladeburnerStockIntent(ns,farmSurplus?'farm':bestActionName===antiChaosOperation?'cleanup':'idle',stockReserve);
    if(!farmSurplus)ownsSurplus=false;
    if(!currentAction?.name&&await tryExternalTraining())return;
    const bestActionType = nextBlackOp == bestActionName ? "Black Operations" : contractNames.includes(bestActionName) ? "Contracts" :
        operationNames.includes(bestActionName) ? "Operations" : "General";
    const farmTicket=adaptiveFarm?.name===bestActionName&&adaptiveFarm.level===levelPlans[bestActionName]?.level&&reason.startsWith('Risk-adjusted rank farming:')?{...adaptiveFarm,at:Date.now(),ownerPid:ns.pid,nodeReset:resetInfo.lastNodeReset,augReset:resetInfo.lastAugReset,cashRate:adaptiveFarm.cashRate}:null;
    const actionThreshold=bestActionName===nextBlackOp?(blackOpRisk.adaptive?blackOpRisk.threshold:options['success-threshold']):farmTicket?farmTicket.threshold:options['operation-success-threshold'];
    const startResult = await getNsDataThroughFile(ns, `(()=>{if(ns.args[13]&&ns.args[13]!=="null"){const b=ns.bladeburner,p=ns.getPlayer(),r=ns.getResetInfo(),ticket=JSON.parse(ns.args[13]),data=JSON.parse(ns.args[8])[ns.args[1]],level=JSON.parse(ns.args[6])?.level??b.getActionCurrentLevel(ns.args[0],ns.args[1]);if(!(${bladeburnerFarmStartAllowed.toString()})(ticket,{name:ns.args[1],type:ns.args[0],at:Date.now(),ownerPid:ns.args[5],nodeReset:r.lastNodeReset,augReset:r.lastAugReset,level,difficulty:data?.base*Math.pow(data?.factor,level-1),hp:p.hp,money:p.money,reserve:Math.max(0,Number(ns.read("reserve.txt"))||0),chance:b.getActionEstimatedSuccessChance(ns.args[0],ns.args[1])},(${blackOpHospitalCost.toString()}),(${farmingDamage.toString()})))return {success:false,reason:"farming-risk-changed"};}if(ns.args[0]==="General"&&ns.args[1]==="Recruitment"&&ns.args[12]&&ns.args[12]!=="null"&&!(${supportReplacementStartAllowed.toString()})(ns,JSON.parse(ns.args[12])))return {success:false,reason:"support-replacement-changed"};if(ns.args[0]==="Black Operations"&&ns.args[11]!=="null"){const ticket=JSON.parse(ns.args[11]),b=ns.bladeburner,p=ns.getPlayer(),r=ns.getResetInfo();let supporting=null;try{supporting=Array.from({length:ns.sleeve.getNumSleeves()},(_,i)=>ns.sleeve.getTask(i)).filter(t=>t?.type==="SUPPORT").length;}catch{}const live={target:ns.args[1],ownerPid:ns.args[5],nodeReset:r.lastNodeReset,augReset:r.lastAugReset,city:b.getCity(),rank:b.getRank(),time:b.getActionTime("Black Operations",ns.args[1]),loss:b.getActionRankLoss("Black Operations",ns.args[1]),hrcTime:b.getActionTime("General","Hyperbolic Regeneration Chamber"),recruit:{time:b.getActionTime("General","Recruitment"),chance:b.getActionEstimatedSuccessChance("General","Recruitment")[0]},team:b.getTeamSize("Black Operations",ns.args[1]),totalTeam:b.getTeamSize(),supporting,hp:p.hp,money:p.money,stamina:b.getStamina(),bonusMs:b.getBonusTime()};live.p=(${bladeburnerStaminaChance.toString()})(b.getActionEstimatedSuccessChance("Black Operations",ns.args[1]),live.stamina,JSON.parse(ns.args[8])[ns.args[1]]?.base)?.[0];if(!(${blackOpRiskStartAllowed.toString()})(ticket,live,Date.now(),(${blackOpBonusComparison.toString()}),(${blackOpHospitalCost.toString()})))return {success:false,reason:"black-op-risk-changed"};}if(ns.args[9]>=0){if(!ns.isRunning(ns.args[10]))return {success:false,reason:"stock-guard-unavailable"};if(Math.floor(ns.bladeburner.getActionCountRemaining("Operations","Stealth Retirement Operation"))<=ns.args[9])return {success:false,reason:"stock-reserved"};}let reason=null;const success=(${startBladeburnerPlannedAction.toString()})(ns.bladeburner,ns.args[0],ns.args[1],JSON.parse(ns.args[6]),ns.args[3],ns.args[2],ns.args[4],()=>ns.isRunning(ns.args[5])&&(ns.args[9]<0||ns.isRunning(ns.args[10])&&Math.floor(ns.bladeburner.getActionCountRemaining("Operations","Stealth Retirement Operation"))>ns.args[9])&&(${bbMutationGuard})&&(()=>{const plan=JSON.parse(ns.args[6]);if(ns.args[0]!=="Operations"||!plan?.team)return true;try{const support=Array.from({length:ns.sleeve.getNumSleeves()},(_,i)=>ns.sleeve.getTask(i)).filter(t=>t?.type==="SUPPORT").length;return plan.team<=Math.max(0,ns.bladeburner.getTeamSize()-support-ns.args[4]);}catch{return false;}})()&&(${bladeburnerWorkAllowed.toString()})({getCurrentWork:()=>ns.singularity.getCurrentWork(),getOwnedAugmentations:q=>ns.singularity.getOwnedAugmentations(q)},ns.args[7]),(${bladeburnerStaminaChance.toString()}),JSON.parse(ns.args[8]),value=>{reason=value;});return {success,reason};})()`,'/Temp/bladeburner-start-action.txt',[bestActionType,bestActionName,blackOpsRanks[bestActionName]||0,actionThreshold,bestActionName==='Recruitment'&&supportReplacement?supportReplacement.totalTarget:Number.isInteger(teamPlan.required)?(teamPlan.trial&&bestActionType==='Operations'?0:teamPlan.required):bestActionType==='Operations'?options['team-cap']:0,ns.pid,JSON.stringify(levelPlans[bestActionName]||null),options['ignore-busy-status'],JSON.stringify({...bladeburnerDifficulty,...Object.fromEntries(Object.entries(blackOpMetadata).map(([name,data])=>[name,{base:data.baseDifficulty,factor:1}]))}),farmSurplus?stockReserve:-1,farmSurplus?surplusGuardPid:0,JSON.stringify(blackOpRisk.adaptive?blackOpRisk:null),JSON.stringify(supportReplacement),JSON.stringify(farmTicket)]);
    const success=startResult===true||startResult?.success===true;
    if(!success){
        const reason=startResult?.reason||'rejected-by-game';
        const key=bestActionType+':'+bestActionName+':'+reason,now=Date.now();
        if(lastStartDeferral?.key!==key||now-lastStartDeferral.at>=30000){
            log(ns,(reason==='rejected-by-game'?'WARNING: ':'INFO: ')+`Bladeburner ${bestActionType} "${bestActionName}" deferred: ${reason}.`,false);
            lastStartDeferral={key,at:now};
        }
        await ns.write(teamStatusFile,JSON.stringify({at:now,pid:ns.pid,...teamBudget,...teamPlan,target:nextBlackOp,
            budgetMinutes:options['recruitment-budget-minutes'],recruiting:currentAction?.name==='Recruitment',
            lastStart:{at:now,action:bestActionName,type:bestActionType,success:false,reason}}),'w');
        // A denied switch restores native level/team settings. Keep tracking the action already in progress.
        return;
    }
    if(bestActionName==='Recruitment'&&supportReplacement?.investmentGoal)await ns.write('tasks/bladeburner-support-investment.json',JSON.stringify(supportReplacement.investmentGoal),'w');
    const expectedDuration=await getBBInfo(ns,'getActionTime(ns.args[0], ns.args[1])',bestActionType,bestActionName);
    log(ns,`INFO: Switched to Bladeburner ${bestActionType} "${bestActionName}" (${reason}${levelPlans[bestActionName]?', level '+levelPlans[bestActionName].level:''}). ETA: ${formatDuration(expectedDuration)}`,
        false,options['toast-operations']?'info':undefined);
    lastStartDeferral=null;
    lastAssignedTask=bestActionName;
    lastAssignedCount=getCount(bestActionName);
    actionProgress=null;
    ownsRecruitment=bestActionName==='Recruitment';
    ownsSurplus=farmSurplus;
    await ns.write(teamStatusFile,JSON.stringify({at:Date.now(),pid:ns.pid,...teamBudget,...teamPlan,target:nextBlackOp,
        budgetMinutes:options['recruitment-budget-minutes'],recruiting:ownsRecruitment,reason:bestActionName===nextBlackOp&&blackOpRisk.adaptive?blackOpRisk.reason:recruitmentDecision.reason,
        expectedRecruitmentMs:recruitmentDecision.expectedMs,lastStart:{at:Date.now(),action:bestActionName,type:bestActionType,success:true,reason:'started'}}),'w');
    currentTaskEndTime=Date.now()+expectedDuration+10;
    mainLoop.lastActionSwitchAt=Date.now();

}

async function publishBladeburnerStockIntent(ns,mode,reserve){
    const now=Date.now();
    await ns.write(stockIntentFile,JSON.stringify({ownerPid:ns.pid,nodeReset:resetInfo.lastNodeReset,augReset:resetInfo.lastAugReset,at:now,expiresAt:now+30000,reserve,mode}),'w');
}

/** Start one small reserve worker only when surplus exists. Never farm without its acknowledgement. */
async function ensureSurplusStockGuard(ns,count,reserve){
    const readyFile='/Temp/bladeburner-stock-ready-'+ns.pid+'.txt';
    const acknowledged=()=>{try{const r=JSON.parse(ns.read(readyFile));return ns.isRunning(surplusGuardPid)&&r.pid===surplusGuardPid&&r.ownerPid===ns.pid&&r.nodeReset===resetInfo.lastNodeReset&&r.augReset===resetInfo.lastAugReset;}catch{return false;}};
    if(surplusGuardPid&&acknowledged())return true;
    if(surplusGuardPid&&ns.isRunning(surplusGuardPid)){
        try{if(ownsSurplus&&ns.bladeburner.getCurrentAction()?.name===antiChaosOperation)ns.bladeburner.stopBladeburnerAction();}catch{}
        ns.kill(surplusGuardPid);surplusGuardPid=0;ownsSurplus=false;
    }
    if(!bladeburnerSurplusAvailable(count,reserve,true)||Date.now()-surplusGuardAttemptAt<15000)return false;
    surplusGuardAttemptAt=Date.now();
    try{
        const now=Date.now();
        await ns.write(stockIntentFile,JSON.stringify({ownerPid:ns.pid,nodeReset:resetInfo.lastNodeReset,augReset:resetInfo.lastAugReset,at:now,expiresAt:now+30000,reserve,mode:'idle'}),'w');
        ns.rm(readyFile,'home');
        surplusGuardPid=await runCommand(ns,`await (${bladeburnerStockGuard.toString()})(ns,ns.args[0],ns.args[1],ns.args[2],ns.args[3],ns.args[4]);`,'/Temp/bladeburner-stock-guard.js',[ns.pid,resetInfo.lastNodeReset,resetInfo.lastAugReset,stockIntentFile,readyFile],false,1,0,true);
        const deadline=Date.now()+2000;
        while(Date.now()<deadline&&ns.isRunning(surplusGuardPid)){
            if(acknowledged())return true;
            await ns.sleep(25);
        }
        if(surplusGuardPid&&ns.isRunning(surplusGuardPid))ns.kill(surplusGuardPid);
        surplusGuardPid=0;
    }catch(error){ns.print('Surplus rank work deferred: '+String(error));}
    return false;
}

/** @param {NS} ns
 * Helper to switch cities. */
async function switchToCity(ns, city, reason) {
    const success = await getNsDataThroughFile(ns, `(${bbMutationGuard}) ? ns.bladeburner.switchCity(ns.args[0]) : false`,null,[city]);
    log(ns, (success ? 'INFO: Switched' : 'ERROR: Failed to switch') + ` to Bladeburner city "${city}" (${reason})`,
        !success, success ? (options['toast-relocations'] ? 'info' : undefined) : 'error');
    return success;
}

/** @param {NS} ns
 * Decides how to spend skill points. */
async function spendSkillPoints(ns, actions = null) {
    try{const goal=JSON.parse(ns.read('tasks/achievement-goals.json'));if(goal.nodeReset===resetInfo.lastNodeReset&&goal.expiresAt>Date.now()&&ns.isRunning(goal.ownerPid)&&goal.bankBladeburnerPoints)return;}catch{}
    let purchased;
    try { purchased=await getNsDataThroughFile(ns,
        `((api,names,weights,choose,allowed,context)=>{const purchased=(${spendBladeburnerSkills.toString()})(api,names,weights,choose,allowed,context,(${bladeburnerSkillContext.toString()}));const goal=(${bladeburnerSkillGoal.toString()})(api,names,weights,choose,context,(${bladeburnerSkillContext.toString()})),reset=ns.getResetInfo();ns.write("tasks/hash-skill-goal.json",JSON.stringify({...goal,schemaVersion:1,at:Date.now(),ownerPid:ns.args[0],nodeReset:reset.lastNodeReset,augReset:reset.lastAugReset}),"w");return purchased;})(ns.bladeburner,JSON.parse(ns.args[1]),JSON.parse(ns.args[2]),(names,levels,costs,points,weights,context)=>(${nextBladeburnerProgressSkill.toString()})(names,levels,costs,points,weights,context,(${nextSkill.toString()}),(${bladeburnerRankRate.toString()})),()=>ns.isRunning(ns.args[0])&&(${bbMutationGuard})&&(()=>{try{const goal=JSON.parse(ns.read("tasks/achievement-goals.json"));return !(goal.nodeReset===ns.args[3]&&goal.expiresAt>Date.now()&&ns.isRunning(goal.ownerPid)&&goal.bankBladeburnerPoints);}catch{return true;}})(),()=>{const target=JSON.parse(ns.args[4]).find(name=>ns.bladeburner.getActionCountRemaining("Black Operations",name)>0),stamina=ns.bladeburner.getStamina();let throughput=null,throughputs=[];try{const b=ns.bladeburner,requested=JSON.parse(ns.args[9]),active=Array.isArray(requested)?null:b.getCurrentAction(),candidates=Array.isArray(requested)?requested:active?[[active.name,active.type]]:[],metadata=JSON.parse(ns.args[8]);for(const [name,type]of candidates){const data=metadata[name];if(!data||!["Contracts","Operations"].includes(type))continue;if(Array.isArray(requested)&&!(b.getActionCountRemaining(type,name)>=1))continue;const level=b.getActionCurrentLevel(type,name);throughputs.push({type,isStealth:data.isStealth===true,isKill:data.isKill===true,difficulty:data.base*Math.pow(data.factor,level-1),gain:b.getActionRankGain(type,name),loss:b.getActionRankLoss(type,name),chance:b.getActionEstimatedSuccessChance(type,name)[0]});}try{const quoted=(${quoteBladeburnerSkillThroughputs.toString()})(b,candidates,metadata,{stats:ns.getPlayer().skills,mults:ns.getPlayer().mults,threshold:ns.args[6],allowed:()=>ns.isRunning(ns.args[0])&&(${bbMutationGuard}),planner:ns.args[12]?null:(${planBladeburnerLevels.toString()}),rate:(${bladeburnerRankRate.toString()}),forecast:(${bladeburnerStaminaChance.toString()}),maintenance:(${readBladeburnerMaintenance.toString()})(b,ns.getPlayer().skills.charisma,ns.args[11],{sleeves:ns.sleeve,success:ns.args[6],difficulty:metadata,forecast:(${bladeburnerStaminaChance.toString()})})});if(quoted.length)throughputs=quoted;}catch{}throughput=throughputs[0]||null;}catch{}let growth=null;try{const d=JSON.parse(ns.read("tasks/bladeburner-development.json")),r=ns.getResetInfo(),now=Date.now(),active=ns.bladeburner.getCurrentAction();if(d.pid===ns.args[0]&&d.target===target&&d.nodeReset===r.lastNodeReset&&d.augReset===r.lastAugReset&&d.chanceBlocked&&Number.isFinite(d.at)&&d.at<=now&&now-d.at<30000&&d.growthChoice?.name&&d.growthChoice.name!=="Training"&&d.growthChoice.name===active?.name&&(!Number.isSafeInteger(d.growthChoice.level)||d.growthChoice.level===ns.bladeburner.getActionCurrentLevel(active.type,d.growthChoice.name))){const sf=typeof r.ownedSF?.get==="function"?r.ownedSF.get(10):r.ownedSF?.[10];let pool={},known=!sf&&r.currentNode!==10;try{const o=JSON.parse(ns.read("tasks/sleeve-xp-observation.json"));if(o.nodeReset===r.lastNodeReset&&o.augReset===r.lastAugReset&&Number.isFinite(o.observedAt)&&o.observedAt<=now&&now-o.observedAt<90000&&o.samples?.length>=2&&o.pool&&ns.ps("home").some(p=>p.pid===o.pid&&p.filename.replace(/^[/]/,"")==="sleeve.js")){pool=o.pool;known=true;}}catch{}growth={known,target,rates:d.growthChoice.rates,pool,supplySeconds:Number.isFinite(d.growthSupply)&&Number.isFinite(d.growthChoice.time)&&Number.isFinite(d.growthChoice.duty)&&d.growthChoice.duty>0?Math.max(0,d.growthSupply-1)*d.growthChoice.time/(1000*d.growthChoice.duty):0,hyperdrive:d.growthHyperdrive,effective:d.effective};}}catch{}return {growth,growthHorizonSeconds:ns.args[10],exp:ns.getPlayer().exp,throughput,throughputs,mults:ns.getPlayer().mults,target,metadata:JSON.parse(ns.args[7])[target],skills:ns.getPlayer().skills,rank:ns.bladeburner.getRank(),requiredRank:JSON.parse(ns.args[5])[target],chance:target?ns.bladeburner.getActionEstimatedSuccessChance("Black Operations",target):null,threshold:ns.args[6],stamina,maxStaminaMultiplier:ns.getPlayer().mults.bladeburner_max_stamina,staminaPct:stamina[0]/Math.max(1,stamina[1])};})`,
        '/Temp/bladeburner-skill-purchases.txt',[ns.pid,JSON.stringify(skillNames),JSON.stringify(costAdjustments),resetInfo.lastNodeReset,JSON.stringify(remainingBlackOpsNames),JSON.stringify(blackOpsRanks),options['success-threshold'],JSON.stringify(blackOpMetadata),JSON.stringify(bladeburnerDifficulty),JSON.stringify(actions),options['growth-horizon-seconds']??300,options['chaos-recovery-threshold']??50,!!options['disable-level-optimization']]);
    } catch(error) {
        // The worker may have committed upgrades before its response failed.
        cityPlanCache=null;levelPlanCache=null;
        throw error;
    }
    if(!Array.isArray(purchased)){
        cityPlanCache=null;levelPlanCache=null;
        throw Error('Invalid Bladeburner skill purchase response');
    }
    if(purchased.length) {
        // Recompute city scores, Training baselines and level/squad quotes after upgrades.
        cityPlanCache=null;levelPlanCache=null;
        const summary=Object.entries(purchased.reduce((counts,name)=>(counts[name]=(counts[name]||0)+1,counts),{})).map(([name,count])=>`${name} +${count}`).join(', ');
        log(ns,'SUCCESS: Upgraded Bladeburner skills: '+summary,false,options['toast-upgrades']?'success':undefined);
    }
}

/** @param {NS} ns
 * Helper to try and join the Bladeburner faction ASAP. */
async function tryJoinFaction(ns, rank) {
    if (inFaction) return;
    if (rank >= 25 && await getBBInfo(ns, 'joinBladeburnerFaction()')) {
        log(ns, 'SUCCESS: Joined the Bladeburner Faction!', false, 'success');
        inFaction = true;
    } else if (rank >= 25)
        log(ns, `WARNING: Failed to join the Bladeburner faction despite rank of ${rank.toFixed(1)}`, false, 'warning');
}

let lastCanWorkCheckIdle = true;

/** @param {NS} ns
 * Helper to see if we are able to do bladeburner work */
async function canDoBladeburnerWork(ns) {
    if (activityBusy(ns)) {lastAssignedTask=null;currentTaskEndTime=0;lastAssignedCount=null;return false;}
    let state={known:false,installed:null,busy:null,queued:null};
    if(4 in ownedSourceFiles)try {
        state=await getNsDataThroughFile(ns,'(() => {const installed=ns.singularity.getOwnedAugmentations(false).includes("The Blade\'s Simulacrum");return {known:true,installed,busy:!!ns.singularity.getCurrentWork()?.type,queued:!installed&&ns.singularity.getOwnedAugmentations(true).includes("The Blade\'s Simulacrum")};})()','/Temp/bladeburner-work-state.txt');
    }catch{}
    haveSimulacrum=state.installed;
    if(state.known&&!state.installed&&readNodeRoutePlan(ns)?.selected==='hacking') {
        // The main loop preserves active BlackOps before reaching this decision.
        await getNsDataThroughFile(ns,`ns.isRunning(ns.args[0])&&(${bbMutationGuard}) ? ns.bladeburner.stopBladeburnerAction():false`,
            '/Temp/bladeburner-route-yield.txt',[ns.pid]);
        await ns.write('tasks/bladeburner-work.json',JSON.stringify({at:Date.now(),pid:ns.pid,...state,allowed:false,reason:'World Daemon route priority'}),'w');
        lastAssignedTask=null;currentTaskEndTime=0;lastAssignedCount=null;
        return false;
    }
    const allowed=options['ignore-busy-status']||state.known&&(!state.busy||state.installed);
    await ns.write('tasks/bladeburner-work.json',JSON.stringify({at:Date.now(),pid:ns.pid,...state,allowed:!!allowed}),'w');
    if(allowed)return lastCanWorkCheckIdle=true;
    if(state.known&&state.busy){lastAssignedTask=null;currentTaskEndTime=0;lastAssignedCount=null;}
    if(lastCanWorkCheckIdle)log(ns,state.known?
        `INFO: Bladeburner waiting for player work; ${simulacrumAugName} is ${state.queued?'purchased but not installed':'not installed'}.`:
        'INFO: Bladeburner cannot verify player work without Singularity access; waiting. --ignore-busy-status explicitly permits overriding this check.',false,'info');
    return lastCanWorkCheckIdle=false;
}

/** @param {NS} ns
 * Ensure we're in the Bladeburner division */
async function beingInBladeburner(ns) {
    // Ensure we're in the Bladeburner division. If not, wait until we've joined it.
    let entryCrime='';
    while (!(await getNsDataThroughFile(ns, 'ns.bladeburner.inBladeburner()'))) {
        automationHeartbeat(ns);
        const entrySelected=readNodeRoutePlan(ns)?.selected==='bladeburner';
        if(entryCrime&&(!entrySelected||isScriptPaused(ns,ns.getScriptName())||maintenanceRequested(ns)||!achievementActionAllowed(ns,'bladeburner'))) {
            try{await getNsDataThroughFile(ns,`(${stopBladeburnerEntrySource})(ns,ns.args[0],ns.args[1])`,'/Temp/bladeburner-entry-stop.txt',[ns.pid,entryCrime]);entryCrime='';}catch{}
        }
        if(isScriptPaused(ns,ns.getScriptName())||!achievementActionAllowed(ns,'bladeburner'))return false;
        try {
            if(entrySelected&&4 in ownedSourceFiles&&!maintenanceRequested(ns)&&await claimActivity(ns,'Bladeburner entry training')) {
                try{const trained=await getNsDataThroughFile(ns,`(${trainBladeburnerEntrySource})(ns,ns.args[0],ns.args[1])`,'/Temp/bladeburner-entry-training.txt',[ns.pid,entryCrime]);
                    entryCrime=trained.crime||entryCrime;await ns.write('tasks/bladeburner-entry.json',JSON.stringify({at:Date.now(),pid:ns.pid,...trained}),'w');}
                finally{releaseActivity(ns);}
            }
            player=await getNsDataThroughFile(ns,'ns.getPlayer()');
            if (player.skills.strength < 100 || player.skills.defense < 100 || player.skills.dexterity < 100 || player.skills.agility < 100)
                log(ns, `Waiting for physical stats >=100 to join bladeburner ` +
                    `(Currently Str: ${player.skills.strength}, Def: ${player.skills.defense}, Dex: ${player.skills.dexterity}, Agi: ${player.skills.agility})`);
            else if (achievementActionAllowed(ns,'bladeburner') && await getBBInfo(ns, 'joinBladeburnerDivision()')) {
                let message = `SUCCESS: Joined Bladeburner (At ${formatDuration(getTimeInBitnode())} into BitNode)`;
                if (9 in ownedSourceFiles && options['disable-spending-hashes'])
                    message += ' --disable-spending-hashes is set, but consider running the following command to give it a boost:\n' +
                        'run spend-hacknet-hashes.js --spend-on Exchange_for_Bladeburner_Rank --spend-on Exchange_for_Bladeburner_SP --liquidate';
                log(ns, message, false, 'success');
                break;
            } else
                log(ns, 'WARNING: Failed to join Bladeburner despite physical stats. Will try again...', false, 'warning');
            player = await getNsDataThroughFile(ns, 'ns.getPlayer()');
        }
        catch (err) {
            log(ns, `WARNING: bladeburner.js Caught (and suppressed) an unexpected error while waiting to join bladeburner, but will keep going:\n` +
                (typeof err === 'string' ? err : err.message || JSON.stringify(err)), false, 'warning');
        }
        await ns.sleep(5000);
    }
    log(ns, "INFO: We are in Bladeburner. Starting main loop...")
    ensureBladeburnerHashWorker(ns);
    return true;
}

let nextHashWorkerCheck=0,hashWorkerStatus='';
function reportHashWorkerStatus(ns,message){
 if(message!==hashWorkerStatus||message.startsWith('WARNING:'))log(ns,message);
 hashWorkerStatus=message;
}
function ensureBladeburnerHashWorker(ns){
 if(Date.now()<nextHashWorkerCheck)return true;
 nextHashWorkerCheck=Date.now()+60000;
 if(isScriptPaused(ns,'spend-hacknet-hashes.js')||readNodeRoutePlan(ns)?.selected==='hacking')return true;
    // If not disabled, launch an external script to spend hashes on bladeburner rank
    if (!(9 in ownedSourceFiles)) return true; // Hacknet not unlocked
    if (options['disable-spending-hashes'])
        {reportHashWorkerStatus(ns, `INFO: Not spending hashes on bladeburner (--disable-spending-hashes flag is set)`);return true;}
    if(!achievementActionAllowed(ns,'hashSpending'))return true;
    const fPath = getFilePath('spend-hacknet-hashes.js');
    const args = ['--automatic','--spend-on', 'Exchange_for_Bladeburner_Rank', '--spend-on', 'Exchange_for_Bladeburner_SP', '--liquidate'];
    const hashWorker=()=>hasBladeburnerHashWorker([...ns.ps('home'),...(()=>{try{ns.disableLog?.('scan');return ns.scan('home').filter(h=>h.startsWith('cloud-run')).flatMap(h=>ns.ps(h));}catch{return [];}})()]);
    if(hashWorker())reportHashWorkerStatus(ns, `INFO: Hash spending controller is already running; keeping its configured goals.`);
    else if (ns.run(fPath, { preventDuplicates: true }, ...args))
        reportHashWorkerStatus(ns, `INFO: Launched '${fPath}' to gain Bladeburner Rank and Skill Points more quickly (Can be disabled with --disable-spending-hashes)`);
    else if(hashWorker())reportHashWorkerStatus(ns, `INFO: Hash spending controller started concurrently.`);
    else reportHashWorkerStatus(ns, `WARNING: Could not start the hash spending controller. Check available RAM and script access.`);
    return true;
}
