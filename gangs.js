import {appendGangLedger,gangAscensionRecheckBase,gangAscensionGain} from './gang-ledger-policy.js';
import {aggressiveAscensionGate} from './gang-aggressive-ascension-policy.js';
import {gangPlanningShouldYield} from './gang-growth-speed-policy.js';
import {gangReserveOwnership} from './gang-funding-diagnostics-policy.js';
import {planGangAggression,gangAggressionGuardSource} from './gang-aggression-policy.js';
import {homeRamHeadroom} from './home-ram-policy.js';
import {planGangEquipmentCollection} from './gang-equipment-collection-policy.js';
import {gangAttritionCooldown,gangMonitorBackoff,publishGangAttemptCoverage,gangAttritionCalibration,planGangAttrition,observeGangAttrition,gangAttritionSignature,startGangAttrition,stopGangAttrition} from './gang-attrition-policy.js';
import {readSelectedGangBundleGoal} from './gang-augmentation-bundle-policy.js';
import {gangComparisonBudget,recordGangComparisonTiming} from './gang-policy.js';
import {gangEarlyFundingAnchor,chooseGangStatTraining,gangStatSupportCrew,gangStatReputationAnchor,gangMoneyAllowed as baseGangMoneyAllowed,gangSoftcapZero,planGangSoftcapZeroAssignments,gangTerritoryDevelopmentFocus,gangTerritoryTrend,gangIncomeEscape,gangStatFundingAnchor,gangStatPriorityAllowed,gangStatTaskRate,gangCommittedTraining,gangTrainingScheduleTask} from './gang-stat-policy.js';
import {publishGangMeasurements} from './gang-measurement-policy.js';
import {assessGangTraineePulse,selectGangTraineePulses,releaseGangPreparationTraining,persistGangIncome,restoreGangIncome,observeGangIncome,gangPlannedEquipmentCash,releaseGangIncomeTraining,gangDevelopmentCashTarget,gangIncomeFunding,gangPreparationPhase,gangPreparationStatus,gangPowerSpendingFraction,gangTraineePulse,gangPowerPurchaseAllowed,gangPowerAscensionWeights} from './gang-power-policy.js';
import {validateGangTraineePulse} from './gang-pulse-policy.js';
import {gangManualTasks,gangTerritoryRecovery} from './gang-safety-policy.js';
import {gangPulseObservation,gangPulseCalibration,gangObservedReadiness,gangWarfarePowerPerTick,gangWarfareReadyDelay} from './gang-policy.js';
import {planGangHost,gangCreationHost,gangHostPreferences,gangFallbackWait} from './faction-policy.js';
import {registerAutomation,automationHeartbeat,maintenanceRequested} from './runtime-policy.js';
import {autopilotSourceFiles} from './autopilot-policy.js';
import { claimSpending } from './spending-policy.js';
import { isScriptPaused } from './automation-control.js';
import {restoreGangWantedPreparation,gangEquipmentLifetime,gangAscensionTaskWeights,forecastGangEquipmentDevelopment,gangTrainingTaskName,gangWarfareWorkFractions,gangWarfareProductionFactor,gangPurchasePlanTiming,gangReportedWantedRate,gangWarfareContext,gangWarfareMemberEligible,gangAscensionAvailability,forecastGangCrewAscensions,forecastGangCrewTraining,restoreGangTrainingBursts,planGangTrainingBursts,gangEquipmentBudgets,gangEquipmentReadiness,gangPurchaseFocus} from './gang-policy.js';
import { gangTerritorySample,gangTerritoryDeadline,gangWallSeconds,gangPlanningHorizon,gangMaintenanceStatus,planGangWantedCrew,planMarginalGangEquipment,gangTerritoryTiming,restoreGangProductiveTasks,gangObjectiveValue,gangObjectiveWeight,gangWantedTolerance,applyGangWorkOrders,projectGangMember,gangFocus, warfareDecision, chooseGangAscensions, gangTaskTotals, wantedRecoveryOrder, purchaseGangEquipment, gangMutationAllowed, gangOptionsError, gangTrainingRequired, nextWantedDowngrade, largestWantedDowngrade, improveGangPlan, betterGangPlan, ascendGangMemberSafely, restoreGangTraining, suspendGangWarfare } from './gang-policy.js';
import {
    log, getConfiguration, instanceCount, getNsDataThroughFile, getActiveSourceFiles, runCommand, tryGetBitNodeMultipliers,
    formatMoney, formatNumberShort, formatDuration
} from './helpers.js'

// Global config
const updateInterval = 200; // We can improve our timing by updating more often than gang stats do (which is every 2 seconds for stats, every 20 seconds for territory)
let wantedPenaltyThreshold = 0.03; // Don't let the wanted penalty get worse than this (option-overridable)
const offStatCostPenalty = 50; // Equipment that doesn't contribute to our main stats suffers a percieved cost penalty of this multiple
const defaultMaxSpendPerTickTransientEquipment = 0.002; // If the --equipment-budget is not specified, spend up to this percent of non-reserved cash on temporary upgrades (equipment)
const defaultMaxSpendPerTickPermanentEquipment = 0.2; // If the --augmentation-budget is not specified, spend up to this percent of non-reserved cash on permanent member upgrades

// Territory-related variables
// Host selection is shared with faction work; NPC power is only a final tie breaker.
let territoryTickDetected = false;
let territoryTickTime = 20000; // Est. milliseconds until territory *ticks*. Can vary if processing offline time
let territoryTickWaitPadding = 200; // Start waiting this many milliseconds before we think territory will tick, in case it ticks early (increases automatically after misfires)
let missedTerritoryTicks=0,lastTerritoryWarningAt=0;
let consecutiveTerritoryDetections = 0; // Consecutive verified power pulses required before reducing timing padding.
let territoryNextTick = null;
let nextWarfareCheck=0; // The next time territory will tick
let isReadyForNextTerritoryTick = false;
let warfareFinished = false;
let lastTerritoryPower = 0;
let lastOtherGangInfo = null;
let gangRivalsSnapshot=null;
let lastLoopTime = null;

// Crime activity-related variables
const crimes = ["Mug People", "Deal Drugs", "Strongarm Civilians", "Run a Con", "Armed Robbery", "Traffick Illegal Arms", "Threaten & Blackmail", "Human Trafficking", "Terrorism",
    "Ransomware", "Phishing", "Identity Theft", "DDoS Attacks", "Plant Virus", "Fraud & Counterfeiting", "Money Laundering", "Cyberterrorism"];
let pctTraining = 0.20;
let multGangSoftcap = 0.0;
let zeroGangSoftcap = false;
function gangMoneyAllowed(gang){return !zeroGangSoftcap&&baseGangMoneyAllowed(gang);}
let allTaskNames = (/**@returns{string[]}*/() => undefined)();
let allTaskStats = (/**@returns{{[taskName: string]: GangTaskStats;}}*/() => undefined)();
let assignedTasks = (/**@returns{{[gangMemberName: string]: string;}}*/() => ({}))(); // Each member will independently attempt to scale up the crime they perform until they are ineffective or we start generating wanted levels
let lastMemberReset = {}; // Tracks when each member last ascended

// Global state
let resetInfo = (/**@returns{ResetInfo}*/() => undefined)(); // Information about the current bitnode
let ownedSourceFiles;
let myGangFaction = "";
let isHackGang = false;
let nextRecruitCheck = 0;
let strWantedReduction;
let requiredRep = 0;
let myGangMembers = (/**@returns{string[]}*/() => [])();
let equipments = (/**@returns{{name: string;type: string;cost: number;stats: EquipmentStats;}[]};*/() => [])();
let importantStats = [];

let options;
let growthHorizon={seconds:900,reason:"Configured growth window"};
let nextRepRefresh = 0;
let postTickRestoreMs=0,forecastWantedLimits={};
let equipmentValuationCursor=0,equipmentValuationItems={};
let gangFactionFavor=null,purchaseFocusQuote=null,purchaseFocusContext=null,purchaseTimingContext=null;
let ascensionRecoveries={};
let lastPreparationReason='';
let incomeFunding=null,incomeObservation=null,equipmentFundingQuote=null;
let preparationPhase=null,pendingPowerPulse=null,powerCalibration=[];
let wantedPreparation=null,expectedAscensions={},trainingReference=[],trainingEpisodes={},trainingValuationCursor=0,trainingDiagnostics=null,ascensionDiagnostics=null,ascensionValuationCursor=0,lastAscensionReason='',lastWantedEmergencyLog=0;
let nextAttritionQuote=0;
let aggressionQuote=null,nextAggressionQuote=0;
let equipmentPurchaseCursor=null,comparisonTiming=[];
let ascensionComparisonQuotes={};
const developmentSignature=m=>JSON.stringify([m.earnedRespect,...['hack','str','def','dex','agi','cha'].flatMap(k=>[m[k+'_exp'],m[k+'_mult'],m[k+'_asc_mult']]),m.upgrades,m.augmentations]);
/** Bounded ascension diagnostics for the published growth record. A pass that never reached the
 *  ascension stage says so, instead of publishing `null` that reads as "nothing to report". */
const ascensionRecord=()=>ascensionDiagnostics?{at:ascensionDiagnostics.passAt,skipped:ascensionDiagnostics.skipped??null,reason:ascensionDiagnostics.reason??null,deferredReason:ascensionDiagnostics.deferredReason??null,availability:ascensionDiagnostics.availability??null,aggression:ascensionDiagnostics.aggression??null,firstAscension:ascensionDiagnostics.firstAscension===true,highGainBypass:ascensionDiagnostics.highGainBypass??null,recoveryCap:ascensionDiagnostics.recoveryCap??null,policy:ascensionDiagnostics.policy??null,nativeAttempts:(ascensionDiagnostics.nativeAttempts||[]).slice(-3)}:{skipped:'not-evaluated'};
let purchaseGoal=null,growthFocus='respect',territoryTrend=null,incomeEscape=null,trainingPlans={},trainingForecasts={},plannedAscensions=new Set(),equipmentOpportunity=null,equipmentDiagnostics=null;
const argsSchema = [
    ['manual-task-overrides', '{}'], // Optional JSON member-to-task map. Clear it to resume full automation.
    ['gang-type', 'combat'], // Choose combat or hacking when creating a gang. Does not change an existing gang.
    ['gang-host-wait-minutes', 60], // Before creating with a fallback host, wait this long for the --gang-faction invitation.
    // 60, not 30: BN6.3 reached the karma target 30 min after an augmentation install had dropped Speakers for the Dead;
    // re-earning 300 str/def/agi at the gym needed ~20-30 min. The host is fixed for the whole BitNode.
    ['gang-faction', 'Speakers for the Dead'], // Default host: strongest territory advantage in the current rival layout.
    ['gang-skip', []], // Factions that must not be used as a gang host.

    ['training-first', true], // Prioritize safe-warfare readiness, then return to balanced development.
    ['power-focus', true], // Enable power development; training-first limits priority to safe readiness.
    ['power-training-always', true], // Keep combat training after safe readiness while no augmentation/recruitment goal is active.
    ['disable-adaptive-growth', false], // Use legacy training, ascension thresholds and price-ordered equipment.
    ['growth-horizon-minutes', 15], // Baseline modeled payback window; fresh route/recruitment evidence can extend it to an hour.
    ['disable-adaptive-horizon',false], // Keep the configured baseline; verified reset/route deadlines still cap it.
    ['training-percentage', 0.05], // Spend this percent of time randomly training gang members versus doing crime
    ['no-training', false], // Don't train unless all other tasks generate no gains or the member ascended recently (--min-training-ticks)
    ['aggressive-ascensions', false], // Off by default: the recovery pipeline reset the whole crew faster than it could rebuild.
    ['no-auto-ascending', false], // Don't ascend members
    ['ignore-ascension-respect-loss', false], // Preserve recruitment/respect progress until the crew is established.
    ['ignore-ascension-equipment-cost', false], // Require replacement equipment to be funded before ascending.
    ['ascend-multi-threshold', 1.10], // A reset wipes exp and equipment, so a 10% multiplier gain is the floor that pays it back.
    ['ascend-multi-threshold-spacing', 0.01], // Additional member-index spacing in legacy mode (--disable-adaptive-growth).
    // Legacy defaults yield [1.13, 1.12, ..., 1.02]; adaptive mode uses the base threshold for every member.
    ['min-training-ticks', 30], // Require this many ticks of training after ascending or recruiting to rebuild stats
    ['wanted-penalty-threshold', 0.03], // Higher wanted budget unlocks higher-respect tasks; capped at this production penalty.
    ['pre-roster-training', true], // Keep one bounded combat trainee while recruiting toward the full twelve-member roster.
    ['reserve', null], // Reserve this much cash before determining spending budgets (defaults to contents of reserve.txt if not specified)
    ['augmentations-budget', null], // Percentage of non-reserved cash to spend per tick on permanent member upgrades (If not specified, uses defaultMaxSpendPerTickPermanentEquipment)
    ['prioritize-all-equipment', false], // Opt-in: collect every missing equipment item and augmentation before ordinary discretionary spending.
    ['equipment-budget', null], // Percentage of non-reserved cash to spend per tick on permanent member upgrades (If not specified, uses defaultMaxSpendPerTickTransientEquipment)
    ['money-focus', false], // Optimize for money only after territory exceeds 90%. Is otherwise balanced.
    ['disable-attrition', false], // Disable conservative early-warfare attrition forecasts.
    ['aggressive-warfare', true], // Forecast-gated 65% entry for 9–12-member crews; ordinary threshold remains the fallback.
    ['warfare-win-chance', 0.60], // Minimum chance against every active rival.
    ['reputation-focus', false], // Always optimize gang crimes for maximum reputation gain. Is otherwise balanced.
];

export function autocomplete(data, _) {
    data.flags(argsSchema);
    return [];
}

/** @param {NS} ns **/
export async function main(ns) {
 registerAutomation(ns);
    if (isScriptPaused(ns, ns.getScriptName())) return;
    const runOptions = getConfiguration(ns, argsSchema);
    if (!runOptions || await instanceCount(ns) > 1) return; // Prevent multiple instances of this script from being started, even with different args.
    assignedTasks = {}, lastMemberReset = {}, nextRepRefresh = 0, nextRecruitCheck = 0;
    gangRivalsSnapshot=null;ascensionRecoveries={};wantedPreparation=null;expectedAscensions={};trainingReference=[];trainingEpisodes={};trainingValuationCursor=0;trainingDiagnostics=null;ascensionDiagnostics=null;ascensionValuationCursor=0;lastAscensionReason='';lastWantedEmergencyLog=0;equipmentValuationItems={};equipmentValuationCursor=0;trainingPlans={};trainingForecasts={};purchaseGoal=null;purchaseFocusQuote=null;purchaseFocusContext=null;purchaseTimingContext=null;growthFocus='respect';plannedAscensions=new Set();equipmentOpportunity=null;equipmentDiagnostics=null;zeroGangSoftcap=false;
    for(const flag of ['training-first','power-training-always','ignore-ascension-equipment-cost']){if(runOptions[flag]==='false')runOptions[flag]=false;else if(runOptions[flag]==='true')runOptions[flag]=true;}
    updateGrowthFocus.incomeSaveState=undefined;updateGrowthFocus.incomeReason=undefined;
    lastPreparationReason='';incomeFunding=null;incomeObservation=null;equipmentFundingQuote=null;preparationPhase=null;pendingPowerPulse=null;powerCalibration=[];
    options = runOptions; // We don't set the global "options" until we're sure this is the only running instance
    const invalid=gangOptionsError(options)||planGangHost([],options).error||(!Number.isFinite(options['growth-horizon-minutes'])||options['growth-horizon-minutes']<=0?'growth-horizon-minutes must be positive.':null);if(invalid)return ns.tprint(invalid);
    try{resetInfo=await getNsDataThroughFile(ns,'ns.getResetInfo()');ownedSourceFiles=resetInfo.ownedSF?autopilotSourceFiles(resetInfo):await getActiveSourceFiles(ns);}catch(err){return log(ns,'WARNING: Cannot read gang API access: '+String(err),false,'warning');}
    const sf2Level = ownedSourceFiles[2] || 0;
    if (sf2Level == 0)
        return log(ns, "ERROR: You have no yet unlocked gangs. Script should not be run...");

    ns.atExit(() => suspendGangWarfare(ns,assignedTasks));
    try {if(!await initialize(ns))return;}catch(err){return log(ns,'WARNING: Gang initialization unavailable: '+String(err),false,'warning');}
    log(ns, "Starting main loop...");
    await renewWarfareLease(ns);
    while (!isScriptPaused(ns,ns.getScriptName())) {
 automationHeartbeat(ns);
        try { await mainLoop(ns); await renewWarfareLease(ns); }
        catch (err) {
            log(ns, `WARNING: gangs.js Caught (and suppressed) an unexpected error in the main loop:\n` +
                (typeof err === 'string' ? err : err.message || JSON.stringify(err)), false, 'warning');
        }
        await ns.sleep(updateInterval);
    }
}

/** @param {NS} ns
 * One-time setup actions. **/
async function initialize(ns) {
    ns.disableLog('ALL');
    pctTraining = options['no-training'] ? 0 : options['training-percentage'];
    const wantedThreshold=Number(options['wanted-penalty-threshold']);
    if(Number.isFinite(wantedThreshold)&&wantedThreshold>0&&wantedThreshold<1)wantedPenaltyThreshold=wantedThreshold;

    const preferences=Object.fromEntries(['gang-type','gang-faction','gang-skip'].map(key=>[key,options[key]]));
    const reset=ns.getResetInfo();
    await ns.write('tasks/gang-host-preferences.json',JSON.stringify({ownerPid:ns.pid,nodeReset:reset.lastNodeReset,augReset:reset.lastAugReset,preferences}),'w');
    let loggedWaiting = false;
    nextRecruitCheck = 0;
    resetInfo = await getNsDataThroughFile(ns, 'ns.getResetInfo()');
    const bitNode = resetInfo.currentNode;
    let haveJoinedAGang = false;
    let loggedFallback = false;
    while (!haveJoinedAGang) {
        automationHeartbeat(ns);
        if(isScriptPaused(ns,ns.getScriptName()))return false;
        try {
            haveJoinedAGang = await getNsDataThroughFile(ns, 'ns.gang.inGang()');
            if (haveJoinedAGang) break;
            if (!loggedWaiting) {
                log(ns, `Waiting for a ${planGangHost([],preferences).type} gang host. A missing preferred host gets a bounded wait (--gang-host-wait-minutes) before an available host is used.`);
                loggedWaiting = true;
            }
            if (bitNode == 2 || ns.heart.break() <= -54000) {
                const policy=gangHostPreferences(ns);
                const joined=await getNsDataThroughFile(ns,'ns.getPlayer().factions');
                const plan=gangCreationHost(joined,policy);
                if(plan.fallbackFrom&&plan.host){
                    let waitRecord;try{waitRecord=JSON.parse(ns.read('tasks/gang-host-wait.json'));}catch{}
                    const hold=gangFallbackWait(waitRecord,{fallbackFrom:plan.fallbackFrom,nodeReset:resetInfo.lastNodeReset,waitMs:options['gang-host-wait-minutes']*60000});
                    if(hold.record!==waitRecord)ns.write('tasks/gang-host-wait.json',JSON.stringify(hold.record),'w');
                    if(hold.wait){ns.print(`Waiting up to ${Math.ceil(hold.remainingMs/60000)} more min for a ${plan.fallbackFrom} invitation before creating with ${plan.host}.`);await ns.sleep(5000);continue;}
                }
                if(plan.fallbackFrom&&!loggedFallback){log(ns,`INFO: Gang host ${plan.fallbackFrom} is not joined yet; creating with ${plan.host} instead of waiting longer for that invitation.`);loggedFallback=true;}
                if(plan.error){ns.print('Gang creation deferred: '+plan.error);await ns.sleep(5000);continue;}
                if(!plan.host){await ns.sleep(1000);continue;}
                let metadata={};
                if(ownedSourceFiles[4]&&plan.ready.length)try {
                    metadata=await getNsDataThroughFile(ns,`(() => {
                        const owned=ns.singularity.getOwnedAugmentations(true);
                        return Object.fromEntries(ns.args.map(f=>[f,{favor:ns.singularity.getFactionFavor(f),rep:ns.singularity.getFactionRep(f),
                            unique:ns.singularity.getAugmentationsFromFaction(f).filter(a=>a!=='NeuroFlux Governor'&&!owned.includes(a)&&ns.singularity.getAugmentationFactions(a).length===1).length}]));
                    })()`,'/Temp/gang-host-benefits.txt',plan.ready);
                }catch{ns.print('Host augmentation/favor data unavailable; using deterministic available-host order.');}
                const result=await getNsDataThroughFile(ns,`(() => {
                    if(!(${gangMutationAllowed.toString()})(ns,ns.args[0])||ns.gang.inGang())return null;
                    const m=JSON.parse(ns.args[1]);
                    const planGangHost=(${planGangHost.toString()});const p=(${gangCreationHost.toString()})(ns.getPlayer().factions,(${gangHostPreferences.toString()})(ns),[],m);
                    if(!p.host)return null;
                    return ns.gang.createGang(p.host)?{host:p.host,type:p.type,lostRep:m[p.host]?.rep??null}:null;
                })()`,'/Temp/gang-createGang.txt',[ns.pid,JSON.stringify(metadata)]);
                if(result)log(ns,`Created ${result.type} gang with ${result.host}. Host reputation reset: ${result.lostRep===null?'unknown':formatNumberShort(result.lostRep)}. Favor retained.`);
            }
        }
        catch (err) {
            log(ns, `WARNING: gangs.js Caught (and suppressed) an unexpected error while waiting to join a gang:\n` +
                (typeof err === 'string' ? err : err.message || JSON.stringify(err)), false, 'warning');
        }
        await ns.sleep(1000);
    }
    const playerData = await getNsDataThroughFile(ns, 'ns.getPlayer()');
    log(ns, "Collecting gang information...");
    const myGangInfo = await getNsDataThroughFile(ns, 'ns.gang.getGangInformation()');
    myGangFaction = myGangInfo.faction;
    if (loggedWaiting)
        log(ns, `SUCCESS: Created gang ${myGangFaction} (At ${formatDuration(Date.now() - resetInfo.lastNodeReset)} into BitNode)`, false, 'success');
    isHackGang = myGangInfo.isHacking;
    strWantedReduction = isHackGang ? "Ethical Hacking" : "Vigilante Justice";
    importantStats = isHackGang ? ["hack"] : ["str", "def", "dex", "agi"];
    territoryNextTick = lastTerritoryPower = lastOtherGangInfo = null;
    territoryTickDetected = isReadyForNextTerritoryTick = warfareFinished = false;
    territoryTickWaitPadding = updateInterval;missedTerritoryTicks=0;lastTerritoryWarningAt=0;

    // If possible, determine how much rep we would need to get the most expensive unowned augmentation
    const sf4Level = ownedSourceFiles[4] || 0;
    requiredRep = 2.5e6;
    if (sf4Level == 0)
        log(ns, `INFO: SF4 required to get gang augmentation info. Defaulting to assuming ~2.5 million rep is desired.`);
    else {
        try {
            if (sf4Level < 3)
                log(ns, `WARNING: This script makes use of singularity functions, which are quite expensive before you have SF4.3. ` +
                    `Unless you have a lot of free RAM for temporary scripts, you may get runtime errors.`);
            const augmentationNames = await getNsDataThroughFile(ns, `ns.singularity.getAugmentationsFromFaction(ns.args[0])`, null, [myGangFaction]);
            const ownedAugmentations = await getNsDataThroughFile(ns, `ns.singularity.getOwnedAugmentations(true)`, '/Temp/player-augs-purchased.txt');
            const dictAugRepReqs = await getDict(ns, augmentationNames, 'singularity.getAugmentationRepReq', '/Temp/aug-repreqs.txt');
            // Due to a bug, gangs appear to provide "The Red Pill" even when it's unavailable (outside of BN2), so ignore this one.
            requiredRep = augmentationNames.filter(aug => !ownedAugmentations.includes(aug) && aug !== "NeuroFlux Governor" && (aug !== "The Red Pill" || bitNode === 2)).reduce((max, aug) => Math.max(max, dictAugRepReqs[aug]), 0);
            log(ns, `Highest augmentation reputation cost is ${formatNumberShort(requiredRep)}`);
        } catch {
            log(ns, `WARNING: Failed to get augmentation info despite having SF4.${sf4Level}. This may be due to you having insufficient RAM to launch the temporary scripts. ` +
                `Proceeding with the default assumption that ~2.5 million rep is desired.`);
        }
    }

    // Initialize equipment information
    // This is done in an extremely convoluted way so that we can ram-dodge while retaining type informatin
    const equipmentNames = await (/**@returns{Promise<string[]>}*/() =>
        getNsDataThroughFile(ns, 'ns.gang.getEquipmentNames()'))();
    const dictEquipmentTypes = await (/**@returns{Promise<{[gangMember: string]: string;}>}*/() =>
        getGangInfoDict(ns, equipmentNames, 'getEquipmentType'))();
    const dictEquipmentCosts = await (/**@returns{Promise<{[gangMember: string]: number;}>}*/() =>
        getGangInfoDict(ns, equipmentNames, 'getEquipmentCost'))();
    const dictEquipmentStats = await (/**@returns{Promise<{[gangMember: string]: EquipmentStats;}>}*/() =>
        getGangInfoDict(ns, equipmentNames, 'getEquipmentStats'))();
    equipments = equipmentNames.map((equipmentName) => ({
        name: equipmentName,
        type: dictEquipmentTypes[equipmentName],
        cost: dictEquipmentCosts[equipmentName],
        stats: dictEquipmentStats[equipmentName],
    })).sort((a, b) => a.cost - b.cost);
    //log(ns, JSON.stringify(equipments));
    // Initialize information about gang members and crimes
    allTaskNames = await getNsDataThroughFile(ns, 'ns.gang.getTaskNames()')
    try{options.manualTasks=gangManualTasks(options['manual-task-overrides']??'{}',allTaskNames);}catch(error){log(ns,'ERROR: '+error.message);return false;}
    allTaskStats = await getGangInfoDict(ns, allTaskNames, 'getTaskStats');
    multGangSoftcap = (await tryGetBitNodeMultipliers(ns)).GangSoftcap;
    zeroGangSoftcap = gangSoftcapZero(multGangSoftcap);
    myGangMembers = await getNsDataThroughFile(ns, 'ns.gang.getMemberNames()');
    const dictMembers = await (/**@returns{Promise<{[gangMember: string]: GangMemberInfo;}>}*/() =>
        getGangInfoDict(ns, myGangMembers, 'getMemberInformation'))();
    try{
     const saved=JSON.parse(ns.read('tasks/gang-training.json'));
     lastMemberReset=restoreGangTraining(saved,resetInfo,myGangMembers);
     trainingEpisodes=restoreGangTrainingBursts(saved,resetInfo,myGangMembers);
     ascensionRecoveries=restoreGangTrainingBursts({...saved,episodes:saved.ascensionRecoveries},resetInfo,myGangMembers);
     wantedPreparation=restoreGangWantedPreparation(saved,resetInfo,myGangMembers,lastMemberReset);
     if(Object.values(ascensionRecoveries).some(e=>e.until>Date.now()))wantedPreparation=null;
    }catch{}
    if(zeroGangSoftcap){trainingEpisodes={};ascensionRecoveries={};wantedPreparation=null;trainingPlans={};trainingForecasts={};trainingReference=[];lastMemberReset={};await saveGangTraining(ns);}
    try{const saved=JSON.parse(ns.read('tasks/gang-growth.json'));
        if(saved.nodeReset===resetInfo.lastNodeReset&&saved.augReset===resetInfo.lastAugReset&&typeof saved.equipmentDiagnostics?.nextPurchaseCursor==='string'&&saved.equipmentDiagnostics.nextPurchaseCursor.length<=1024)equipmentPurchaseCursor=saved.equipmentDiagnostics.nextPurchaseCursor;
        if(saved.nodeReset===resetInfo.lastNodeReset&&saved.augReset===resetInfo.lastAugReset)comparisonTiming=gangComparisonBudget(saved.equipmentDiagnostics?.comparisonTiming).history;
    }catch{}
    try{const raw=ns.read('tasks/gang-income-observation.json');
        if(raw&&raw.length<=20000)incomeObservation=restoreGangIncome(JSON.parse(raw),{nodeReset:resetInfo.lastNodeReset,augReset:resetInfo.lastAugReset,now:Date.now()});
        if(incomeObservation)updateGrowthFocus.incomeSaveState={at:incomeObservation.baseline.at};
    }catch{incomeObservation=null;}
    for (const member of Object.values(dictMembers)) // Initialize the current activity of each member
        assignedTasks[member.name] = (member.task && member.task !== "Unassigned") ? member.task : ("Train " + (isHackGang ? "Hacking" : "Combat"));
    while (myGangMembers.length < 3) {if(isScriptPaused(ns,ns.getScriptName()))return false;if(!await doRecruitMember(ns))await ns.sleep(1000);} // We should be able to recruit our first three members immediately (for free)
    // Peform all updates / actions normally performed on territory tick (every 20 seconds) once before starting the main loop
    lastLoopTime = Date.now()
    const initialCycle=await getNsDataThroughFile(ns,'({gang:ns.gang.getGangInformation(),rivals:ns.gang.getAllGangInformation(),bonusMs:ns.gang.getBonusTime(),at:Date.now()})','/Temp/gang-initial-cycle.txt');
    await onTerritoryTick(ns, initialCycle.gang, {observed:false,at:initialCycle.at,bonusMs:initialCycle.bonusMs},initialCycle.rivals);
    lastTerritoryPower = initialCycle.gang.power;
    return true;
}

/** @param {NS} ns
 * Executed every `interval` **/
async function mainLoop(ns) {
    if(maintenanceRequested(ns)){
        suspendGangWarfare(ns,assignedTasks);isReadyForNextTerritoryTick=false;territoryTickDetected=false;territoryNextTick=null;lastOtherGangInfo=null;preparationPhase=null;pendingPowerPulse=null;powerCalibration=[];
        let saved;try{saved=JSON.parse(ns.read('tasks/gang-status.json'));}catch{}
        await ns.write('tasks/gang-status.json',JSON.stringify(gangMaintenanceStatus(saved,ns.pid,resetInfo)),'w');return;
    }
    // Update gang information (specifically monitoring gang power to see when territory ticks)
    const sampleNames=Date.now()-(mainLoop.lastRecoverySampleAt??0)>=1000?Object.entries(ascensionRecoveries).filter(([,r])=>r.until+5000>=Date.now()).map(([name])=>name):[];
    const cycle = await getNsDataThroughFile(ns, '({info:ns.gang.getGangInformation(),others:ns.gang.getAllGangInformation(),bonusMs:ns.gang.getBonusTime(),at:Date.now(),recoveryMembers:Object.fromEntries(JSON.parse(ns.args[0]).filter(name=>ns.gang.getMemberNames().includes(name)).map(name=>[name,ns.gang.getMemberInformation(name)]))})','/Temp/gang-loop.txt',[JSON.stringify(sampleNames)]);
    if(sampleNames.length&&cycle.recoveryMembers){mainLoop.lastRecoverySampleAt=Date.now();await publishGangMeasurements(ns,{partial:true,reset:resetInfo,ownerPid:ns.pid,at:cycle.at,faction:myGangFaction,members:cycle.recoveryMembers,lastReset:lastMemberReset});}
    const myGangInfo=cycle.info;
    const thisLoopStart = Date.now();
    const territorySample=gangTerritorySample(lastOtherGangInfo,cycle.others,myGangFaction,cycle.at,cycle.bonusMs);
    const tickObserved=territorySample.changed;
    let pulseObservation=null;
    if(tickObserved){
        const observation=pulseObservation=gangPulseObservation(pendingPowerPulse,myGangInfo,territorySample,cycle.at);
        let previous;try{previous=JSON.parse(ns.read('tasks/gang-power-pulses.json'));}catch{}
        const retained=previous?.ownerPid===ns.pid&&previous.nodeReset===resetInfo.lastNodeReset&&previous.augReset===resetInfo.lastAugReset&&Array.isArray(previous.samples)?previous.samples.filter(r=>Number.isFinite(r?.at)&&r.at<cycle.at&&cycle.at-r.at<=300000).slice(-11):[];
        const samples=[...retained,observation];
        await ns.write('tasks/gang-power-pulses.json',JSON.stringify({ownerPid:ns.pid,nodeReset:resetInfo.lastNodeReset,augReset:resetInfo.lastAugReset,at:cycle.at,samples,summary:{ticks:samples.length,states:Object.fromEntries([...new Set(samples.map(r=>r.state))].map(state=>[state,samples.filter(r=>r.state===state).length])),powerGained:samples.reduce((n,r)=>n+Math.max(0,r.observed||0),0),paddingMs:territoryTickWaitPadding,lastLeadMs:observation.leadMs??null,lastRestoreMs:postTickRestoreMs,spanMs:samples.length>1?cycle.at-samples[0].at:0}}),'w');
        if(['power-unchanged','assignment-mismatch'].includes(observation.state)){
            territoryTickWaitPadding=Math.min(2000,territoryTickWaitPadding+updateInterval);
            if(samples.slice(-3).length===3&&samples.slice(-3).every(r=>['power-unchanged','assignment-mismatch'].includes(r.state))&&cycle.at-(mainLoop.lastPulseWarningAt||0)>=60000){
                mainLoop.lastPulseWarningAt=cycle.at;ns.print('WARNING: Three gang power pulses failed verification; last reason: '+observation.state+'. See tasks/gang-power-pulses.json.');
            }
        }
        powerCalibration=gangPulseCalibration(powerCalibration,pendingPowerPulse,myGangInfo,territorySample,cycle.at);pendingPowerPulse=null;
        const wasBuffered=preparationPhase?.buffered===true;
        preparationPhase=gangPreparationPhase(preparationPhase,myGangInfo,territorySample,gangWarfareThreshold(),cycle.at,gangTrainingFirst());
        if(wasBuffered!==preparationPhase.buffered)log(ns,'INFO: Preparation switching buffer '+(preparationPhase.buffered?'enabled at '+(preparationPhase.effectiveTarget*100).toFixed(1)+'% after repeated phase changes.':'released.'),false);
    }
    if(preparationPhase?.buffered&&preparationPhase.bufferUntil>cycle.at)territorySample.preparationTarget=preparationPhase.effectiveTarget;
    lastOtherGangInfo=territorySample;
    if(tickObserved){
        try{
            const lease=JSON.parse(ns.read('tasks/gang-attrition.json'));
            let history=[];try{history=JSON.parse(ns.read('tasks/gang-attrition-observations.json'));}catch{}
            let receipt=null;try{receipt=JSON.parse(ns.read('tasks/gang-attrition-event.json'));}catch{}
            const observed=observeGangAttrition(lease,cycle,{ownerPid:ns.pid,nodeReset:resetInfo.lastNodeReset,augReset:resetInfo.lastAugReset},history,receipt);
            if(observed)await ns.write('tasks/gang-attrition-observations.json',JSON.stringify(observed),'w');

        }catch{}
    }
    try{const lease=JSON.parse(ns.read('tasks/gang-attrition.json'));if(lease.state==='active')await getNsDataThroughFile(ns,`(${stopGangAttrition.toString()})(ns,ns.args[0],ns.args[1])`,'/Temp/gang-attrition-stop.txt',[tickObserved,options['disable-attrition']]);}catch{}
    if((tickObserved||thisLoopStart>=(mainLoop.nextAttritionCoverageAt||0))&&thisLoopStart>=(mainLoop.attritionCoverageRetryAt||0)){
        mainLoop.nextAttritionCoverageAt=thisLoopStart+2000;
        try{await publishGangAttemptCoverage(ns,{ownerPid:ns.pid,nodeReset:resetInfo.lastNodeReset,augReset:resetInfo.lastAugReset,faction:myGangFaction});}
        catch(error){mainLoop.attritionCoverageRetryAt=thisLoopStart+60000;if(typeof ns.print==='function')ns.print('WARNING: Gang attempt coverage unavailable: '+String(error).slice(0,160));}
    }
    // Recruitment is independent of the slower territory clock. Fill every available slot.
    if (!isReadyForNextTerritoryTick && myGangMembers.length < 12 && thisLoopStart >= nextRecruitCheck &&
        (!Number.isFinite(territoryNextTick) || thisLoopStart + 2000 < territoryNextTick)) {
        await recruitAvailableMembers(ns);
        nextRecruitCheck = Date.now() + 2000;
    }
    if(thisLoopStart>=nextWarfareCheck){await enableOrDisableWarfare(ns,myGangInfo);nextWarfareCheck=thisLoopStart+2000;}
    if(tickObserved){
        territoryNextTick=gangTerritoryDeadline(cycle.at,cycle.bonusMs,territoryTickTime);
        territoryTickDetected=true;
    }
    // If territory is close to ticking, quick - set everyone to do "territory warfare"! Once we hit 100% territory, there's no need to keep swapping members to warfare
    const timing=gangTerritoryTiming({detected:territoryTickDetected,nextTick:territoryNextTick,now:thisLoopStart,
        ready:isReadyForNextTerritoryTick,finished:warfareFinished,padding:territoryTickWaitPadding,interval:updateInterval});
    if(!tickObserved&&!timing.prepare&&!timing.management&&!timing.overdue&&!isReadyForNextTerritoryTick){
        let switched=false;
        for(const [name,episode]of Object.entries({...trainingEpisodes,...ascensionRecoveries})){
            const task=gangTrainingScheduleTask(episode,thisLoopStart);
            if(task&&trainingPlans[name]&&!options.manualTasks?.[name]&&assignedTasks[name]!==task){assignedTasks[name]=task;episode.task=task;switched=true;}
        }
        if(switched){await updateMemberActivities(ns);await saveGangTraining(ns);}
    }
    // Training deadlines use the fast management loop, not the twenty-second territory clock.
    const preparationDue=wantedPreparation&&wantedPreparation.until<=thisLoopStart&&!wantedPreparation.expiredHandled;
    const trainingDue=!options['disable-adaptive-growth']&&(preparationDue||Object.entries(trainingEpisodes).some(([name,episode])=>trainingPlans[name]&&episode.until<=thisLoopStart)||
        Object.entries(ascensionRecoveries).some(([name,recovery])=>trainingPlans[name]&&recovery.until<=thisLoopStart));
    if(trainingDue&&!tickObserved&&!timing.prepare&&!timing.management&&!timing.overdue&&!isReadyForNextTerritoryTick){
        if(preparationDue)wantedPreparation.expiredHandled=true;
        await optimizeGangCrime(ns,myGangInfo);
        await updateMemberActivities(ns);
    }
    if (!tickObserved&&timing.prepare) {
        if(typeof zeroGangSoftcap==='undefined'||!zeroGangSoftcap){
            isReadyForNextTerritoryTick = true;
            await prepareGangPowerPulse(ns,myGangInfo);
        }
    }
    // Detect if territory power has been updated in the last tick (or if we have no power, assume it has ticked and we just haven't generated power yet)
    if (tickObserved || (isReadyForNextTerritoryTick && myGangInfo.power != lastTerritoryPower) || timing.overdue || timing.management) {
        await onTerritoryTick(ns, myGangInfo, {observed:tickObserved,at:cycle.at,bonusMs:cycle.bonusMs,powerPulseState:pulseObservation?.state},cycle.others); //Do most things only once per territory tick
        isReadyForNextTerritoryTick = false;
        lastTerritoryPower = myGangInfo.power;
    } else if (isReadyForNextTerritoryTick)
        log(ns, `INFO: Waiting for territory to tick. (Waiting for gang power to change from ${formatNumberShort(lastTerritoryPower)}. ETA: ${formatDuration(territoryNextTick - thisLoopStart)}`);
    lastLoopTime = thisLoopStart; // Due to periodic lag, we must track the last time we checked, can't assume it was `updateInterval` ago.
}

/** @param {NS} ns
 * Do some things only once per territory tick **/
async function onTerritoryTick(ns, myGangInfo, tick={observed:false,at:Date.now(),bonusMs:0},rivals=null) {
    if(rivals)gangRivalsSnapshot={at:tick.at,faction:myGangFaction,gangs:rivals};
    // Release surviving members from warfare before any slow development work.
    const restoreStarted=Date.now();
    const restored=await getNsDataThroughFile(ns,`(${restoreGangProductiveTasks.toString()})(ns,JSON.parse(ns.args[0]),(${gangMutationAllowed.toString()}),ns.args[1])`,
        '/Temp/gang-restore-productive.txt',[JSON.stringify(assignedTasks),ns.pid]);
    postTickRestoreMs=Date.now()-restoreStarted;
    if(restored.deferred)return;
    if(restored.failed.length)log(ns,`WARNING: Could not restore productive tasks for: ${restored.failed.join(', ')}`);
    territoryNextTick = gangTerritoryDeadline(tick.at,tick.bonusMs,territoryTickTime);
    if (tick.observed || lastTerritoryPower != myGangInfo.power || lastTerritoryPower == null) {
        log(ns, lastTerritoryPower===myGangInfo.power?`Territory tick confirmed; power unchanged at ${formatNumberShort(myGangInfo.power)}.`:`Territory power updated from ${formatNumberShort(lastTerritoryPower)} to ${formatNumberShort(myGangInfo.power)}.`)
        consecutiveTerritoryDetections = tick.powerPulseState==='power-increased' ? consecutiveTerritoryDetections+1 : 0;missedTerritoryTicks=0;
        if (consecutiveTerritoryDetections > 5 && territoryTickWaitPadding > updateInterval) {
            territoryTickWaitPadding = Math.max(updateInterval, territoryTickWaitPadding - updateInterval);
            consecutiveTerritoryDetections = 0;
        }
    } else if (!warfareFinished) {
        missedTerritoryTicks++;
        const repeated=missedTerritoryTicks>=3&&Date.now()-lastTerritoryWarningAt>=60000;
        if(repeated)lastTerritoryWarningAt=Date.now();
        log(ns, `${repeated?'WARNING':'INFO'}: Gang power did not change at the expected territory tick; resynchronizing timing (${missedTerritoryTicks} consecutive misses).`,false,repeated?'warning':null);
        consecutiveTerritoryDetections = 0;
        territoryTickWaitPadding = Math.min(2000, territoryTickWaitPadding + updateInterval); // Start waiting earlier to account for observed lag.
        territoryNextTick = null; // Wait for a fresh observed phase before assigning warfare again.
        territoryTickDetected = false;
        lastOtherGangInfo = null;
    }

    if(restored.restored>0)myGangInfo=await waitForGameUpdate(ns,myGangInfo);
    if (ownedSourceFiles[4] > 0 && Date.now() >= nextRepRefresh) {
        try { requiredRep = await getNsDataThroughFile(ns,
            '(() => { const owned=new Set(ns.singularity.getOwnedAugmentations(true)); return Math.max(0,...ns.singularity.getAugmentationsFromFaction(ns.args[0]).filter(a=>!owned.has(a)&&a!=="NeuroFlux Governor"&&(a!=="The Red Pill"||ns.args[1]===2)).map(a=>ns.singularity.getAugmentationRepReq(a))); })()',
            '/Temp/gang-reputation-goal.txt', [myGangFaction,resetInfo.currentNode]); } catch {}
        nextRepRefresh = Date.now() + 60000;
    }
    purchaseGoal=null;try{const p=JSON.parse(ns.read('tasks/gang-purchase-goal.json'));
        if(p.nodeReset===resetInfo.lastNodeReset&&p.augReset===resetInfo.lastAugReset&&p.faction===myGangFaction&&p.at>Date.now()-120000&&p.at<=Date.now())purchaseGoal=p.goal;}catch{}
    purchaseGoal=readSelectedGangBundleGoal(ns,myGangFaction,resetInfo)||purchaseGoal;
    // Update gang members in case someone died in a clash
    myGangMembers = await getNsDataThroughFile(ns, 'ns.gang.getMemberNames()');
    const liveNames=new Set(myGangMembers);
    for(const name of Object.keys(assignedTasks))if(!liveNames.has(name)){delete assignedTasks[name];delete lastMemberReset[name];}
    await recruitAvailableMembers(ns);
    let dictMembers = await getGangInfoDict(ns, myGangMembers, 'getMemberInformation');
    for(const [name,task]of Object.entries(options.manualTasks||{}))if(dictMembers[name])assignedTasks[name]=task;
    if((typeof zeroGangSoftcap==='undefined'||!zeroGangSoftcap)&&gangPlanningShouldYield(territoryNextTick,Date.now(),territoryTickWaitPadding,onTerritoryTick.slowPhaseMs||0))return;
    await refreshTerritoryTrend(ns,myGangInfo,resetInfo);
    await updateGrowthFocus(ns,myGangInfo,dictMembers);
    // Distinguish "the pass yielded before ascension" from "no candidates": without this the growth
    // record published `ascension: null` and there was no way to tell whether the pass ever ran.
    ascensionDiagnostics={passAt:Date.now(),skipped:'planning-yield'};
    const readGrowth=f=>{try{return JSON.parse(ns.read(f));}catch{return null;}},now=Date.now(),processes=[...ns.ps('home'),...(()=>{try{ns.disableLog?.('scan');return ns.scan('home').filter(h=>h.startsWith('cloud-run')).flatMap(h=>ns.ps(h));}catch{return [];}})()];
    const ownedGrowth=p=>p&&p.nodeReset===resetInfo.lastNodeReset&&p.augReset===resetInfo.lastAugReset&&Number.isFinite(p.at)&&p.at<=now&&now-p.at<=120000&&processes.some(o=>o.pid===p.ownerPid&&o.filename.replace(/^\//,'')==='autopilot.js');
    const route=readGrowth('tasks/node-route-plan.json'),wait=readGrowth('tasks/augmentation-wait-plan.json'),pending=readGrowth('tasks/augmentation-reset-plan.json');
    const remaining=ownedGrowth(route)&&now-route.at<=45000?route.routes?.[route.selected]?.etaMs:null;
    const install=ownedGrowth(wait)&&wait.active===true&&wait.schemaVersion===1&&wait.expiresAt>now&&wait.plan?.worthWaiting===true&&
      Number.isFinite(wait.plan.at)&&wait.plan.at<=now&&now-wait.plan.at<=120000&&Number.isFinite(wait.plan.etaMs)&&wait.plan.etaMs>=0?
      Math.max(0,(wait.plan.etaMs-(now-wait.plan.at))/1000):null;
    const resetPending=pending?.pending===true&&pending.augReset===resetInfo.lastAugReset&&pending.expiresAt>now&&pending.expiresAt<=now+180000&&processes.some(p=>p.pid===pending.ownerPid&&p.filename.replace(/^\//,'')==='autopilot.js');
    let bonusSeconds=0;try{const bonus=ns.gang.getBonusTime();if(Number.isFinite(bonus))bonusSeconds=Math.max(0,bonus/1000-2);}catch{}
    const recruitSeconds=myGangMembers.length<12&&myGangInfo.respectGainRate>0?Math.max(0,myGangInfo.respectForNextRecruit-myGangInfo.respect)/(myGangInfo.respectGainRate*5):null;
    const recruitWallSeconds=recruitSeconds===null?null:gangWallSeconds(recruitSeconds,bonusSeconds);
    growthHorizon=gangPlanningHorizon({baseSeconds:options['growth-horizon-minutes']*60,adaptive:!options['disable-adaptive-horizon']&&!options['disable-adaptive-growth'],remainingMs:remaining,recruitSeconds:recruitWallSeconds,installSeconds:install,resetPending,development:true,powerPriority:gangTrainingFirst()?preparationFor(myGangInfo).active:options['power-focus']===true,memberCount:myGangMembers.length,developmentAgeSeconds:Math.max(0,(now-resetInfo.lastNodeReset)/1000)});
    growthHorizon.bonusSeconds=bonusSeconds;growthHorizon.recruitmentRate=myGangInfo.respectGainRate*5;growthHorizon.productiveUpdateObserved=myGangInfo.updateObserved===true;growthHorizon.installSeconds=install;growthHorizon.installPending=resetPending;
    await ns.write('tasks/gang-horizon.json',JSON.stringify({at:now,pid:ns.pid,nodeReset:resetInfo.lastNodeReset,augReset:resetInfo.lastAugReset,...growthHorizon,recruitSeconds}),'w');
    refreshForecastWantedLimits(dictMembers,myGangInfo);
    plannedAscensions=new Set();ascensionComparisonQuotes={};
    // Preserve existing bursts, but compare newly proposed training with ascension at a boundary.
    if(wantedPreparation&&!activeWantedPreparation()){wantedPreparation=null;await saveGangTraining(ns);}
    if((typeof zeroGangSoftcap==='undefined'||!zeroGangSoftcap)&&gangPlanningShouldYield(territoryNextTick,Date.now(),territoryTickWaitPadding,onTerritoryTick.slowPhaseMs||0))return;
    const trainingLocks=trainingEpisodes;
    await refreshTrainingPlans(ns,dictMembers,myGangInfo);
    if((typeof zeroGangSoftcap==='undefined'||!zeroGangSoftcap)&&gangPlanningShouldYield(territoryNextTick,Date.now(),territoryTickWaitPadding,onTerritoryTick.slowPhaseMs||0))return;
    if (!options['no-auto-ascending']) {
        const recoveryBefore=JSON.stringify(ascensionRecoveries);
        await tryAscendMembers(ns, myGangInfo,trainingLocks); dictMembers = await getGangInfoDict(ns, myGangMembers, 'getMemberInformation');
        if(JSON.stringify(ascensionRecoveries)!==recoveryBefore){
            myGangInfo=await getNsDataThroughFile(ns,'ns.gang.getGangInformation()');
            await refreshTrainingPlans(ns,dictMembers,myGangInfo);
        }
    }
    if((typeof zeroGangSoftcap==='undefined'||!zeroGangSoftcap)&&gangPlanningShouldYield(territoryNextTick,Date.now(),territoryTickWaitPadding,onTerritoryTick.slowPhaseMs||0))return;
    const gearStarted=Date.now();
    await tryUpgradeMembers(ns, dictMembers); // Upgrade members if possible
    onTerritoryTick.slowPhaseMs=Math.max(Date.now()-gearStarted,(onTerritoryTick.slowPhaseMs||0)*.9);
    if((typeof zeroGangSoftcap==='undefined'||!zeroGangSoftcap)&&gangPlanningShouldYield(territoryNextTick,Date.now(),territoryTickWaitPadding,onTerritoryTick.slowPhaseMs))return;
    await enableOrDisableWarfare(ns, await getNsDataThroughFile(ns,'ns.gang.getGangInformation()')); // Update whether we should be participating in gang warfare
    // There's a chance we do training instead of work for this next tick. If training, we primarily train our main stat, with a small chance to train less-important stats
    const task = (typeof zeroGangSoftcap!=='undefined'&&zeroGangSoftcap)?null:!options['disable-adaptive-growth'] || Math.random() >= pctTraining ? null : "Train " + (Math.random() < 0.1 ? "Charisma" : Math.random() < (isHackGang ? 0.1 : 0.9) ? "Combat" : "Hacking")
    const changedWork=await updateMemberActivities(ns, dictMembers, task); // Set everyone working on the next activity
    if (!task) await optimizeGangCrime(ns, changedWork?await waitForGameUpdate(ns, myGangInfo):await getNsDataThroughFile(ns,'ns.gang.getGangInformation()'));  // Finally, see if we can improve rep gain rates by micro-optimizing individual member crimes
    const status = await getNsDataThroughFile(ns, 'ns.gang.getGangInformation()');
    const actualMembers=await getGangInfoDict(ns,myGangMembers,'getMemberInformation');
    const completedAt=Date.now();
    const measurements=await publishGangMeasurements(ns,{reset:resetInfo,ownerPid:ns.pid,at:completedAt,faction:myGangFaction,members:actualMembers,lastReset:lastMemberReset,diagnostics:ascensionDiagnostics,
        metrics:{power:status.power,respect:status.respect,money:incomeObservation?.baseline?.sources?.gang,moneyAt:incomeObservation?.baseline?.at,factionRep:purchaseTimingContext?.factionRep,repAt:purchaseTimingContext?.at},
        cohort:JSON.stringify([myGangMembers.slice().sort(),growthFocus,gangMoneyAllowed(status),options['power-focus'],options['money-focus'],options['reputation-focus'],options['disable-adaptive-growth'],status.territoryWarfareEngaged,status.territoryClashChance>0,tick.bonusMs>0,purchaseGoal?.name??null,purchaseGoal?.rep??null,purchaseGoal?.cost??null])});
    await ns.write('tasks/gang-status.json', JSON.stringify({at:completedAt,dataAt:completedAt,status:'managing',pid:ns.pid,memberCount:myGangMembers.length,requiredRep,
        ascensionMeasurements:measurements?{at:measurements.at,attempts:measurements.attempts,rejected:measurements.rejected,unknownOutcomes:measurements.unknownOutcomes,reasons:measurements.reasons,budget:measurements.budget,activeRecoveries:measurements.recoveries.length,latestRecovery:measurements.completed.at(-1)??null,latestRecruitment:measurements.recruitments.at(-1)??null,progress:measurements.progress?{windows:measurements.progress.windows,comparison:measurements.progress.comparison}:null}:null,
        nodeReset:resetInfo.lastNodeReset,augReset:resetInfo.lastAugReset,growthFocus,moneyPolicy:{allowed:gangMoneyAllowed(status),territory:status.territory,threshold:.9,earlyFunding:optimizeGangCrime.earlyFunding??null},purchaseGoal,purchaseFocus:purchaseFocusQuote?{...purchaseFocusQuote,assignments:undefined}:null,trainingPlans,trainingForecasts,trainingEpisodes,trainingDiagnostics,ascensionDiagnostics,ascensionRecoveries,equipmentOpportunity,equipmentDiagnostics,
        equipmentOwnership:Object.fromEntries(Object.values(actualMembers).map(m=>[m.name,{upgrades:m.upgrades,augmentations:m.augmentations}])),
        memberStats:Object.fromEntries(Object.values(actualMembers).map(m=>[m.name,{hack:m.hack,str:m.str,def:m.def,dex:m.dex,agi:m.agi,cha:m.cha}])),
        manualTasks:options.manualTasks,territoryRecovery:gangRecoveryStatus(status,actualMembers),
        postTickRestoreMs,incomeFunding,incomeObservation:incomeObservation?{...incomeObservation,baseline:undefined}:null,preparationPhase,powerCalibration,readiness:gangObservedReadiness(status,lastOtherGangInfo,gangWarfareThreshold(),Math.max(0,tick.bonusMs-24*Math.max(0,completedAt-tick.at)),completedAt,
            gangWarfarePowerPerTick(actualMembers,status.territory,status.territoryWarfareEngaged?1:status.territoryClashChance,Object.keys(options.manualTasks||{}))),preparation:preparationFor(status),warfareThreshold:gangWarfareThreshold(),info:status,tasks:assignedTasks,actualTasks:Object.fromEntries(Object.values(actualMembers).map(m=>[m.name,m.task]))}), 'w');
}

/** @param {NS} ns
 * @param {{[gangMember: string]: GangMemberInfo;}} dictMemberInfo
 * @param {string} forceTask
 * @param {GangGenInfo} myGangInfo
 * Consolidated logic for telling members what to do **/
async function updateMemberActivities(ns, dictMemberInfo = null, forceTask = null, myGangInfo = null) {
    if(typeof zeroGangSoftcap!=='undefined'&&zeroGangSoftcap&&forceTask==='Territory Warfare')forceTask=null;
    const dictMembers = dictMemberInfo || (await getGangInfoDict(ns, myGangMembers, 'getMemberInformation'));
    const workOrders = [],expectedMembers=[];
    const maxMemberDefense = Math.max(...Object.values(dictMembers).map(m => m.def));
    let attritionParticipants=null;
    if(forceTask==='Territory Warfare'&&!myGangInfo?.territoryWarfareEngaged&&myGangInfo?.territoryClashChance>0)try{
        const lease=JSON.parse(ns.read('tasks/gang-attrition.json'));
        if(lease.state==='cooldown'&&lease.nodeReset===resetInfo.lastNodeReset&&lease.augReset===resetInfo.lastAugReset&&lease.faction===myGangInfo.faction&&Array.isArray(lease.participants))attritionParticipants=new Set(lease.participants);
    }catch{}

    for (const member of Object.values(dictMembers)) { // Set the desired activity of each member
        let task = forceTask ? forceTask : assignedTasks[member.name];
        if (forceTask == "Territory Warfare" && !gangWarfareMemberEligible(member,maxMemberDefense,myGangInfo.territoryWarfareEngaged?1:myGangInfo.territoryClashChance))
            task = assignedTasks[member.name]; // Hack: Spare low-defense members from engaging in in warfare since they have a higher chance of dying
        if(forceTask==='Territory Warfare'&&attritionParticipants&&!attritionParticipants.has(member.name))task=assignedTasks[member.name];
        const protectedTask=memberProtectedTask(member.name);if(protectedTask&&!(forceTask==='Territory Warfare'&&myGangInfo?.pulseTraining?.[member.name]===true))task=protectedTask;
        task ||= 'Train '+(isHackGang?'Hacking':'Combat');
        if(task==='Territory Warfare')expectedMembers.push(member.name);
        if (member.task != task) workOrders.push({ name: member.name, task,...(protectedTask&&forceTask==='Territory Warfare'&&myGangInfo?.pulseTraining?.[member.name]===true?{trainingPulse:true,...(myGangInfo.traineePulseQuote?.name===member.name?{pulseQuote:myGangInfo.traineePulseQuote}:{})}:{}) }); // Only bother with the API call if this isn't their current task
    }
    if (workOrders.length == 0 && forceTask!=='Territory Warfare')return false;
    // Set the activities in bulk using a ram-dodging script
    const result=await getNsDataThroughFile(ns, `(() => {const r=(${applyGangWorkOrders.toString()})(ns,JSON.parse(ns.args[0]),(${gangMutationAllowed.toString()}),ns.args[1],(${myGangInfo?.traineePulseQuote?validateGangTraineePulse.toString():'null'}));
        if(!ns.args[2]||r.deferred)return r;
        const g=ns.gang.getGangInformation(),members=JSON.parse(ns.args[3]).map(n=>ns.gang.getMemberInformation(n)).filter(m=>m.task==='Territory Warfare');
        const gain=.015*Math.max(.002,g.territory)*members.reduce((sum,m)=>sum+['hack','str','def','dex','agi','cha'].reduce((s,k)=>s+m[k],0)/95,0);
        return {...r,pulse:{at:Date.now(),faction:g.faction,power:g.power,territory:g.territory,predicted:gain,expectedMembers:JSON.parse(ns.args[4]),members:members.map(m=>m.name),skippedPulses:r.skippedPulses}};})()`,
        '/Temp/gang-set-member-tasks.txt', [JSON.stringify(workOrders),ns.pid,forceTask==='Territory Warfare',JSON.stringify(Object.keys(dictMembers)),JSON.stringify(expectedMembers)]);
    if(forceTask==='Territory Warfare')pendingPowerPulse=result.pulse??null;
    if(result.skippedPulses?.length&&(updateMemberActivities.pulseReason!==result.skippedPulses[0].reason||Date.now()-(updateMemberActivities.pulseLogAt||0)>=60000)){
        updateMemberActivities.pulseReason=result.skippedPulses[0].reason;updateMemberActivities.pulseLogAt=Date.now();
        ns.print('INFO: Optional trainee kept training: '+result.skippedPulses[0].reason+'.');
    }
    if(result.deferred){ns.print('INFO: Gang task assignment deferred: '+(result.reason||'pause, maintenance, or protected activity')+'.');return false;}
    if(!result.failed.length&&workOrders.length)
        log(ns, `INFO: Assigned ${workOrders.length}/${Object.keys(dictMembers).length} gang member tasks (${workOrders.map(o => o.task).filter((v, i, self) => self.indexOf(v) === i).join(", ")})`)
    else if(result.failed.length)
        log(ns, `ERROR: Failed to set member task of one or more members: ` + JSON.stringify(result.failed), false, 'error');
    return result.assigned>0;
}

/** @param {NS} ns
 * @param {GangGenInfo} myGangInfo
 * Logic to assign tasks that maximize rep gain rate without wanted gain getting out of control **/
async function optimizeGangCrime(ns, myGangInfo) {
    let statAnchor=null;
    const supportTasks={};
    const protectedTaskFor=name=>memberProtectedTask(name)||supportTasks[name]||(statAnchor?.name===name?statAnchor.task:null);
    const dictMembers = await getGangInfoDict(ns, myGangMembers, 'getMemberInformation');
    // Tolerate wanted growth budgeted for the proposed plan's respect rate and post-plan penalty.
    let wantedGainTolerance=gangWantedTolerance(myGangInfo,wantedPenaltyThreshold);
    let optStat=await updateGrowthFocus(ns,myGangInfo,dictMembers);
    if(typeof zeroGangSoftcap!=='undefined'&&zeroGangSoftcap){
        const planned=planGangSoftcapZeroAssignments({members:dictMembers,taskStats:allTaskStats,taskNames:allTaskNames,project:projectGangMember});
        trainingPlans={};trainingForecasts={};trainingEpisodes={};ascensionRecoveries={};trainingReference=[];wantedPreparation=null;
        growthFocus='respect';optStat='respect';purchaseFocusQuote=null;purchaseFocusContext=null;incomeEscape=null;
        let changed=false;
        if(planned.task)for(const name of myGangMembers){
            if(options.manualTasks?.[name])continue;
            const task=planned.assignments[name]||planned.task;
            if(assignedTasks[name]!==task){assignedTasks[name]=task;changed=true;}
        }
        if(changed)await updateMemberActivities(ns,dictMembers);
        return;
    }
    refreshForecastWantedLimits(dictMembers,myGangInfo);
    await refreshTrainingPlans(ns,dictMembers,myGangInfo);
    // Before the twelve-member roster, keep one low-respect member training as a bounded power
    // anchor. The rest of the crew stays on respect, so recruitment is not deliberately stalled.
    if(options['pre-roster-training']!==false&&!options['no-training']&&!options['disable-adaptive-growth']&&
       options['power-focus']!==false&&options['training-first']!==false&&!options['money-focus']&&!options['reputation-focus']&&
       !gangMoneyAllowed(myGangInfo)&&myGangMembers.length<12&&myGangMembers.length>=8){
        const trainee=Object.values(dictMembers)
            .filter(m=>!options.manualTasks?.[m.name]&&!memberRecoveryProtected(m.name)&&!activeWantedPreparation(m.name)&&!supportTasks[m.name])
            .sort((a,b)=>(a.earnedRespect??0)-(b.earnedRespect??0)||a.name.localeCompare(b.name))[0];
        if(trainee){
            const task=gangTrainingTaskName(isHackGang?'Train Hacking':'Train Combat',isHackGang);
            supportTasks[trainee.name]=task;trainingPlans[trainee.name]=true;
            trainingForecasts[trainee.name]={train:true,window:0,trainingTask:task,reason:'Bounded pre-roster power anchor'};
            if(optimizeGangCrime.preRosterSignature!==trainee.name){optimizeGangCrime.preRosterSignature=trainee.name;ns.print('INFO: Pre-roster power trainee: '+trainee.name+' → '+task+'; other members retain respect work.');}
        }
    }
    // Pre-compute how every gang member will perform at every task
    let memberTaskRates = Object.fromEntries(Object.values(dictMembers).map(m => [m.name, allTaskNames.map(taskName => ({
        name: taskName,
        respect: computeRepGains(myGangInfo, taskName, m),
        money: calculateMoneyGains(myGangInfo, taskName, m),
        wanted: computeWantedGains(myGangInfo, taskName, m),
    })).filter(task => task.wanted <= 0 || task.money > 0 || task.respect > 0)])); // Completely remove tasks that offer no gains, but would generate wanted levels
    if (ns.fileExists('Formulas.exe', 'home')) try {
        memberTaskRates = await getNsDataThroughFile(ns,
            '(() => { const [g,members,tasks]=ns.args.map(JSON.parse); return Object.fromEntries(Object.values(members).map(m=>[m.name,Object.values(tasks).map(t=>({name:t.name,respect:ns.formulas.gang.respectGain(g,m,t),money:ns.formulas.gang.moneyGain(g,m,t),wanted:ns.formulas.gang.wantedLevelGain(g,m,t)})).filter(t=>t.wanted<=0||t.money>0||t.respect>0)])); })()',
            '/Temp/gang-formula-rates.txt', [JSON.stringify(myGangInfo),JSON.stringify(dictMembers),JSON.stringify(allTaskStats)]);
    } catch { /* Built-in source-based formulas remain available without Formulas.exe. */ }
    if(optStat==='stats'){
        for(const [name,rates]of Object.entries(memberTaskRates))for(const rate of rates)rate.stats=gangStatTaskRate(dictMembers[name],allTaskStats[rate.name],projectGangMember);
        statAnchor=gangMoneyAllowed(myGangInfo)?gangStatFundingAnchor(memberTaskRates,myGangMembers.filter(n=>protectedTaskFor(n)),wantedGainTolerance):gangStatReputationAnchor(memberTaskRates,myGangMembers.filter(n=>protectedTaskFor(n)),wantedGainTolerance);
        if(!gangMoneyAllowed(myGangInfo)){
            const support=gangStatSupportCrew(memberTaskRates,myGangInfo,myGangMembers.filter(memberRecoveryProtected),wantedGainTolerance,wantedPenaltyThreshold);
            if(support){
                statAnchor=null;Object.assign(supportTasks,support.assignments);
                for(const name of Object.keys(supportTasks)){
                    trainingPlans[name]=false;delete trainingEpisodes[name];
                    trainingReference=trainingReference.filter(p=>p.name!==name);
                }
                await saveGangTraining(ns);
                const signature=JSON.stringify(supportTasks);
                if(optimizeGangCrime.supportSignature!==signature)ns.print('INFO: Training support crew: '+Object.entries(supportTasks).map(([n,t])=>n+' → '+t).join(', ')+'.');
                optimizeGangCrime.supportSignature=signature;
            }
        }
    }
    if(!gangMoneyAllowed(myGangInfo)){
        if(incomeFunding?.early?.reviewed&&optStat!=='stats')for(const [name,rates]of Object.entries(memberTaskRates))for(const rate of rates)rate.stats=gangStatTaskRate(dictMembers[name],allTaskStats[rate.name],projectGangMember);
        const protectedNames=myGangMembers.filter(n=>memberRecoveryProtected(n)||options.manualTasks?.[n]||supportTasks[n]||statAnchor?.name===n);
        const cashWorker=gangEarlyFundingAnchor(memberTaskRates,incomeFunding,protectedNames,Date.now(),Object.fromEntries(myGangMembers.map(n=>[n,protectedTaskFor(n)||assignedTasks[n]])),{bonusSeconds:growthHorizon.bonusSeconds??0,fractions:gangWarfareWorkFractions(dictMembers,gangWarfareContext(myGangInfo,lastOtherGangInfo?.gangs?lastOtherGangInfo:gangRivalsSnapshot,gangWarfareThreshold(),Date.now(),{detected:territoryTickDetected,paddingMs:territoryTickWaitPadding,intervalMs:updateInterval,restoreMs:postTickRestoreMs,periodMs:territoryTickTime}),myGangMembers.filter(memberRecoveryProtected))});
        if(cashWorker){
            supportTasks[cashWorker.name]=cashWorker.task;
            trainingPlans[cashWorker.name]=false;delete trainingEpisodes[cashWorker.name];
            trainingReference=trainingReference.filter(p=>p.name!==cashWorker.name);
            await saveGangTraining(ns);
        }
        optimizeGangCrime.earlyFunding=cashWorker?{name:cashWorker.name,task:cashWorker.task,gap:cashWorker.gap,incomeGain:cashWorker.incomeGain,afterSeconds:cashWorker.afterSeconds,respectLoss:cashWorker.respectLoss,statLoss:cashWorker.statLoss}:null;
        const signature=cashWorker?cashWorker.name+':'+cashWorker.task:'none';
        if(optimizeGangCrime.fundingSignature!==signature){ns.print?.('INFO: Early gang funding: '+(cashWorker?cashWorker.name+' -> '+cashWorker.task+' for a concrete cash shortfall.':'No cash worker needed or safely available.'));optimizeGangCrime.fundingSignature=signature;}
    }
    // Reprice the focus choice using native Formulas rates when available.
    if(purchaseFocusContext){
        purchaseFocusContext.locked=myGangMembers.filter(n=>protectedTaskFor(n));
        if(purchaseFocusContext.workFractions){
            purchaseFocusContext.workFractions=gangWarfareWorkFractions(dictMembers,purchaseFocusContext.warfare,purchaseFocusContext.locked);
            try{purchaseFocusContext.bonusSeconds=Math.max(0,ns.gang.getBonusTime()/1000-2);}catch{purchaseFocusContext.bonusSeconds=0;}
        }
        purchaseFocusContext.assignments=Object.fromEntries(myGangMembers.map(n=>[n,protectedTaskFor(n)||assignedTasks[n]]));
        purchaseFocusQuote=gangPurchaseFocus({...purchaseFocusContext,rates:memberTaskRates,previous:purchaseFocusQuote});
        if(purchaseFocusQuote&&optStat!=='stats')growthFocus=optStat=purchaseFocusQuote.focus;
    }
    // Forecasts and the actual wanted-constrained planner share one objective.
    const objectiveWeight=(purchaseFocusQuote?.weight??gangObjectiveWeight(purchaseGoal));
    for(const [name,rates] of Object.entries(memberTaskRates)){
        rates.forEach(rate=>rate[optStat]=gangObjectiveValue(rate,optStat,objectiveWeight));
        rates.sort((a,b)=>b[optStat]-a[optStat]);
    }
    //ns.print(memberTaskRates);

    // Run "the algorithm"
    const start = Date.now(); // Time the algorithms
    let bestTaskAssignments = null;
    const plannedSignatures=new Set();
    for(let pass=0;pass<3;pass++){
        bestTaskAssignments=null;
        let bestWanted = myGangInfo.wantedLevelGainRate;
        let bestTotalGain = myGangInfo.wantedLevelGainRate > wantedGainTolerance ? 0 : // Forget our past achievements, we're gaining wanted levels too fast right now
            optStat == "respect" ? myGangInfo.respectGainRate : optStat == 'money' ? myGangInfo.moneyGainRate :
                gangObjectiveValue({money:myGangInfo.moneyGainRate,respect:myGangInfo.respectGainRate},optStat,objectiveWeight); // Compare the same objective used for proposed tasks.
        if(purchaseFocusQuote&&optStat!=='stats'){
            const candidate=Object.fromEntries(myGangMembers.map(name=>[name,memberTaskRates[name]?.find(t=>t.name===purchaseFocusQuote.assignments[name]?.name)]));
            if(Object.values(candidate).every(Boolean)){
                const totals=gangTaskTotals(candidate),value=Object.values(candidate).reduce((sum,t)=>sum+t[optStat],0);
                if(betterGangPlan(totals.wanted,value,bestWanted,bestTotalGain,wantedGainTolerance))
                    [bestTaskAssignments,bestTotalGain,bestWanted]=[candidate,value,totals.wanted];
            }
        }
        const crewPlan=planGangWantedCrew(memberTaskRates,Object.fromEntries(myGangMembers.map(m=>[m,protectedTaskFor(m)||assignedTasks[m]])),wantedGainTolerance,optStat,myGangMembers.filter(m=>protectedTaskFor(m)));
        if(crewPlan&&betterGangPlan(crewPlan.wanted,crewPlan.value,bestWanted,bestTotalGain,wantedGainTolerance))
            [bestTaskAssignments,bestTotalGain,bestWanted]=[crewPlan.assignments,crewPlan.value,crewPlan.wanted];
        for (let shuffle = 0; shuffle < 100; shuffle++) { // We can discover more optimal results by greedy-optimizing gang members in a different order. Try a few.
            let proposedTasks = {}, totalWanted = 0, totalGain = 0;
            shuffleArray(myGangMembers.slice()).forEach((member, index) => {
                const taskRates = memberTaskRates[member];
                // "Greedy" optimize one member at a time, but as we near the end of the list, we can no longer expect future members to make for wanted increases
                const sustainableTasks = (index < myGangMembers.length - 2) ? taskRates : taskRates.filter(c => (totalWanted + c.wanted) <= wantedGainTolerance);
                // Find the crime with the best gain (If we can't generate value for any tasks, then we should only be training)
                const protectedTask=protectedTaskFor(member);
                const bestTask = protectedTask ? taskRates.find(t=>t.name===protectedTask) : taskRates[0][optStat] == 0 ?
                    taskRates.find(t => t.name === gangTrainingTaskName(assignedTasks[member],isHackGang)) :
                    (totalWanted > wantedGainTolerance || sustainableTasks.length == 0) ? taskRates.find(t => t.name === strWantedReduction) : sustainableTasks[0];
                [proposedTasks[member], totalWanted, totalGain] = [bestTask, totalWanted + bestTask.wanted, totalGain + bestTask[optStat]];
            });
            // Compare both recovery paths. A ratio-only greedy repair can overshoot and sacrifice too much production.
            const trainingMembers=myGangMembers.filter(m=>protectedTaskFor(m));
            for(const selectDowngrade of [nextWantedDowngrade,largestWantedDowngrade]) {
                const candidateTasks={...proposedTasks};
                let candidateWanted=totalWanted,candidateGain=totalGain;
                for(let steps=0;candidateWanted>wantedGainTolerance&&steps<myGangMembers.length*allTaskNames.length;steps++) {
                    const change=selectDowngrade(candidateTasks,memberTaskRates,trainingMembers,optStat);
                    if(!change)break;
                    const old=candidateTasks[change.name],next=change.task;
                    candidateWanted+=next.wanted-old.wanted;candidateGain+=next[optStat]-old[optStat];candidateTasks[change.name]=next;
                }
                if(betterGangPlan(candidateWanted,candidateGain,bestWanted,bestTotalGain,wantedGainTolerance))
                    [bestTaskAssignments,bestTotalGain,bestWanted]=[candidateTasks,candidateGain,candidateWanted];
            }
        }
        if(bestTaskAssignments) {
            const trainingMembers=myGangMembers.filter(m=>protectedTaskFor(m));
            bestTaskAssignments=improveGangPlan(bestTaskAssignments,memberTaskRates,optStat,wantedGainTolerance,trainingMembers);
        }
        if(!bestTaskAssignments)break;
        const plannedRespect=gangTaskTotals(bestTaskAssignments).respect;
        const signature=myGangMembers.map(name=>name+':'+(bestTaskAssignments[name]?.name||'')).join('|');
        if(plannedSignatures.has(signature))break;
        plannedSignatures.add(signature);
        if(pass===2||!Number.isFinite(plannedRespect))break;
        const nextTolerance=gangWantedTolerance(myGangInfo,wantedPenaltyThreshold,Math.max(0,plannedRespect));
        if(!Number.isFinite(nextTolerance)||Math.abs(nextTolerance-wantedGainTolerance)<=1e-12)break;
        wantedGainTolerance=nextTolerance;
    }
    // A large wanted backlog suppresses respect, power and ascension progress.
    // Put every unprotected member on the best wanted-reduction task until the
    // backlog is back inside the configured penalty band.
    const wantedRatio=myGangInfo.wantedLevel/(Math.max(0,myGangInfo.respect)+Math.max(0,myGangInfo.wantedLevel));
    const wantedEmergencyThreshold=Math.max(.1,wantedPenaltyThreshold*3);
    if(Number.isFinite(wantedRatio)&&wantedRatio>wantedEmergencyThreshold&&myGangInfo.wantedLevel>1.25){
        const forced={};
        for(const name of myGangMembers){
            const protectedName=protectedTaskFor(name),rows=memberTaskRates[name]||[];
            const task=protectedName?rows.find(t=>t.name===protectedName):
                rows.find(t=>t.name===strWantedReduction)||rows.filter(t=>Number.isFinite(t.wanted)&&t.wanted<0).sort((a,b)=>a.wanted-b.wanted)[0];
            if(task)forced[name]=task;
        }
        if(Object.keys(forced).length===myGangMembers.length){
            bestTaskAssignments=forced;
            if(Date.now()-lastWantedEmergencyLog>=30000){
                lastWantedEmergencyLog=Date.now();
                log(ns,`INFO: Wanted emergency ${(wantedRatio*100).toFixed(1)}%; assigning all unprotected members to wanted reduction.`,false,'warning');
            }
        }
    }
    // Linear-objective improvements can trade away the limiting resource. Keep
    // the selected feasible plan if the final allocation delays joint readiness.
    if(purchaseFocusQuote&&purchaseFocusContext&&optStat!=='stats'){
        const current=Object.fromEntries(myGangMembers.map(n=>[n,memberTaskRates[n]?.find(t=>t.name===assignedTasks[n])||memberTaskRates[n]?.find(t=>t.name===dictMembers[n]?.task)]));
        const basis=bestTaskAssignments||(Object.values(current).every(Boolean)?current:null);
        const totals=basis?gangTaskTotals(basis):{money:0,respect:0,wanted:Infinity},c=purchaseFocusContext;
        const eta=gangPurchasePlanTiming(c,basis||{})?.etaSeconds??Infinity;
        const selected=Object.fromEntries(myGangMembers.map(n=>[n,memberTaskRates[n]?.find(t=>t.name===purchaseFocusQuote.assignments[n]?.name)]));
        if((eta>purchaseFocusQuote.etaSeconds||totals.wanted>wantedGainTolerance)&&Object.values(selected).every(Boolean)&&gangTaskTotals(selected).wanted<=wantedGainTolerance)
            bestTaskAssignments=selected;
    }
    const elapsed = Date.now() - start;
    // Determine whether any changes need to be made
    if (bestTaskAssignments != null && myGangMembers.some(m => assignedTasks[m] !== bestTaskAssignments[m].name)) {
        myGangMembers.forEach(m => assignedTasks[m] = bestTaskAssignments[m].name); // Update work orders for all members
        const oldGangInfo = myGangInfo;
        myGangInfo={...oldGangInfo,updateObserved:false,assignmentsVerified:false};
        await updateMemberActivities(ns, dictMembers);
        const {wanted:optWanted,respect:optRespect,money:optMoney} = gangTaskTotals(bestTaskAssignments);
        if (optWanted != oldGangInfo.wantedLevelGainRate || optRespect != oldGangInfo.respectGainRate || optMoney != oldGangInfo.moneyGainRate)
            myGangInfo = await waitForGameUpdate(ns, oldGangInfo,Object.fromEntries(Object.entries(bestTaskAssignments).map(([name,t])=>[name,t.name])));
        log(ns, `${myGangInfo.updateObserved===true?'SUCCESS: Optimized':'INFO: Planned'} gang member crimes for ${optStat} with wanted gain tolerance ${wantedGainTolerance.toPrecision(2)} (${elapsed} ms). ` +
            `Wanted: ${oldGangInfo.wantedLevelGainRate.toPrecision(3)} -> ${myGangInfo.wantedLevelGainRate.toPrecision(3)}, ` +
            `Rep: ${formatNumberShort(oldGangInfo.respectGainRate)} -> ${formatNumberShort(myGangInfo.respectGainRate)}, Money: ${formatMoney(oldGangInfo.moneyGainRate)} -> ${formatMoney(myGangInfo.moneyGainRate)}`);
        // Compare native adjusted wanted with adjusted wanted, rather than raw task totals.
        const expectedWanted=myGangInfo.updateObserved===true?gangReportedWantedRate(optWanted,
            Object.values(bestTaskAssignments).filter(t=>allTaskStats[t.name]?.baseWanted<0).length,myGangInfo.wantedLevel,myGangInfo.updateCycles):null;
        if (myGangInfo.updateObserved===true&&((expectedWanted!==null&&Math.abs(myGangInfo.wantedLevelGainRate - expectedWanted) / Math.max(1e-9,Math.abs(expectedWanted)) > 0.01) || (Math.abs(myGangInfo.respectGainRate - optRespect) / Math.max(1e-9,Math.abs(optRespect)) > 0.01) || (Math.abs(myGangInfo.moneyGainRate - optMoney) / Math.max(1e-9,Math.abs(optMoney)) > 0.01)))
            log(ns, `WARNING: Calculated new rates would be Rep:${formatNumberShort(optRespect)} Wanted: ${expectedWanted===null?'unverified (floor or batch unavailable)':expectedWanted.toPrecision(3)} Money: ${formatMoney(optMoney)}` +
                `but they are Rep:${formatNumberShort(myGangInfo.respectGainRate)} Wanted: ${myGangInfo.wantedLevelGainRate.toPrecision(3)} Money: ${formatMoney(myGangInfo.moneyGainRate)}`, false, 'warning');
    } else
        log(ns, `INFO: Determined all ${myGangMembers.length} gang member assignments need no improvement in this pass for ${optStat} with wanted gain tolerance ${wantedGainTolerance.toPrecision(2)} (${elapsed} ms).`);
    // Fail-safe: Recover using the least costly members if observed wanted exceeds the plan.
    if (myGangInfo.updateObserved!==false&&myGangInfo.wantedLevelGainRate > wantedGainTolerance&&myGangInfo.wantedLevel>1.25) await fixWantedGainRate(ns, myGangInfo, wantedGainTolerance, memberTaskRates, optStat);
}

/** @param {NS} ns
 * Logic to reduce crime tiers when we're generating a wanted level **/
async function fixWantedGainRate(ns, myGangInfo, wantedGainTolerance = 0, rates = {}, focus = "respect") {
    let lastWantedLevelGainRate = myGangInfo.wantedLevelGainRate;
    log(ns, `WARNING: Generating wanted levels (${lastWantedLevelGainRate.toPrecision(3)}/sec > ${wantedGainTolerance.toPrecision(3)}/sec), assigning the least costly members to wanted reduction...`, false, 'warning');
    for (const member of wantedRecoveryOrder(myGangMembers,assignedTasks,rates,strWantedReduction,focus)) {
        if(memberProtectedTask(member))continue;
        if (assignedTasks[member] === strWantedReduction) continue; // This member isn't doing crime, so they aren't contributing to wanted
        assignedTasks[member] = strWantedReduction;
        await updateMemberActivities(ns);
        const wantedLevelGainRate = (myGangInfo = await waitForGameUpdate(ns, myGangInfo)).wantedLevelGainRate;
        if(myGangInfo.updateObserved===false)return; // Do not repair additional members using unverified rates.
        if (wantedLevelGainRate <= wantedGainTolerance) return;
        if (lastWantedLevelGainRate == wantedLevelGainRate)
            log(ns, `Warning: Attempt to rollback crime of ${member} to ${assignedTasks[member]} resulted in no change in wanted level gain rate ` +
                `(${lastWantedLevelGainRate.toPrecision(3)})`, false, 'warning');
        lastWantedLevelGainRate=wantedLevelGainRate;
    }
}

/** @param {NS} ns
 * Recruit new members if available **/
async function recruitAvailableMembers(ns) {
    for(let slots=0;slots<12&&myGangMembers.length<12;slots++) {
        if(!gangMutationAllowed(ns,ns.pid))return;
        if(!await getNsDataThroughFile(ns,'ns.gang.canRecruitMember()'))return;
        if(!await doRecruitMember(ns))return;
    }
}

async function doRecruitMember(ns) {
    let i = 0, newMemberName;
    do { newMemberName = `Thug ${++i}`; } while (myGangMembers.includes(newMemberName) || myGangMembers.includes(newMemberName + " Understudy"));
    if (i < myGangMembers.length) newMemberName += " Understudy"; // Pay our respects to the deceased
    if (await getNsDataThroughFile(ns, `(${gangMutationAllowed.toString()})(ns,ns.args[1]) && ns.gang.canRecruitMember() && (() => {if(!ns.gang.recruitMember(ns.args[0]))return false;ns.gang.setMemberTask(ns.args[0],ns.args[2]);return true;})()`, '/Temp/gang-recruit-member.txt', [newMemberName,ns.pid,'Train '+(isHackGang?'Hacking':'Combat')])) {
        myGangMembers.push(newMemberName);
        assignedTasks[newMemberName] = "Train " + (isHackGang ? "Hacking" : "Combat");
        lastMemberReset[newMemberName] = Date.now();
        await saveGangTraining(ns);
        log(ns, `SUCCESS: Recruited a new gang member "${newMemberName}"!`, false, 'success');
        return true;
    } else {
        log(ns, `ERROR: Failed to recruit a new gang member "${newMemberName}"!`, false, 'error');
        return false;
    }
}

/** @param {NS} ns
 * Check if any members are deemed worth ascending to increase a stat multiplier **/
async function tryAscendMembers(ns, gangInfo,trainingLocks=trainingEpisodes) {
    if(typeof zeroGangSoftcap!=='undefined'&&zeroGangSoftcap){ascensionDiagnostics={passAt:Date.now(),reason:'Softcap zero: ascensions disabled'};expectedAscensions={};plannedAscensions=new Set();return;}
    ascensionDiagnostics={passAt:Date.now(),reason:'No eligible candidates'};expectedAscensions={};
    if(activeWantedPreparation()){ascensionDiagnostics={reason:'Wanted preparation in progress'};return;}
    const dictAscensionResults=await getGangInfoDict(ns,myGangMembers,'getAscensionResult');
    const eligibilityMembers=options['disable-adaptive-growth']?null:await getGangInfoDict(ns,myGangMembers,'getMemberInformation');
    let recoveryMeasurements;try{recoveryMeasurements=JSON.parse(ns.read('tasks/gang-measurements.json'));if(recoveryMeasurements.nodeReset!==resetInfo.lastNodeReset||recoveryMeasurements.augReset!==resetInfo.lastAugReset)recoveryMeasurements=null;}catch{}
    const aggression=aggressiveAscensionGate({enabled:options['aggressive-ascensions']===true,gang:gangInfo,members:eligibilityMembers,recoveries:ascensionRecoveries,measurements:recoveryMeasurements});
    if(options['aggressive-ascensions']===true&&aggression.limit===0||options['aggressive-ascensions']===true&&!aggression.active&&aggression.limit>0){ascensionDiagnostics={passAt:Date.now(),reason:aggression.reason,aggression};return;}
    const powerContext=gangWarfareContext(gangInfo,lastOtherGangInfo?.gangs?lastOtherGangInfo:gangRivalsSnapshot,gangWarfareThreshold(),Date.now(),{detected:territoryTickDetected,paddingMs:territoryTickWaitPadding,intervalMs:updateInterval,restoreMs:postTickRestoreMs,periodMs:territoryTickTime,powerFocusEnabled:!options['disable-adaptive-growth']&&(options['power-focus']||!options['money-focus']),powerPriority:options['power-focus']===true,trainingFirst:gangTrainingFirst(),incomeFunding});
    const crimeStats=eligibilityMembers?gangAscensionTaskWeights(eligibilityMembers,dictAscensionResults,allTaskStats,(m,task)=>memberBestValue(m,gangInfo,null,task),importantStats):importantStats;
    const ascensionStats=gangPowerAscensionWeights(eligibilityMembers||{},crimeStats,!options['disable-adaptive-growth']&&powerContext.powerFocus);
    const firstAscension=!!eligibilityMembers&&Object.values(eligibilityMembers).every(m=>['hack','str','def','dex','agi','cha'].every(k=>Number(m[k+'_asc_mult']??1)<=1+1e-9));
    const ascendBase=firstAscension?Math.min(options['ascend-multi-threshold'],1.001):options['ascend-multi-threshold'];
    const candidates=chooseGangAscensions(dictAscensionResults,gangInfo,myGangMembers,ascensionStats,
        ascendBase,options['ascend-multi-threshold-spacing'],options['disable-adaptive-growth']?1:12,!options['disable-adaptive-growth'],!options['disable-adaptive-growth'],options['ignore-ascension-respect-loss']===true).filter(c=>!options.manualTasks?.[c.name]);
    const plans=[];
    if(options['disable-adaptive-growth'])plans.push(...candidates.map(c=>({name:c.name,economics:null})));
    else if(candidates.length){
        const members=eligibilityMembers;
        const maxRecovering=Math.max(1,Math.floor(myGangMembers.length/6));
        const sampledAt=Date.now(),values=Object.fromEntries(Object.values(members).map(m=>[m.name,memberBestValue(m,gangInfo)]));
        const ascensions={},availability={},training=allTaskStats['Train '+(isHackGang?'Hacking':'Combat')];
        for(const candidate of candidates){
            const member=candidate.name,ascResult=dictAscensionResults[member],original=members[member];
            if(Date.now()-(lastMemberReset[member]||0)<2000)continue;
            const ready=gangAscensionAvailability({name:member,members,values,lastReset:lastMemberReset,episodes:trainingLocks,recoveries:ascensionRecoveries,
                now:sampledAt,maximumMs:options['min-training-ticks']*territoryTickTime,allowConcurrent:true,maxRecovering});
            availability[member]=ready;if(!ready.allowed)continue;
            const retained={...original};
            const keep=Object.fromEntries(['hack','str','def','dex','agi','cha'].map(k=>[k,original.augmentations.reduce((m,a)=>m*(equipments.find(e=>e.name===a)?.stats[k]||1),1)]));
            for(const k of ['hack','str','def','dex','agi','cha']){retained[k+'_exp']=0;retained[k+'_mult']=keep[k];retained[k+'_asc_mult']=(original[k+'_asc_mult']||1)*(ascResult[k]||1);}
            ascensions[member]={member:retained,respectLoss:Math.max(0,ascResult.respect||0)};
        }
        ascensionComparisonQuotes=Object.fromEntries(Object.entries(ascensions).map(([name,quote])=>[name,{at:Date.now(),signature:developmentSignature(members[name]),quote}]));
        const context=purchaseTimingContext||purchaseFocusContext,goals=[];
        if(myGangMembers.length<12&&gangInfo.respectForNextRecruit>gangInfo.respect)
            goals.push({name:'recruit',resource:'respect',gangRespect:true,amount:gangInfo.respectForNextRecruit-gangInfo.respect});
        if(context){
            const cash=Math.max(0,context.goal.cost-context.money),rep=Math.max(0,context.goal.rep-context.factionRep);
            if(gangMoneyAllowed(gangInfo)&&cash>0)goals.push({name:'augmentationCash',group:'augmentation',resource:'money',amount:cash});
            if(rep>0&&context.respectToRep>0)goals.push({name:'augmentationReputation',group:'augmentation',resource:'respect',amount:rep/context.respectToRep});
        }
        const cashAtQuote=context||incomeFunding?.deprioritize?ns.getServerMoneyAvailable('home'):null;
        const warfare=gangWarfareContext(gangInfo,lastOtherGangInfo?.gangs?lastOtherGangInfo:gangRivalsSnapshot,gangWarfareThreshold(),Date.now(),{detected:territoryTickDetected,paddingMs:territoryTickWaitPadding,intervalMs:updateInterval,restoreMs:postTickRestoreMs,periodMs:territoryTickTime,powerFocusEnabled:!options['disable-adaptive-growth']&&(options['power-focus']||!options['money-focus']),powerPriority:options['power-focus']===true,trainingFirst:gangTrainingFirst(),incomeFunding});
        const committedTraining=gangCommittedTraining({...trainingLocks,...ascensionRecoveries},members,lastMemberReset,sampledAt);
        const recoveryUntil=Object.fromEntries(Object.entries(ascensionRecoveries).filter(([,r])=>r.until>sampledAt).map(([n,r])=>[n,(r.until-sampledAt)/1000]));
        const recoveryTasks=Object.fromEntries(Object.entries(ascensionRecoveries).map(([n,r])=>[n,r.task]));
        const installImminent=growthHorizon.installPending===true||(Number.isFinite(growthHorizon.installSeconds)&&growthHorizon.installSeconds>=0&&growthHorizon.installSeconds<=120);
        const firstAvailable=firstAscension&&Object.keys(ascensions).length>0&&!installImminent;
        const crew=firstAvailable?{plans:[],deferred:[],diagnostics:{model:'first-ascension',simulations:0},forecasts:{},waitingForecasts:{},trainingAlternatives:{},nextOffset:ascensionValuationCursor}:Object.keys(ascensions).length?forecastGangCrewAscensions({members,gang:gangInfo,training,isHackGang,tasks:allTaskStats,assignments:assignedTasks,fixedTasks:options.manualTasks||{},
            evaluate:(m,g,task)=>memberBestValue(m,g,null,task),names:Object.keys(ascensions),ascensions,goals,warfare,committedTraining,recoveryUntil,recoveryTasks,mixedTraining:options['power-focus']===true,repeatAscensions:options['power-focus']===true,aggressiveAscensions:aggression.active,referenceTraining:trainingReference,developmentCycles:!options['no-training'],wantedPreparation:true,trainingOptions:['Train Combat','Train Hacking','Train Charisma'],
            economicReview:true,ignoreRespectLoss:options['ignore-ascension-respect-loss']===true,otherCashRate:context?.otherCashRate||0,horizonSeconds:growthHorizon.seconds,bonusSeconds:growthHorizon.bonusSeconds,installSeconds:growthHorizon.installSeconds??null,installPending:growthHorizon.installPending===true,
            windows:options['no-training']?[2,20,60,120,200,300].filter(seconds=>seconds<=options['min-training-ticks']*territoryTickTime/1000):[2,5,10,20,60,120,200,300],
            ascensionEligible:(m,state,reset)=>chooseGangAscensions({[m.name]:reset.result},state,myGangMembers,ascensionStats,
                ascendBase,options['ascend-multi-threshold-spacing'],12,true,true,options['ignore-ascension-respect-loss']===true).some(candidate=>candidate.name===m.name),
            waitWindows:[20,60,120],maxPlanningMs:aggression.active?200:150,maxSimulations:aggression.active?90:60,valuationOffset:ascensionValuationCursor}):{plans:[],diagnostics:{simulations:0},nextOffset:ascensionValuationCursor};
        ascensionValuationCursor=crew.nextOffset;ascensionDiagnostics={passAt:sampledAt,...crew.diagnostics,aggression,recoveryCap:{max:maxRecovering,active:Object.values(ascensionRecoveries||{}).filter(r=>r&&r.until>sampledAt).length},policy:{economicReview:true,minimumIntervalMs:2000,concurrentRecovery:true,maxRecovering,minimumMultiplier:ascendBase,firstAscension,respectLoss:options['ignore-ascension-respect-loss']?'ignored-by-request':'crew-forecast-with-wanted-and-recruitment-guards'},availability,forecasts:crew.forecasts,waitingForecasts:crew.waitingForecasts,trainingAlternatives:crew.trainingAlternatives,deferred:crew.deferred};
        if(firstAvailable&&!plans.length){
            const member=Object.keys(ascensions)[0],ascResult=dictAscensionResults[member],original=members[member];
            plans.push({name:member,economics:{economicReview:false,adaptive:true,model:'first-ascension',name:member,member:original,ascension:ascResult,gang:gangInfo,
                crewNames:myGangMembers.slice(),crewSnapshot:members,trainingSeconds:Math.max(1,options['min-training-ticks']*territoryTickTime/1000),trainingTask:gangTrainingTaskName(original.task,isHackGang),
                paybackSeconds:0,horizonSeconds:Math.max(20,growthHorizon.seconds),netGain:1,respectLoss:Math.max(0,ascResult.respect||0),expiresAt:Date.now()+5000,ownerPid:ns.pid,cashAtQuote,warfare}});
            ascensionDiagnostics.firstAscension=true;ascensionDiagnostics.reason='First ascension: immediate reset';
        }
        if(!plans.length&&!activeWantedPreparation()&&!installImminent){
            const highGainThreshold=Math.max(1.03,Number(options['ascend-multi-threshold'])+0.02);
            const member=Object.keys(ascensions).find(name=>importantStats.some(k=>Number(dictAscensionResults[name]?.[k])>=highGainThreshold));
            if(member){
                const ascResult=dictAscensionResults[member],original=members[member],ignoreEquipmentCost=options['ignore-ascension-equipment-cost']!==false;
                plans.push({name:member,economics:{economicReview:false,adaptive:true,model:'high-gain-bypass',name:member,member:original,ascension:ascResult,gang:gangInfo,
                    crewNames:myGangMembers.slice(),crewSnapshot:members,trainingSeconds:Math.max(1,options['min-training-ticks']*territoryTickTime/1000),trainingTask:gangTrainingTaskName(original.task,isHackGang),
                    paybackSeconds:0,horizonSeconds:Math.max(20,growthHorizon.seconds),netGain:1,respectLoss:Math.max(0,ascResult.respect||0),expiresAt:Date.now()+5000,ownerPid:ns.pid,cashAtQuote,warfare,
                    aggressive:false,ignoreReplacementCost:ignoreEquipmentCost,replacementCash:0,replacementEquipment:[],highGainThreshold}});
                ascensionDiagnostics.highGainBypass={member,threshold:highGainThreshold};
            }
        }
        const quotedAt=Date.now();
        for(const plan of crew.deferred||[])if(Number.isFinite(plan.waitSeconds)&&plan.waitSeconds>0&&plan.waitSeconds<=120&&Number.isFinite(plan.production))expectedAscensions[plan.name]={at:quotedAt,until:quotedAt+plan.waitSeconds*1000};
        let funding=null;
        if(aggression.active)funding=await getNsDataThroughFile(ns,'({cash:ns.getServerMoneyAvailable("home"),reserve:Math.max(0,Number(ns.read("reserve.txt"))||0),prices:Object.fromEntries(JSON.parse(ns.args[0]).map(n=>[n,ns.gang.getEquipmentCost(n)]))})','/Temp/gang-aggressive-funding.txt',[JSON.stringify([...new Set(Object.values(members).flatMap(m=>m.upgrades))])]);
        for(const plan of (aggression.active?[...crew.plans].sort((a,b)=>Number(b.powerObjective===true)-Number(a.powerObjective===true)||(b.powerSecondsSaved||0)/Math.max(1,b.paybackSeconds)-(a.powerSecondsSaved||0)/Math.max(1,a.paybackSeconds)||a.trainingSeconds-b.trainingSeconds):crew.plans)){
            const member=plan.name,ascResult=dictAscensionResults[member],original=members[member];
            const ignoreEquipmentCost=options['ignore-ascension-equipment-cost']!==false;
            const replacementCash=aggression.active&&!ignoreEquipmentCost?original.upgrades.reduce((sum,n)=>sum+(funding.prices[n]??Infinity),0):0;
            const committed=ignoreEquipmentCost?0:Object.values(ascensionRecoveries).reduce((sum,r)=>sum+(r.replacementCash||0),0);
            if(!ignoreEquipmentCost&&aggression.active&&(!Number.isFinite(replacementCash)||Math.min(funding.cash-Math.max(funding.reserve,Number(options['reserve'])||0),sharedGangAllowance(ns,funding.cash))<replacementCash+committed)){ascensionDiagnostics.reason='Aggressive replacement equipment not funded';continue;}
            const economics={...plan,aggressive:aggression.active,ignoreReplacementCost:ignoreEquipmentCost,replacementCash,replacementEquipment:ignoreEquipmentCost?[]:original.upgrades,aggressiveLimit:aggression.limit,ownerPid:ns.pid,adaptive:true,restoreEquipment:false,name:member,member:original,ascension:ascResult,
                gang:gangInfo,crewNames:myGangMembers.slice(),crewSnapshot:members,cashAtQuote,warfare,
                respectLoss:Math.max(0,ascResult.respect||0),expiresAt:sampledAt+5000};
            plans.push({name:member,economics});
        }
        if(!plans.length){
            const deniedReasons=Object.entries(availability||{}).filter(([,a])=>a?.allowed===false).map(([name,a])=>name+': '+a.reason);
            const forecastReasons=(crew.deferred||[]).map(p=>p.reason).filter(Boolean);
            const deferredReason=aggression.limit===0?('Aggressive measurement gate: '+aggression.reason):
                deniedReasons.length?deniedReasons.slice(0,4).join('; '):
                forecastReasons.length?forecastReasons.slice(0,3).join('; '):
                (candidates.length?'Forecast found no beneficial ascension':'No candidate above threshold');
            ascensionDiagnostics.deferredReason=deferredReason;
            if(deferredReason!==lastAscensionReason){lastAscensionReason=deferredReason;log(ns,'INFO: Ascension deferred: '+deferredReason,false,'info');}
            const cycle=crew.deferred?.filter(p=>!options.manualTasks?.[p.preparationMember]&&((p.preTrainingSeconds>0&&Number.isFinite(p.preTrainingSeconds)&&p.preTrainingSeconds<=120)||(p.preWantedSeconds>0&&Number.isFinite(p.preWantedSeconds)&&p.preWantedSeconds<=120&&myGangMembers.includes(p.preparationMember)))&&Number.isFinite(p.production))
                .sort((a,b)=>b.production-a.production)[0];
            if(cycle&&!Object.values(trainingLocks).some(e=>e.until>Date.now())&&!Object.values(ascensionRecoveries).some(e=>e.until>Date.now())){
                const at=Date.now(),until=at+(cycle.preWantedSeconds||cycle.preTrainingSeconds)*1000;
                if(cycle.preWantedSeconds){
                    wantedPreparation={member:cycle.preparationMember,target:cycle.name,resetAt:lastMemberReset[cycle.preparationMember]??0,startedAt:at,until,task:'Vigilante Justice'};
                    trainingEpisodes={};trainingReference=[];trainingPlans=Object.fromEntries(myGangMembers.map(n=>[n,false]));
                    for(const name of myGangMembers)assignedTasks[name]=name===cycle.preparationMember?'Vigilante Justice':members[name].task;
                    trainingForecasts=Object.fromEntries(myGangMembers.map(n=>[n,{train:false,window:0,reason:n===cycle.preparationMember?'Wanted reduction before ascension':'Productive work during wanted preparation'}]));
                }else{
                trainingEpisodes={[cycle.name]:{resetAt:lastMemberReset[cycle.name]??0,startedAt:at,until,workUntil:until,task:cycle.trainingTask,growthFirst:true,developmentCycle:true}};
                trainingPlans=Object.fromEntries(myGangMembers.map(n=>[n,n===cycle.name]));assignedTasks[cycle.name]=cycle.trainingTask;
                trainingForecasts=Object.fromEntries(myGangMembers.map(n=>[n,n===cycle.name?{train:true,window:cycle.preTrainingSeconds,trainingTask:cycle.trainingTask,model:'development-cycle',reason:'Training before ascension improves crew value'}:{train:false,window:0,reason:'Productive work during development cycle'}]));
                }
                await saveGangTraining(ns);
            }
        }
        plannedAscensions=new Set(plans.map(p=>p.name));
    }
    if(plans.some(p=>p.economics?.aggressive))await saveGangTraining(ns);
    for(let planIndex=0;planIndex<plans.length;planIndex++){
        const {name:member,economics}=plans[planIndex];
        const ascResult=dictAscensionResults[member];
        // Re-check with the threshold the planner screened with: during a first ascension that is 1.001 for every plan model.
        const workerBase=economics?gangAscensionRecheckBase(economics,ascendBase):options['ascend-multi-threshold'];
        let receipt;try{receipt=await getNsDataThroughFile(ns,`(${ascendGangMemberSafely.toString()})(ns,ns.args[0],JSON.parse(ns.args[2]),ns.args[3],ns.args[4],(${chooseGangAscensions.toString()}),ns=>(${gangMutationAllowed.toString()})(ns,ns.args[1]),JSON.parse(ns.args[5]),true,ns.args[6])`,
            '/Temp/gang-ascend-member.txt',[member,ns.pid,JSON.stringify(ascensionStats),workerBase,options['ascend-multi-threshold-spacing'],JSON.stringify(economics),options['ignore-ascension-respect-loss']===true]);}catch(error){receipt={success:false,reason:'worker-outcome-unknown',error:String(error?.message??error),at:Date.now()};}
            const attempt={name:member,at:Date.now(),success:receipt?.success===true,warfarePreserved:receipt?.warfarePreserved===true,reason:typeof receipt?.reason==='string'?receipt.reason:'invalid-worker-reply',...(receipt?.error?{error:String(receipt.error).slice(0,240)}:{})};
        (ascensionDiagnostics.nativeAttempts??=[]).push(attempt);
        await appendGangLedger(ns,attempt.success?{reset:resetInfo,at:attempt.at,ascended:member}:
            {reset:resetInfo,at:attempt.at,rejection:{name:member,reason:attempt.reason,model:economics?.model,base:workerBase,gain:gangAscensionGain(ascResult,ascensionStats,member),loss:ascResult?.respect}});
        if(receipt?.success===true){
            log(ns,`SUCCESS: Ascended member ${member}: ${importantStats.map(k=>k+' -> '+ascResult[k].toFixed(2)+'x').join(', ')}.`);
            delete trainingEpisodes[member];trainingReference=trainingReference.filter(p=>p.name!==member);trainingPlans[member]=true;wantedPreparation=null;delete expectedAscensions[member];
            lastMemberReset[member]=Date.now();assignedTasks[member]=gangTrainingTaskName(economics?.trainingTask,isHackGang);
            if(economics){const resetAt=lastMemberReset[member],until=resetAt+economics.trainingSeconds*1000;
                attempt.recovery={resetAt,until,expected:economics.recoveryStats,original:Object.fromEntries(['hack','str','def','dex','agi','cha'].map(k=>[k,economics.member[k]])),ascMults:Object.fromEntries(['hack','str','def','dex','agi','cha'].map(k=>[k,(economics.member[k+'_asc_mult']??1)*(ascResult[k]??1)])),augmentations:economics.member.augmentations};
                ascensionRecoveries[member]={replacementCash:economics.replacementCash||0,replacementEquipment:economics.replacementEquipment||[],expected:economics.recoveryStats,resetAt,startedAt:resetAt,until,workUntil:until,task:assignedTasks[member],...(economics.mixedTraining?{mixedTraining:true,trainingSchedule:economics.trainingSchedule}:{})};}
            plannedAscensions.delete(member); // Buying equipment after the reset cannot discard it in that reset.
            if(options['ignore-ascension-equipment-cost']!==false&&typeof ns.getPlayer==='function'&&typeof ns.gang?.getMemberInformation==='function'&&gangMutationAllowed(ns,ns.pid)){
                let cash=ns.getPlayer().money-Math.max(0,Number(ns.read('reserve.txt'))||0,Number(options.reserve)||0);
                if(cash>0){
                    const live=ns.gang.getMemberInformation(member);
                    const missing=equipments.filter(e=>!live.upgrades.includes(e.name)&&!live.augmentations.includes(e.name))
                        .map(e=>({name:e.name,cost:ns.gang.getEquipmentCost(e.name)}))
                        .filter(e=>Number.isFinite(e.cost)&&e.cost>0).sort((a,b)=>a.cost-b.cost);
                    let bought=0;
                    for(const item of missing){if(item.cost>cash)break;if(ns.gang.purchaseEquipment(member,item.name)){cash-=item.cost;bought++;}}
                    if(bought)log(ns,`Rebuilt ${bought} equipment/augmentation item(s) for ${member} after ascension.`);
                }
            }
            await saveGangTraining(ns);
            if(planIndex+1<plans.length){
                const freshMembers=await getGangInfoDict(ns,myGangMembers,'getMemberInformation');
                const freshGang=await getNsDataThroughFile(ns,'ns.gang.getGangInformation()');
                for(let next=planIndex+1;next<plans.length;next++){
                    const quote=plans[next].economics;
                    if(!quote)continue;
                    quote.crewSnapshot=freshMembers;
                    quote.gang=freshGang;
                    quote.cashAtQuote=null;
                    quote.expiresAt=Date.now()+5000;
                    if(freshMembers[plans[next].name])quote.member=freshMembers[plans[next].name];
                }
            }
        }
    }
}

/** @param {NS} ns
 * @param {{[gangMember: string]: GangMemberInfo;}} dictMembers
 * Upgrade any missing equipment / augmentations of members if we have the budget for it **/
async function tryUpgradeMembers(ns, dictMembers) {
    if(typeof zeroGangSoftcap!=='undefined'&&zeroGangSoftcap){
        equipmentDiagnostics={mode:'softcap-zero',disabled:true};equipmentOpportunity=null;equipmentFundingQuote=null;
        const at=Date.now();
        await ns.write('tasks/gang-equipment-priority.json',JSON.stringify({schemaVersion:1,enabled:false,at,ownerPid:ns.pid,nodeReset:resetInfo.lastNodeReset,augReset:resetInfo.lastAugReset,reason:'softcap-zero'}),'w');
        await ns.write('tasks/gang-growth.json',JSON.stringify({schemaVersion:2,at,pid:ns.pid,nodeReset:resetInfo.lastNodeReset,augReset:resetInfo.lastAugReset,powerPriority:false,powerFocus:false,softcapZero:true,incomePersistence:null,incomeContribution:null,incomeFunding:null,equipmentFundingQuote:null,equipmentOpportunity:null,equipmentDiagnostics,horizon:growthHorizon,expectedAscensions:{},wantedPreparation:null,ascension:ascensionDiagnostics?{at:ascensionDiagnostics.passAt,skipped:ascensionDiagnostics.skipped??null,reason:ascensionDiagnostics.reason??null}:{skipped:'not-evaluated'},recruitmentSprint:false}),'w');
        return;
    }
    if(growthHorizon.seconds<=20&&!options['disable-adaptive-growth']&&!options['prioritize-all-equipment'])return;
    // Update equipment costs to take into account discounts
    const dictEquipmentCosts = await getGangInfoDict(ns, equipments.map(e => e.name), 'getEquipmentCost');
    equipments.forEach(e => e.cost = dictEquipmentCosts[e.name])
    // Upgrade members, spending no more than x% of our money per tick (and respecting the global reseve)
    const purchaseOrder = [];
    const playerData = await getNsDataThroughFile(ns, 'ns.getPlayer()');
    const reserve = Math.max(0, Number(options["reserve"])||0, Number(ns.read("reserve.txt"))||0);
    const homeMoney = Math.max(0, playerData.money - reserve);
    if(options['prioritize-all-equipment']){
        const collection=planGangEquipmentCollection(dictMembers,equipments,{cash:homeMoney,equipmentFraction:options['equipment-budget']??.99,augmentationFraction:options['augmentations-budget']??.99,
            skipTransient:myGangMembers.filter(name=>plannedAscensions.has(name)||expectedAscensionAt(name)!==null&&expectedAscensionAt(name)-Date.now()<=30000)});
        const report={schemaVersion:1,enabled:true,at:Date.now(),ownerPid:ns.pid,nodeReset:resetInfo.lastNodeReset,augReset:resetInfo.lastAugReset,...collection};
        await ns.write('tasks/gang-equipment-priority.json',JSON.stringify(report),'w');
        const receipts=await doUpgradePurchases(ns,collection.orders,reserve);
        for(const receipt of receipts)if(receipt.success){const order=collection.orders.find(o=>o.member===receipt.member&&o.equipmentName===receipt.equipmentName);if(order){report.remainingCount--;report.remainingCost=Math.max(0,report.remainingCost-order.cost);}}
        report.orders=collection.orders.filter(o=>!receipts.some(r=>r.success&&r.member===o.member&&r.equipmentName===o.equipmentName));report.at=Date.now();
        await ns.write('tasks/gang-equipment-priority.json',JSON.stringify(report),'w');
        equipmentDiagnostics={mode:'collect-all',remainingCount:report.remainingCount,remainingCost:report.remainingCost,receipts};
        // This branch owns equipment decisions and bypasses the detailed valuation pass that
        // normally refreshes tasks/gang-growth.json. Publish a current record so the dashboard
        // and budget signals do not keep reading a previous augmentation generation.
        try{
            const previous=JSON.parse(ns.read('tasks/gang-growth.json'));
            const sameReset=previous?.nodeReset===resetInfo.lastNodeReset&&previous?.augReset===resetInfo.lastAugReset;
            await ns.write('tasks/gang-growth.json',JSON.stringify({schemaVersion:2,at:Date.now(),pid:ns.pid,nodeReset:resetInfo.lastNodeReset,augReset:resetInfo.lastAugReset,
                powerPriority:options['power-focus']===true,powerFocus:sameReset&&previous.powerFocus===true,
                incomePersistence:sameReset?previous.incomePersistence??null:null,incomeContribution:sameReset?previous.incomeContribution??null:null,
                incomeFunding:sameReset?previous.incomeFunding??null:null,
                equipmentFundingQuote:{at:Date.now(),nodeReset:resetInfo.lastNodeReset,augReset:resetInfo.lastAugReset,faction:sameReset?previous.equipmentFundingQuote?.faction??null:null,
                    members:Object.keys(dictMembers),complete:true,orders:report.orders.map(o=>({member:o.member,equipmentName:o.equipmentName}))},
                equipmentOpportunity:null,equipmentDiagnostics,horizon:growthHorizon,expectedAscensions:{},wantedPreparation:null,ascension:ascensionRecord(),
                recruitmentSprint:trainingDiagnostics?.recruitmentSprint===true}),'w');
        }catch{}
        return;
    }
    await ns.write('tasks/gang-equipment-priority.json',JSON.stringify({schemaVersion:1,enabled:false,at:Date.now(),ownerPid:ns.pid,nodeReset:resetInfo.lastNodeReset,augReset:resetInfo.lastAugReset}),'w');
    let sharedBudget = homeMoney * 0.99;
    const maxBudget = 0.99; // Note: To avoid rounding issues and micro-spend race-conditions, only allow budgeting up to 99% of money per tick
    let budget = Math.min(maxBudget, Math.max(0,options['equipment-budget'] ?? defaultMaxSpendPerTickTransientEquipment)) * homeMoney;
    let augBudget = Math.min(maxBudget, Math.max(0,options['augmentations-budget'] ?? defaultMaxSpendPerTickPermanentEquipment)) * homeMoney;
    // BN8 has no gang income. Explicit user budgets still take precedence.
    // Stock API ownership does not determine gang equipment productivity.
    if (resetInfo.currentNode === 8) {
        // /100 left 0.002% of cash per tick (~$100k at $5b), below the cheapest item, so no member owned any equipment
        // (2026-12-14). Equipment still raises respect and territory power here, and a full non-augmentation set is a
        // bounded one-off (~$0.67b per member), so keep the normal 0.2%-per-tick budget. Augmentations stay throttled.
        if (options['equipment-budget'] === null) budget /= 1;
        if (options['augmentations-budget'] === null) augBudget /= 100;
    }
    // Find out what outstanding equipment can be bought within our budget
    for (const equip of equipments) {
        if (sharedBudget <= 0) break;
        for (const member of Object.values(dictMembers)) { // Get this equip for each member before considering the next most expensive equip
            if (sharedBudget <= 0) break;
            // Bit of a hack: Inflate the "cost" of equipment that doesn't contribute to our main stats so that we don't purchase them unless we have ample cash
            let percievedCost = equip.cost * (Object.keys(equip.stats).some(stat => importantStats.some(i => stat.includes(i))) ? 1 : offStatCostPenalty);
            if (equip.type === "Augmentation" && percievedCost > augBudget) continue;
            if (equip.cost > sharedBudget) continue;
            if (equip.type != "Augmentation" && percievedCost > budget) continue;
            if (!member.upgrades.includes(equip.name) && !member.augmentations.includes(equip.name)) {
                purchaseOrder.push({ member: member.name, type: equip.type, equipmentName: equip.name, cost: equip.cost });
                if (equip.type === "Augmentation") augBudget -= equip.cost; else budget -= equip.cost;
                sharedBudget -= equip.cost;
            }
        }
    }
    let orders=purchaseOrder;
    if(!options['disable-adaptive-growth']&&resetInfo.currentNode!==8){
        const shadow=(purchaseFocusQuote?.weight??gangObjectiveWeight(purchaseGoal));
        const gang=await getNsDataThroughFile(ns,'ns.gang.getGangInformation()');
        const locked=myGangMembers.filter(name=>memberProtectedTask(name));
        const workTask=name=>memberProtectedTask(name)||assignedTasks[name]||dictMembers[name].task;
        const warfare=gangWarfareContext(gang,lastOtherGangInfo?.gangs?lastOtherGangInfo:gangRivalsSnapshot,gangWarfareThreshold(),Date.now(),{detected:territoryTickDetected,paddingMs:territoryTickWaitPadding,intervalMs:updateInterval,restoreMs:postTickRestoreMs,periodMs:territoryTickTime,powerFocusEnabled:!options['disable-adaptive-growth']&&(options['power-focus']||!options['money-focus']),powerPriority:options['power-focus']===true,trainingFirst:gangTrainingFirst(),incomeFunding});
        let equipmentBonus=0;try{equipmentBonus=Math.max(0,ns.gang.getBonusTime()/1000-2);}catch{}
        const cache=new WeakMap();
        const rawRatesFor=member=>{
            if(cache.has(member))return cache.get(member);
            const names=locked.includes(member.name)?[workTask(member.name)]:allTaskNames.filter(t=>!t.startsWith('Train ')&&t!=='Territory Warfare');
            const rates=names.map(name=>{const money=calculateMoneyGains(gang,name,member)*5,respect=computeRepGains(gang,name,member)*5,wanted=computeWantedGains(gang,name,member)*5;
                return {name,money,respect,wanted,value:gangObjectiveValue({money,respect},growthFocus,shadow)};});
            cache.set(member,rates);return rates;
        };
        const fractionCache=new WeakMap(),rateCache=new WeakMap();
        const fractionsFor=crew=>{if(!fractionCache.has(crew))fractionCache.set(crew,gangWarfareWorkFractions(crew,warfare,locked));return fractionCache.get(crew);};
        const ratesFor=(member,crew)=>{
            let rows=rateCache.get(crew);if(!rows){rows=new WeakMap();rateCache.set(crew,rows);}if(rows.has(member))return rows.get(member);
            const factor=gangWarfareProductionFactor(fractionsFor(crew)[member.name],Math.max(1,growthHorizon.seconds),equipmentBonus);
            const rates=rawRatesFor(member).map(t=>({...t,money:t.money*factor,respect:t.respect*factor,value:t.value*factor}));rows.set(member,rates);return rates;
        };
        let previousCrew=[],baselineTeam=null,baselineRates=null;
        const quoteCache=new Map();let developmentChecks=0;
        const developmentStarted=Date.now();
        const evaluate=(member,equip,crew=dictMembers)=>{
            if(equip.type!=='Augmentation'&&plannedAscensions.has(member.name))return null;
            const ascensionAt=expectedAscensionAt(member.name),lifetimeSeconds=gangEquipmentLifetime(equip.type,growthHorizon.seconds,ascensionAt===null?null:Math.max(0,(ascensionAt-Date.now())/1000));
            if(lifetimeSeconds===null||lifetimeSeconds<=0)return null;
            const upgraded=projectGangMember(member,null,0,equip.stats);
            const values=Object.values(crew);
            if(values.length!==previousCrew.length||values.some((m,i)=>m!==previousCrew[i])){
                previousCrew=values;quoteCache.clear();baselineRates=Object.fromEntries(values.map(m=>[m.name,ratesFor(m,crew)]));
                baselineTeam=planGangWantedCrew(baselineRates,Object.fromEntries(values.map(m=>[m.name,workTask(m.name)])),gangWantedTolerance(gang,wantedPenaltyThreshold)*5,'value',locked);
            }
            const quoteKey=JSON.stringify([member.name,equip.stats]);
            if(quoteCache.has(quoteKey))return quoteCache.get(quoteKey);
            const base=baselineTeam;
            const upgradedCrew={...crew,[member.name]:upgraded};
            const next=planGangWantedCrew(Object.fromEntries(Object.values(upgradedCrew).map(m=>[m.name,ratesFor(m,upgradedCrew)])),Object.fromEntries(values.map(m=>[m.name,workTask(m.name)])),gangWantedTolerance(gang,wantedPenaltyThreshold)*5,'value',locked);
            // Payback uses current feasible work across the crew, including changed defense eligibility.
            const total=(team,key)=>Object.values(team).reduce((sum,m)=>sum+(ratesFor(m,team).find(t=>t.name===workTask(m.name))?.[key]||0),0);
            const moneyGain=Math.max(0,total(upgradedCrew,'money')-total(crew,'money'));
            const respectGain=Math.max(0,total(upgradedCrew,'respect')-total(crew,'respect'));
            const objectiveGain=base&&next?Math.max(0,next.value-base.value)*(growthFocus==='money'?1:shadow):0;
            const quote={lifetimeSeconds:equip.type==='Augmentation'||ascensionAt===null?null:Math.max(0,(ascensionAt-Date.now())/1000),lifetimeExpiresAt:equip.type==='Augmentation'?null:ascensionAt,moneyGain,objectiveGain,respectGain:base&&next?Math.max(0,next.respect-base.respect):respectGain,relativeObjectiveGain:base?.value>0&&next?(next.value-base.value)/base.value:0};
            if(!activeWantedPreparation()&&locked.includes(member.name)&&developmentChecks<2&&Date.now()-developmentStarted<80){
                const at=Date.now(),plannedTraining=gangCommittedTraining({...trainingEpisodes,...ascensionRecoveries},crew,lastMemberReset,at).filter(p=>locked.includes(p.name));
                if(plannedTraining.some(p=>p.name===member.name&&p.window>1)){
                    developmentChecks++;
                    const development=forecastGangEquipmentDevelopment({members:crew,name:member.name,stats:equip.stats,plannedTraining,gang,fixedTasks:options.manualTasks||{},training:allTaskStats['Train '+(isHackGang?'Hacking':'Combat')],tasks:allTaskStats,
                        assignments:assignedTasks,evaluate:(m,g,task)=>memberBestValue(m,g,shadow,task),horizonSeconds:lifetimeSeconds,bonusSeconds:equipmentBonus,warfare,
                        maxPlanningMs:20,maxSimulations:2});
                    if(development?.verified&&(development.objectiveGain>0||development.powerObjective===true)){
                        quote.moneyGain=Math.max(0,development.moneyGain);quote.respectGain=Math.max(0,development.respectGain);
                        quote.objectiveGain=development.objectiveGain*(growthFocus==='money'?1:shadow);quote.relativeObjectiveGain=development.baseline>0?(development.production-development.baseline)/development.baseline:0;
                        quote.development={horizonSeconds:development.horizonSeconds,production:development.production,baseline:development.baseline,powerGain:development.powerGain};
                        if(development.powerObjective&&equip.name&&equip.cost<=homeMoney*.01){
                            const game=development.horizonSeconds+Math.min(equipmentBonus,development.horizonSeconds*24);
                            quote.powerObjective=true;quote.powerGainPerTick=development.powerGain/Math.max(1,game/20);quote.powerPaybackSeconds=development.powerPaybackSeconds;
                            quote.powerQuote={at:Date.now(),horizon:lifetimeSeconds,reserve,faction:gang.faction,power:gang.power,territory:gang.territory,rivalPower:warfare.rivalPower,threshold:warfare.threshold,powerPriority:warfare.powerPriority===true,powerPreparation:warfare.preparation?.active===true,nodeReset:resetInfo.lastNodeReset,augReset:resetInfo.lastAugReset,trainingTask:workTask(member.name)};
                        }
                    }
                }
            }
            if(warfare.powerFocus&&equip.name&&equip.cost<=Math.max(0,homeMoney)*.05){
                const before=gangWarfarePowerPerTick(crew,gang.territory,warfare.clashChance,locked),after=gangWarfarePowerPerTick(upgradedCrew,gang.territory,warfare.clashChance,locked);
                const eta=rate=>{const game=gangWarfareReadyDelay(gang.power,rate/20,warfare);return Number.isFinite(game)?gangWallSeconds(game,equipmentBonus):Infinity;};
                const beforeETA=eta(before),afterETA=eta(after),payback=gangWallSeconds(20,equipmentBonus),useful=lifetimeSeconds;
                const fraction=gangPowerSpendingFraction({powerPriority:warfare.powerPriority,beforeSeconds:beforeETA,afterSeconds:afterETA,horizon:useful,clashChance:warfare.clashChance});
                if(equip.cost<=homeMoney*fraction&&Number.isFinite(before)&&Number.isFinite(after)&&after>before&&payback<=useful&&
                  ((afterETA<=useful&&beforeETA-afterETA>=Math.max(2,Number.isFinite(beforeETA)?beforeETA*.02:2))||after-before>=Math.max(.001,before*.05))){
                    quote.powerObjective=true;quote.powerGainPerTick=after-before;quote.powerPaybackSeconds=payback;
                    quote.powerQuote={at:Date.now(),horizon:useful,reserve,faction:gang.faction,power:gang.power,territory:gang.territory,rivalPower:warfare.rivalPower,threshold:warfare.threshold,powerPriority:warfare.powerPriority===true,powerPreparation:warfare.preparation?.active===true,nodeReset:resetInfo.lastNodeReset,augReset:resetInfo.lastAugReset};
                    if(fraction>.01)quote.powerQuote.largerPurchase={beforeSeconds:beforeETA,afterSeconds:afterETA,powerGainPerTick:after-before};
                }
            }
            quoteCache.set(quoteKey,quote);return quote;
        };
        const {available,equipmentLimit,augLimit,bootstrapBudget}=gangEquipmentBudgets({money:homeMoney,sharedAllowance:sharedGangAllowance(ns,homeMoney*.5),
            equipmentFraction:options['equipment-budget'],augmentationFraction:options['augmentations-budget'],moneyFocus:options['money-focus']&&!options['power-focus']});
        // Reprice only a bounded affordable shortlist, including all prior batch spend.
        const readinessGuard=purchaseFocusContext&&myGangMembers.length>=12?((candidate,crew,spent)=>{
            const items=candidate.items||[equipments.find(e=>e.name===candidate.equipmentName)];
            if(items.some(e=>!e))return {allowed:false,reason:'missing-equipment-data'};
            const stats={};for(const item of items)for(const [key,mult]of Object.entries(item.stats))stats[key]=(stats[key]||1)*mult;
            const member=crew[candidate.member],upgraded=projectGangMember(member,null,0,stats);
            const cycleRates=m=>rawRatesFor(m).map(t=>({name:t.name,money:t.money/5,respect:t.respect/5,wanted:t.wanted/5}));
            const beforeRates=Object.fromEntries(Object.values(crew).map(m=>[m.name,cycleRates(m)]));
            const afterRates={...beforeRates,[candidate.member]:cycleRates(upgraded)};
            return gangEquipmentReadiness({context:{...purchaseFocusContext,money:homeMoney,workFractions:fractionsFor(crew),bonusSeconds:equipmentBonus,tolerance:gangWantedTolerance(gang,wantedPenaltyThreshold),
                assignments:Object.fromEntries(Object.values(crew).map(m=>[m.name,workTask(m.name)])),locked},
                beforeRates,afterRates,afterWorkFractions:fractionsFor({...crew,[candidate.member]:upgraded}),cost:candidate.cost,spent,horizon:Math.min(900,growthHorizon.seconds)});
        }):null;
        // Ascensions have already been applied and re-read. Price material equipment
        // against that retained crew and its committed training on one timeline.
        const developmentComparisons=[],comparisonBudget=gangComparisonBudget(comparisonTiming);let comparisonChecks=0;
        const purchaseGuard=(candidate,crew,spent,planning={})=>{
            const guardStarted=Date.now();
            const ready=readinessGuard?readinessGuard(candidate,crew,spent):{allowed:true};
            if(!ready.allowed||candidate.cost<=homeMoney*.01)return ready;
            if(comparisonChecks>=3||comparisonChecks>=comparisonBudget.candidateLimit)return {allowed:false,reason:'development-comparison-budget',deferredRotation:true};
            const items=candidate.items||[equipments.find(e=>e.name===candidate.equipmentName)];
            if(items.some(e=>!e))return {allowed:false,reason:'missing-development-equipment'};
            const stats={};for(const item of items)for(const [key,mult]of Object.entries(item.stats))stats[key]=(stats[key]||1)*mult;
            const budgetMs=Math.min(comparisonBudget.perComparisonMs,Number.isFinite(planning.remainingMs)?Math.max(0,planning.remainingMs-(Date.now()-guardStarted)):25);
            if(budgetMs<1)return {allowed:false,reason:'development-time-exhausted',deferredRotation:true};
            comparisonChecks++;
            const at=Date.now(),plannedTraining=gangCommittedTraining({...trainingEpisodes,...ascensionRecoveries},crew,lastMemberReset,at);
            const saved=ascensionComparisonQuotes[candidate.member];
            const alternativeAscension=!options['no-auto-ascending']&&!memberProtectedTask(candidate.member)&&saved?.at<=at&&at-saved.at<=5000&&saved.signature===developmentSignature(crew[candidate.member])?saved.quote:null;
            const comparison=forecastGangEquipmentDevelopment({members:crew,name:candidate.member,stats,plannedTraining,gang,alternativeAscension,
                fixedTasks:options.manualTasks||{},training:allTaskStats['Train '+(isHackGang?'Hacking':'Combat')],tasks:allTaskStats,assignments:assignedTasks,
                evaluate:(m,g,task)=>memberBestValue(m,g,shadow,task),horizonSeconds:Math.min(growthHorizon.seconds,candidate.usefulSeconds??growthHorizon.seconds),bonusSeconds:equipmentBonus,warfare,
                goals:myGangMembers.length<12&&gang.respectForNextRecruit>gang.respect?[{name:'recruit',resource:'respect',amount:gang.respectForNextRecruit-gang.respect}]:[],
                compareFreeTraining:true,extendedWindows:true,alternateTrainingTasks:true,returnIncomplete:true,earlyReject:true,crimeGuidedWindows:true,trainingPermitted:!options['no-training']&&!memberProtectedTask(candidate.member),cost:candidate.cost,costWeight:growthFocus==='money'?1:1/Math.max(1,shadow),maxPlanningMs:budgetMs,maxSimulations:17});
            const decision=comparison?.comparison,elapsedMs=Date.now()-at;
            comparisonTiming=recordGangComparisonTiming(comparisonTiming,{at:Date.now(),elapsedMs,budgetMs,incomplete:!decision});
            developmentComparisons.push({member:candidate.member,cost:candidate.cost,...decision,elapsedMs,budgetMs,incomplete:!decision});
            return decision?.allowed?ready:{allowed:false,reason:decision?.reason||'development-comparison-incomplete'};
        };
        const plan=planMarginalGangEquipment({members:dictMembers,equipment:equipments,evaluate,purchaseGuard,crewAware:true,purchaseCursor:equipmentPurchaseCursor,materialCash:homeMoney,horizon:growthHorizon.seconds,cheapCash:homeMoney,
            equipmentLifetime:(member,equip)=>{const at=expectedAscensionAt(member.name);return at===null||equip.type==='Augmentation'?null:Math.max(0,(at-Date.now())/1000);},
            powerFocus:warfare.powerFocus===true,cheapEligibility:(member,equip)=>equip.type==='Augmentation'||!plannedAscensions.has(member.name),valuationOffset:equipmentValuationCursor,valuationItems:equipmentValuationItems,
            recruitment:{memberCount:myGangMembers.length,respectRate:Math.max(0,gang.respectGainRate)*5,respectGap:Math.max(0,gang.respectForNextRecruit-gang.respect),allowProgression:growthFocus!=='money'},
            budgets:{available,equipmentLimit,augLimit,bootstrapBudget}});
        equipmentPurchaseCursor=plan.diagnostics.nextPurchaseCursor;
        equipmentValuationCursor=plan.diagnostics.nextValuationOffset;
        equipmentValuationItems=plan.diagnostics.nextValuationItems;
        const opportunity=plan.firstOpportunity;
        equipmentOpportunity=opportunity?{powerObjective:opportunity.powerObjective,powerGainPerTick:opportunity.powerGainPerTick,powerPaybackSeconds:opportunity.powerPaybackSeconds,paybackSeconds:opportunity.paybackSeconds,cashPaybackSeconds:opportunity.cashPaybackSeconds,valuePaybackSeconds:opportunity.valuePaybackSeconds,cost:opportunity.cost,reason:opportunity.reason,recruitSecondsSaved:opportunity.recruitSecondsSaved}:null;
        equipmentDiagnostics={...plan.diagnostics,developmentChecks,developmentComparisons,comparisonTiming,comparisonBudget:{candidateLimit:comparisonBudget.candidateLimit,perComparisonMs:comparisonBudget.perComparisonMs,reason:comparisonBudget.reason},ownership:Object.fromEntries(Object.values(dictMembers).map(m=>[m.name,{upgrades:m.upgrades,augmentations:m.augmentations}]))};
        orders=plan.orders;
        // Always allow a small number of genuinely cheap missing items, even
        // when no marginal upgrade passes the ROI forecast.
        if(Array.isArray(orders)&&homeMoney>0){
            let cheapFloor=0;
            for(const member of myGangMembers){
                const live=dictMembers[member];if(!live)continue;
                for(const equip of equipments){
                    if(equip.type!=='Augmentation'&&plannedAscensions.has(member))continue;
                    if((live.upgrades||[]).includes(equip.name)||(live.augmentations||[]).includes(equip.name))continue;
                    if(!(equip.cost>0)||equip.cost>homeMoney*.001)continue;
                    if(orders.some(order=>order.member===member&&order.equipmentName===equip.name))continue;
                    orders.push({member,equipmentName:equip.name,type:equip.type,cost:equip.cost,reason:'cheap',cheapFraction:.001});
                    if(++cheapFloor>=4)break;
                }
                if(cheapFloor>=4)break;
            }
            if(cheapFloor)equipmentDiagnostics.cheapFloor=cheapFloor;
        }
        const fundingOpportunity=plan.fundingOpportunity;
        const fundingItems=fundingOpportunity?(fundingOpportunity.items?.map(e=>({member:fundingOpportunity.member,equipmentName:e.name}))||[{member:fundingOpportunity.member,equipmentName:fundingOpportunity.equipmentName}]):[];
        equipmentFundingQuote={at:Date.now(),nodeReset:resetInfo.lastNodeReset,augReset:resetInfo.lastAugReset,faction:gang.faction,members:Object.keys(dictMembers),
            complete:!plan.diagnostics.timeLimited&&!plan.diagnostics.skippedEvaluations&&!plan.diagnostics.deferredForecasts&&!plan.diagnostics.bundleSearchLimited,orders:fundingItems};
        await ns.write('tasks/gang-growth.json',JSON.stringify({schemaVersion:2,at:Date.now(),pid:ns.pid,nodeReset:resetInfo.lastNodeReset,augReset:resetInfo.lastAugReset,powerPriority:options['power-focus']===true,powerFocus:warfare.powerFocus===true,incomePersistence:updateGrowthFocus.incomeSaveState??null,incomeContribution:incomeObservation?{known:incomeObservation.known,at:incomeObservation.rateAt,gangRate:incomeObservation.gangRate,externalRate:incomeObservation.externalRate,gangShare:incomeObservation.gangShare,observedGangShare:incomeObservation.observedGangShare,observedGangRate:incomeObservation.observedGangRate,observedExternalRate:incomeObservation.observedExternalRate}:null,incomeFunding,equipmentFundingQuote,equipmentOpportunity,equipmentDiagnostics,horizon:growthHorizon,expectedAscensions,wantedPreparation,ascension:ascensionRecord(),recruitmentSprint:trainingDiagnostics?.recruitmentSprint===true}),'w');
    }
    const receipts=await doUpgradePurchases(ns, orders, reserve);
    if(equipmentDiagnostics)equipmentDiagnostics.receipts=receipts;
}

/** @param {NS} ns
 * Spawn a temporary taask to upgrade members. **/
async function doUpgradePurchases(ns, purchaseOrder, reserve) {
    if (purchaseOrder.length == 0) return [];
    const totalCost = purchaseOrder.reduce((t, e) => t + e.cost, 0);
    const getOrderSummary = (items) => items.map(o => `${o.member} ${o.type}: "${o.equipmentName}"`).join(", ");
    const orderOutcomes = await getNsDataThroughFile(ns, `(() => { const claimSpending=${claimSpending.toString()}; return (${purchaseGangEquipment.toString()})(ns,JSON.parse(ns.args[0]),ns.args[1],ns.args[2],claimSpending,ns=>(${gangMutationAllowed.toString()})(ns,ns.args[3]),true,ns.args[3],(${gangPowerPurchaseAllowed.toString()})); })()`,
        '/Temp/gang-upgrade-members.txt', [JSON.stringify(purchaseOrder), reserve, totalCost,ns.pid]);
    const succeeded = [], failed = [], deferred = [];
    for (let i = 0; i < orderOutcomes.length; i++) {
        const receipt=orderOutcomes[i],order={...purchaseOrder[i],motive:purchaseOrder[i].reason,reason:receipt.reason,actualCost:receipt.price};
        (receipt.success?succeeded:receipt.reason==='game-rejected'||receipt.reason==='invalid-price'?failed:deferred).push(order);
    }
    if(succeeded.length)await appendGangLedger(ns,{reset:resetInfo,at:Date.now(),purchases:succeeded});
    if(succeeded.length)log(ns,`SUCCESS: Purchased ${succeeded.length} gang upgrades for ${formatMoney(succeeded.reduce((sum,o)=>sum+o.actualCost,0))}:\n${getOrderSummary(succeeded)}`,false,'success');
    if(deferred.length)log(ns,`INFO: Deferred ${deferred.length} gang upgrades (${[...new Set(deferred.map(o=>o.reason))].join(', ')}); retrying on a later tick.\n${getOrderSummary(deferred)}`);
    if(failed.length)log(ns,`WARNING: Game rejected ${failed.length} gang equipment orders:\n${getOrderSummary(failed)}`,false,'warning');
    return orderOutcomes.map((receipt,i)=>({...receipt,member:purchaseOrder[i].member,equipmentName:purchaseOrder[i].equipmentName}));
}

/** Wait for native processing, including the legitimate case of unchanged rates.
 * No snapshot polling or assumption that a game update changes serialized values.
 * Unavailable access or a five-second deadline returns an unverified snapshot. */
async function waitForGameUpdate(ns, oldGangInfo,expectedAssignments=null) {
    let observed=false,updateCycles=null,timer;
    try{
        if(typeof ns.gang.nextUpdate==='function'){
            const timeout={},deadline=Date.now()+5000;
            const elapsed=await Promise.race([ns.gang.nextUpdate(),new Promise(resolve=>{timer=setTimeout(()=>resolve(timeout),5000);})]);
            if(elapsed===timeout||Date.now()>=deadline){
                const stale={...oldGangInfo};delete stale.updateCycles;
                return {...stale,updateObserved:false,assignmentsVerified:false,updateWaitReason:'timeout'};
            }
            observed=Number.isFinite(elapsed)&&elapsed>0;if(observed)updateCycles=elapsed/200;
        }
    }catch{}
    finally{if(timer!==undefined)clearTimeout(timer);}
    try{
        if(expectedAssignments){
            const names=Object.keys(expectedAssignments);
            const verification=await getNsDataThroughFile(ns,'({info:ns.gang.getGangInformation(),names:ns.gang.getMemberNames(),tasks:Object.fromEntries(ns.args.map(name=>[name,ns.gang.getMemberInformation(name).task]))})','/Temp/gang-verified-rates.txt',names);
            if(!verification?.info||!['moneyGainRate','respectGainRate','wantedLevelGainRate','wantedLevel'].every(k=>Number.isFinite(verification.info[k])))return {...oldGangInfo,updateObserved:false,assignmentsVerified:false};
            const assignmentsVerified=names.length>0&&Array.isArray(verification?.names)&&verification.names.length===names.length&&new Set(verification.names).size===names.length&&names.every(name=>verification.names.includes(name)&&typeof expectedAssignments[name]==='string'&&verification.tasks?.[name]===expectedAssignments[name]);
            return {...verification.info,updateObserved:observed&&assignmentsVerified,assignmentsVerified,...(updateCycles===null?{}:{updateCycles})};
        }
        return {...await getNsDataThroughFile(ns,'ns.gang.getGangInformation()'),updateObserved:observed,...(updateCycles===null?{}:{updateCycles})};
    }
    catch{return {...oldGangInfo,updateObserved:false};}
}

/** Checks whether we should be engaging in warfare based on our gang power and that of other gangs.
 * @param {NS} ns
 * @param {GangGenInfo} myGangInfo **/
async function enableOrDisableWarfare(ns, myGangInfo) {
    const zeroSoftcap = typeof zeroGangSoftcap!=='undefined'&&zeroGangSoftcap;
    if(zeroSoftcap&&!myGangInfo.territoryWarfareEngaged){warfareFinished=false;return;}
    const otherGangs = await getNsDataThroughFile(ns, 'ns.gang.getAllGangInformation()'); // Returns dict of { [gangName]: { "power": Number, "territory": Number } }
    warfareFinished = zeroSoftcap?false:warfareDecision(myGangInfo,otherGangs,gangWarfareThreshold()).finished;
    if (warfareFinished && !myGangInfo.territoryWarfareEngaged) return;
    let lowestWinChance = 1, totalWinChance = 0, totalActiveGangs = 0;
    let lowestWinChanceGang = "";
    for (const otherGang in otherGangs) {
        if (otherGangs[otherGang].territory == 0 || otherGang == myGangFaction) continue; // *New* Don't have to worry about battling a gang if it has 0 territory
        const winChance = myGangInfo.power / (myGangInfo.power + otherGangs[otherGang].power)
        if (winChance <= lowestWinChance) lowestWinChanceGang = otherGang;
        totalActiveGangs++, totalWinChance += winChance, lowestWinChance = Math.min(lowestWinChance, winChance);
    }
    // Turn on territory warfare only if we have a better than <territoryEngageThreshold>% chance of beating our random opponent
    const averageWinChance = totalActiveGangs ? totalWinChance / totalActiveGangs : 0;
    let lease;try{lease=JSON.parse(ns.read('tasks/gang-attrition.json'));}catch{}
    const activeLease=lease?.state==='active'&&lease.nodeReset===resetInfo.lastNodeReset&&lease.augReset===resetInfo.lastAugReset&&lease.ownerPid===ns.pid&&lease.deadline>Date.now()&&!options['disable-attrition'];
    if(!zeroSoftcap&&activeLease&&!options['disable-attrition'])return;

    const routineDecision=warfareDecision(myGangInfo,otherGangs,gangWarfareThreshold());
    // Unreadable rival observations must not silently drop a running engagement: the game keeps
    // clashing until the controller says otherwise, so a stale read would waste that progress.
    const decisionUnknown=routineDecision.reason==='invalid-observations';
    let shouldEngage = routineDecision.engage;
    if(zeroSoftcap)shouldEngage=false;
    let history=null;try{history=JSON.parse(ns.read('tasks/gang-attrition-observations.json')||'[]');}catch{}
    const calibration=gangAttritionCalibration(history,{nodeReset:resetInfo.lastNodeReset,augReset:resetInfo.lastAugReset,faction:myGangFaction},Date.now());
    let attempts=null;try{attempts=JSON.parse(ns.read('tasks/gang-attrition-attempts.json')||'[]');}catch{}
    const monitorHealth=gangMonitorBackoff(attempts,{nodeReset:resetInfo.lastNodeReset,augReset:resetInfo.lastAugReset,faction:myGangFaction},Date.now());
    await ns.write('tasks/gang-monitor-health.json',JSON.stringify({schemaVersion:1,at:Date.now(),ownerPid:ns.pid,nodeReset:resetInfo.lastNodeReset,augReset:resetInfo.lastAugReset,faction:myGangFaction,...monitorHealth}),'w');
    await ns.write('tasks/gang-attrition-calibration.json',JSON.stringify({schemaVersion:1,at:Date.now(),ownerPid:ns.pid,nodeReset:resetInfo.lastNodeReset,augReset:resetInfo.lastAugReset,faction:myGangFaction,...calibration}),'w');
    const conditionalEnabled=!zeroSoftcap&&options['aggressive-warfare']===true&&gangWarfareThreshold()===.7&&!options['disable-attrition']&&options['power-focus']===true&&!options['disable-adaptive-growth'];
    let conditional=false;
    if(conditionalEnabled&&!shouldEngage&&lowestWinChance>=.65&&monitorHealth.known&&!monitorHealth.suspended&&calibration.known&&!calibration.suspended){
        if(Date.now()>=nextAggressionQuote){
            nextAggressionQuote=Date.now()+2000;
            const context=gangWarfareContext(myGangInfo,lastOtherGangInfo,gangWarfareThreshold(),Date.now(),{detected:territoryTickDetected,paddingMs:territoryTickWaitPadding,intervalMs:updateInterval,restoreMs:postTickRestoreMs,periodMs:territoryTickTime,powerPriority:true,trainingFirst:gangTrainingFirst(),incomeFunding});
            const members=await getGangInfoDict(ns,myGangMembers,'getMemberInformation'),locked=myGangMembers.filter(n=>memberProtectedTask(n));
            const before=gangWarfarePowerPerTick(members,myGangInfo.territory,0,locked),after=gangWarfarePowerPerTick(members,myGangInfo.territory,1,locked);
            const maxDefense=Math.max(...Object.values(members).map(m=>m.def)),excluded=Object.keys(options.manualTasks||{});
            const participants=Object.values(members).filter(m=>!excluded.includes(m.name)&&gangWarfareMemberEligible(m,maxDefense,1)).map(m=>m.name);
            const planned=planGangAggression({w:context,members:Object.values(members),participants,excluded,powerPerTick:before,powerFraction:before>0?Math.min(1,after/before):0,bonusSeconds:growthHorizon.bonusSeconds??0,calibration,monitorHealth});
            const at=Date.now();aggressionQuote={schemaVersion:2,at,expiresAt:at+5000,ownerPid:ns.pid,nodeReset:resetInfo.lastNodeReset,augReset:resetInfo.lastAugReset,faction:myGangFaction,...planned};
            await ns.write('tasks/gang-aggression.json',JSON.stringify(aggressionQuote),'w');
        }
        conditional=aggressionQuote?.engage===true&&aggressionQuote.expiresAt>Date.now();
        if(conditional)shouldEngage=true;
    }
    if(!zeroSoftcap&&monitorHealth.known&&!monitorHealth.suspended&&calibration.known&&!calibration.suspended&&!shouldEngage&&lowestWinChance<.7&&!options['disable-attrition']&&options['power-focus']&&!options['disable-adaptive-growth']&&myGangInfo.territoryClashChance===0&&!myGangInfo.territoryWarfareEngaged&&myGangMembers.length>=9&&myGangMembers.length<=12&&Date.now()>=nextAttritionQuote&&!(lease?.nodeReset===resetInfo.lastNodeReset&&lease.augReset===resetInfo.lastAugReset&&lease.cooldownUntil>Date.now())){
        nextAttritionQuote=Date.now()+60000;
        const context=gangWarfareContext(myGangInfo,lastOtherGangInfo,gangWarfareThreshold(),Date.now(),{detected:territoryTickDetected,paddingMs:territoryTickWaitPadding,intervalMs:updateInterval,restoreMs:postTickRestoreMs,periodMs:territoryTickTime,powerPriority:true,trainingFirst:gangTrainingFirst(),incomeFunding});
        if(context.active&&context.duty&&territoryTickDetected&&Number.isFinite(territoryNextTick)&&context.rivals.every(r=>r.samples>=3&&myGangInfo.power/(myGangInfo.power+r.power)>=.65)&&growthHorizon.seconds>=2060){
            const members=await getGangInfoDict(ns,myGangMembers,'getMemberInformation'),at=Date.now(),locked=myGangMembers.filter(n=>memberProtectedTask(n));
            const planned=gangCommittedTraining({...trainingEpisodes,...ascensionRecoveries},members,lastMemberReset,at);
            const forecast=forecastGangCrewTraining({members,gang:myGangInfo,training:allTaskStats['Train '+(isHackGang?'Hacking':'Combat')],isHackGang,tasks:allTaskStats,assignments:assignedTasks,fixedTasks:options.manualTasks||{},
                evaluate:(m,g,task)=>memberBestValue(m,g,null,task),committedTraining:planned,warfare:context,horizonSeconds:Math.min(3600,growthHorizon.seconds),bonusSeconds:growthHorizon.bonusSeconds,maxPlanningMs:50,maxSimulations:0,retainBaseline:true});
            const before=gangWarfarePowerPerTick(members,myGangInfo.territory,0,locked),after=gangWarfarePowerPerTick(members,myGangInfo.territory,1,locked);
            const maxDefense=Math.max(...Object.values(members).map(m=>m.def));
            const excluded=Object.keys(options.manualTasks||{});
            // Include eligible recovering trainers too: they may return during the tail.
            const participants=Object.values(members).filter(m=>!excluded.includes(m.name)&&gangWarfareMemberEligible(m,maxDefense,1)).map(m=>m.name);
            const quote=planGangAttrition({w:context,allowTrainingFirst:true,participants,calibration,monitorHealth,cumulative:forecast.baselineTrajectory?.cumulative,members:Object.values(members),powerFraction:before>0?Math.min(1,after/before):0,bonusSeconds:growthHorizon.bonusSeconds,respect:myGangInfo.respect,respectRate:Math.max(0,myGangInfo.respectGainRate||0)*5,rebuildSeconds:Math.max(0,options['min-training-ticks']*territoryTickTime/1000)});
            await ns.write('tasks/gang-attrition-plan.json',JSON.stringify({at:Date.now(),ownerPid:ns.pid,nodeReset:resetInfo.lastNodeReset,augReset:resetInfo.lastAugReset,...quote}),'w');
            if(quote.engage){
                const ticket={engage:true,adaptiveCooldownRequired:true,calibrationRequired:true,monitorHealthRequired:true,monitorRequired:true,eventTimingRequired:true,expectedTickAt:territoryNextTick,observationForecast:quote.observationForecast,ownerPid:ns.pid,nodeReset:resetInfo.lastNodeReset,augReset:resetInfo.lastAugReset,at:Date.now(),deadline:Date.now()+22000,faction:myGangFaction,power:myGangInfo.power,territory:myGangInfo.territory,participants,excluded,signature:gangAttritionSignature(members),rivals:context.rivals};
                const engaged=await getNsDataThroughFile(ns,`(${startGangAttrition.toString()})(ns,JSON.parse(ns.args[1]),()=>(${gangMutationAllowed.toString()})(ns,ns.args[0]),(${gangAttritionCalibration.toString()}),(${homeRamHeadroom.toString()}),(${gangMonitorBackoff.toString()}),(${gangAttritionCooldown.toString()}))`,'/Temp/gang-attrition-start.txt',[ns.pid,JSON.stringify(ticket)]);
                if(engaged)return;
            }
        }
    }
    if (zeroSoftcap?myGangInfo.territoryWarfareEngaged:!decisionUnknown && (shouldEngage != myGangInfo.territoryWarfareEngaged || conditional)) {
        const transition=await getNsDataThroughFile(ns, `(() => {const allowed=(${gangMutationAllowed.toString()})(ns,ns.args[1]);const g=ns.gang.getGangInformation();const decision=(${warfareDecision.toString()})(g,ns.gang.getAllGangInformation(),ns.args[2]);const routine=decision.engage;const proof=ns.args[3]?(${conditional?gangAggressionGuardSource():'()=>({valid:false})'})(ns,ns.args[1],Date.now()):null;const aggressive=proof?.valid===true;const engage=decision.reason==='invalid-observations'?g.territoryWarfareEngaged:!!(allowed&&(routine||ns.args[0]&&aggressive));const finalEngage=ns.args[4]?false:engage;if(g.territoryWarfareEngaged!==finalEngage)ns.gang.setTerritoryWarfare(finalEngage);const reset=ns.getResetInfo(),result={at:Date.now(),ownerPid:ns.args[1],nodeReset:reset.lastNodeReset,augReset:reset.lastAugReset,faction:g.faction,requested:ns.args[0],before:g.territoryWarfareEngaged,engaged:ns.gang.getGangInformation().territoryWarfareEngaged,minimum:decision.minimum,expectedTerritoryPerUpdate:decision.expectedTerritoryPerUpdate,cohortProfitable:decision.cohortProfitable,blockedByWorstOpponent:decision.blockedByWorstOpponent,reason:!allowed?'control-blocked':ns.args[4]?'softcap-zero':decision.reason==='invalid-observations'?'invalid-observations-kept':routine?'routine-threshold-met':aggressive?'conditional-approved':decision.reason};ns.write('tasks/gang-warfare-decision.json',JSON.stringify(result),'w');return result;})()`, '/Temp/gang-warfare-decision.txt',[shouldEngage,ns.pid,gangWarfareThreshold(),conditional,zeroSoftcap]);
        const key=JSON.stringify([transition?.engaged,transition?.reason]);
        if(enableOrDisableWarfare.lastDecision!==key||transition?.before!==transition?.engaged){
            enableOrDisableWarfare.lastDecision=key;
            log(ns,'INFO: Territory warfare '+(transition?.engaged?'enabled':'disabled')+' ('+(transition?.reason||'unverified-reply')+'); lowest win chance '+(100*(transition?.minimum??0)).toFixed(2)+'%.');
        }
        if(conditional&&transition?.engaged!==true){nextAggressionQuote=0;aggressionQuote=null;}
    }
}

// Ram-dodging helper to get gang information for each item in a list
const getGangInfoDict = /**@returns{Promise<{[gangMember: string]: any;}>}*/async (ns, elements, gangFunction) => await getDict(ns, elements, `gang.${gangFunction}`, `/Temp/gang-${gangFunction}.txt`);
const getDict = /**@returns{Promise<{[key: string]: any;}>}*/ async (ns, elements, nsFunction, fileName) => await getNsDataThroughFile(ns, `Object.fromEntries(ns.args.map(o => [o, ns.${nsFunction}(o)]))`, fileName, elements);

/** Gang calcs shamefully stolen from https://github.com/bitburner-official/bitburner-src/blob/dev/src/Gang/GangMember.ts **/
/** @param {GangTaskStats} task
 * @param {GangMemberInfo} memberInfo **/
function getStatWeight(task, memberInfo) {
    return (task.hackWeight / 100) * memberInfo["hack"] + // Need to quote to avoid paying RAM for ns.hack -_-
        (task.strWeight / 100) * memberInfo.str +
        (task.defWeight / 100) * memberInfo.def +
        (task.dexWeight / 100) * memberInfo.dex +
        (task.agiWeight / 100) * memberInfo.agi +
        (task.chaWeight / 100) * memberInfo.cha;
}

let getWantedPenalty = myGangInfo => myGangInfo.respect / (myGangInfo.respect + myGangInfo.wantedLevel);
let getTerritoryPenalty = myGangInfo => (0.2 * myGangInfo.territory + 0.8) * multGangSoftcap;

/** @param {GangGenInfo} myGangInfo
 * @param {string} currentTask
 * @param {GangMemberInfo} memberInfo **/
function computeRepGains(myGangInfo, currentTask, memberInfo) {
    const task = allTaskStats[currentTask];
    const statWeight = getStatWeight(task, memberInfo) - 4 * task.difficulty;
    if (task.baseRespect === 0 || statWeight <= 0) return 0;
    const territoryMult = Math.max(0.005, Math.pow(myGangInfo.territory * 100, task.territory.respect) / 100);
    if (isNaN(territoryMult) || territoryMult <= 0) return 0;
    const respectMult = getWantedPenalty(myGangInfo);
    const territoryPenalty = getTerritoryPenalty(myGangInfo);
    return Math.pow(11 * task.baseRespect * statWeight * territoryMult * respectMult, territoryPenalty);
}

/** @param {GangGenInfo} myGangInfo
 * @param {string} currentTask
 * @param {GangMemberInfo} memberInfo **/
function computeWantedGains(myGangInfo, currentTask, memberInfo) {
    const task = allTaskStats[currentTask];
    const statWeight = getStatWeight(task, memberInfo) - 3.5 * task.difficulty;
    if (task.baseWanted === 0 || statWeight <= 0) return 0;
    const territoryMult = Math.max(0.005, Math.pow(myGangInfo.territory * 100, task.territory.wanted) / 100);
    if (isNaN(territoryMult) || territoryMult <= 0) return 0;
    return (task.baseWanted < 0) ? 0.4 * task.baseWanted * statWeight * territoryMult :
        Math.min(100, (7 * task.baseWanted) / Math.pow(3 * statWeight * territoryMult, 0.8));
}

/** @param {GangGenInfo} myGangInfo
 * @param {string} currentTask
 * @param {GangMemberInfo} memberInfo **/
function calculateMoneyGains(myGangInfo, currentTask, memberInfo) {
    const task = allTaskStats[currentTask];
    const statWeight = getStatWeight(task, memberInfo) - 3.2 * task.difficulty;
    if (task.baseMoney === 0 || statWeight <= 0) return 0;
    const territoryMult = Math.max(0.005, Math.pow(myGangInfo.territory * 100, task.territory.money) / 100);
    if (isNaN(territoryMult) || territoryMult <= 0) return 0;
    const respectMult = getWantedPenalty(myGangInfo);
    const territoryPenalty = getTerritoryPenalty(myGangInfo);
    return Math.pow(5 * task.baseMoney * statWeight * territoryMult * respectMult, territoryPenalty);
}

/** Helps us not get caught in cycles by reducing gang member crime tiers in a random order */
function shuffleArray(array) {
    for (let i = array.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [array[i], array[j]] = [array[j], array[i]];
    }
    return array;
}

async function saveGangTraining(ns){
 await ns.write('tasks/gang-training.json',JSON.stringify({ownerPid:ns.pid,at:Date.now(),nodeReset:resetInfo.lastNodeReset,augReset:resetInfo.lastAugReset,members:lastMemberReset,episodes:trainingEpisodes,ascensionRecoveries,wantedPreparation}),'w');
}


function sharedGangAllowance(ns,fallback){
 try{const p=JSON.parse(ns.read('tasks/spending-plan.json'));if(p.expiresAt>Date.now()&&p.reset===resetInfo.lastAugReset&&ns.isRunning(p.ownerPid)){
    let used=0;try{const u=JSON.parse(ns.read('tasks/spending-usage.json'));if(u.epoch===p.epoch)used=Number(u.spent?.gang)||0;}catch{}
    const allowance=Number(p.allowances?.gang)||0;
    // A zero allowance usually comes from a global hacking/augmentation reserve.
    // Early gangs still need cheap equipment to grow power, so fall back instead
    // of treating that reserve as a hard prohibition on gang investment.
    if(allowance>0)return Math.max(0,allowance-used);
 }}catch{}return fallback;
}
/** One territory sample per planning pass, thinned to about five minutes each. Feeds the bounded
 *  escape from the ninety-percent income gate (gangIncomeEscape). */
async function refreshTerritoryTrend(ns,gang,reset){
 try{
  const now=Date.now();let saved;try{saved=JSON.parse(ns.read('tasks/gang-territory-trend.json'));}catch{}
  if(saved?.nodeReset!==reset.lastNodeReset)saved=null;
  territoryTrend=gangTerritoryTrend([...(Array.isArray(saved?.samples)?saved.samples:[]),{at:now,territory:gang.territory}],now);
  await ns.write('tasks/gang-territory-trend.json',JSON.stringify({at:now,pid:ns.pid,nodeReset:reset.lastNodeReset,augReset:reset.lastAugReset,samples:territoryTrend.samples}),'w');
 }catch{territoryTrend=null;}
}
async function updateGrowthFocus(ns,gang,members){
 if(typeof zeroGangSoftcap!=='undefined'&&zeroGangSoftcap){
  growthFocus='respect';purchaseFocusQuote=null;purchaseFocusContext=null;purchaseTimingContext=null;incomeEscape=null;incomeFunding=null;incomeObservation=null;
  if(updateGrowthFocus.incomeReason!=='Softcap zero: respect/reputation only'){updateGrowthFocus.incomeReason='Softcap zero: respect/reputation only';ns.print?.('INFO: Gang softcap is zero; focusing on respect/reputation only.');}
  return growthFocus;
 }
 const snapshot=await getNsDataThroughFile(ns,'({player:ns.getPlayer(),income:{at:Date.now(),sources:ns.getMoneySources().sinceInstall},prices:Object.fromEntries(JSON.parse(ns.args[0]).map(n=>[n,ns.gang.getEquipmentCost(n)]))})',
  '/Temp/gang-income-funding.txt',[JSON.stringify(equipments.map(e=>e.name))]);
 const player=snapshot.player;
 incomeObservation=observeGangIncome(incomeObservation,snapshot.income,{nodeReset:resetInfo.lastNodeReset,augReset:resetInfo.lastAugReset,now:Date.now()});
 if(incomeObservation.baseline)updateGrowthFocus.incomeSaveState=await persistGangIncome(ns,incomeObservation,updateGrowthFocus.incomeSaveState);
 let factionRep=null,factionRepAt=null;
 if(ownedSourceFiles[4]>0)try{const rep=await getNsDataThroughFile(ns,'({rep:ns.singularity.getFactionRep(ns.args[0]),favor:ns.singularity.getFactionFavor(ns.args[0]),at:Date.now()})','/Temp/gang-focus-reputation.txt',[myGangFaction]);factionRep=rep.rep;factionRepAt=rep.at;gangFactionFavor=rep.favor;}catch{}
 const priorQuote=purchaseFocusQuote;purchaseFocusContext=null;purchaseFocusQuote=null;
 const reserve=Math.max(0,Number(options['reserve'])||0,Number(ns.read('reserve.txt'))||0),money=Math.max(0,player.money-reserve);
 let otherCashRate=0,externalAt=null;
  try{const c=JSON.parse(ns.read('tasks/progression-speed.json')).reputationPlanningContext,now=Date.now();
   if(c?.nodeReset===resetInfo.lastNodeReset&&c.augReset===resetInfo.lastAugReset&&Number.isFinite(c.at)&&c.at<=now&&now-c.at<=60000&&
    Number.isFinite(c.cashRate)&&Number.isFinite(c.factionCashRate)){otherCashRate=Math.max(0,Math.min(c.cashRate,c.factionCashRate)-Math.max(0,gang.moneyGainRate)*5);externalAt=c.at;}
  }catch{}
 if(incomeObservation.known&&incomeObservation.rateAt<=Date.now()&&Date.now()-incomeObservation.rateAt<=30000){otherCashRate=incomeObservation.externalRate;externalAt=incomeObservation.rateAt;}
 const replacementReserve=Object.entries(ascensionRecoveries).filter(([,r])=>r.until>Date.now()).reduce((sum,[name,r])=>sum+(r.replacementEquipment||[]).filter(n=>!members[name]?.upgrades?.includes(n)).reduce((cost,n)=>cost+(snapshot.prices[n]||0),0),0);
 await ns.write('tasks/gang-ascension-reserve.json',JSON.stringify({at:Date.now(),expiresAt:Date.now()+30000,ownerPid:ns.pid,nodeReset:resetInfo.lastNodeReset,augReset:resetInfo.lastAugReset,cost:replacementReserve}),'w');
 const plannedCash=gangPlannedEquipmentCash(equipmentFundingQuote,members,snapshot.prices,{nodeReset:resetInfo.lastNodeReset,augReset:resetInfo.lastAugReset,faction:gang.faction,now:Date.now()});
 const equipmentCash=plannedCash??gangDevelopmentCashTarget(members,equipments.map(e=>({...e,cost:snapshot.prices?.[e.name]})));
 incomeFunding=gangIncomeFunding({cash:money,equipmentCash,reserveShortfall:Math.max(0,reserve-player.money),augmentationCash:purchaseGoal?.cost??0,
  augmentationKnown:!!purchaseGoal||Number.isFinite(factionRep)&&Number.isFinite(requiredRep)&&factionRep>=requiredRep,
  externalCashRate:otherCashRate,externalAt,at:Date.now(),horizonSeconds:growthHorizon.seconds,forceMoney:gangMoneyAllowed(gang)&&options['money-focus']===true,contribution:incomeObservation});
 // Only reviewed equipment and reputation-ready augmentations can activate early cash work.
 // With an unidentified global reserve, augmentation overlap is unknown: do not add it again.
 const readyAug=reserve===0&&purchaseGoal&&Number.isFinite(purchaseGoal.cost)&&purchaseGoal.cost>0&&Number.isFinite(purchaseGoal.rep)&&Number.isFinite(factionRep)&&factionRep>=purchaseGoal.rep?purchaseGoal.cost:0;
 incomeFunding.early={reviewed:plannedCash!==null||readyAug>0,cash:money,target:(plannedCash??0)+readyAug,equipmentCash:plannedCash??0,augmentationCash:readyAug,reserve,reason:reserve>0?'Reserved cash excluded; augmentation overlap unproven':'Reviewed cash-only purchase targets'};
 let reserveRecord;try{reserveRecord=JSON.parse(ns.read('tasks/cash-reserve-owner.json'));}catch{}
 const reserveOwnership=gangReserveOwnership(reserveRecord,{amount:reserve,nodeReset:resetInfo.lastNodeReset,augReset:resetInfo.lastAugReset,now:Date.now(),ownerRunning:reserveRecord?.ownerPid?ns.isRunning(reserveRecord.ownerPid):false});
 const latestReceipts=equipmentDiagnostics?.receipts??[];
 const budgetBlocked=latestReceipts.some(r=>!r.success&&r.reason==='shared-budget'&&equipmentFundingQuote?.orders?.some(o=>o.member===r.member&&o.equipmentName===r.equipmentName));
 if(budgetBlocked&&incomeFunding.early.augmentationCash===0)incomeFunding.early.blocker='shared-budget';
 const early=incomeFunding.early,gap=Math.max(0,early.target-early.cash);
 await ns.write('tasks/gang-funding.json',JSON.stringify({at:Date.now(),ownerPid:ns.pid,nodeReset:resetInfo.lastNodeReset,augReset:resetInfo.lastAugReset,wallet:player.money,reserve,reserveOwnership,available:money,reviewed:early.reviewed,target:early.target,gap,equipmentCash:early.equipmentCash,augmentationCash:early.augmentationCash,externalIncome:incomeFunding.externalCashRate??0,blocker:budgetBlocked?'shared-budget':!early.reviewed?'no-reviewed-purchase':gap>0?'cash':'funded',purchase:purchaseGoal?{name:purchaseGoal.name,cost:purchaseGoal.cost,rep:purchaseGoal.rep,reputationReady:Number.isFinite(factionRep)&&factionRep>=purchaseGoal.rep}:null,worker:optimizeGangCrime.earlyFunding??null}),'w');
 const respectToRep=player.mults.faction_rep*(1+(gangFactionFavor||0)/100)/75;
 purchaseTimingContext=purchaseGoal&&Number.isFinite(factionRep)&&Number.isFinite(respectToRep)&&respectToRep>0?
  {at:factionRepAt,goal:purchaseGoal,money,factionRep,respectToRep,otherCashRate}:null;
 if(gangMoneyAllowed(gang)&&!options['disable-adaptive-growth']&&!options['reputation-focus']&&!options['money-focus']&&myGangMembers.length>=12&&purchaseGoal&&Number.isFinite(factionRep)&&members){
  const locked=myGangMembers.filter(n=>memberProtectedTask(n));
  const assignments=Object.fromEntries(myGangMembers.map(n=>[n,memberProtectedTask(n)||assignedTasks[n]]));
  const rates=Object.fromEntries(Object.values(members).map(m=>[m.name,allTaskNames.map(name=>({name,
   money:calculateMoneyGains(gang,name,m),respect:computeRepGains(gang,name,m),wanted:computeWantedGains(gang,name,m)}))]));
  const warfare=gangWarfareContext(gang,lastOtherGangInfo?.gangs?lastOtherGangInfo:gangRivalsSnapshot,gangWarfareThreshold(),Date.now(),{detected:territoryTickDetected,paddingMs:territoryTickWaitPadding,intervalMs:updateInterval,restoreMs:postTickRestoreMs,periodMs:territoryTickTime,powerFocusEnabled:!options['disable-adaptive-growth']&&(options['power-focus']||!options['money-focus']),powerPriority:options['power-focus']===true,trainingFirst:gangTrainingFirst(),incomeFunding});
  purchaseFocusContext={goal:purchaseGoal,money,factionRep,respectToRep,assignments,locked,tolerance:gangWantedTolerance(gang,wantedPenaltyThreshold),otherCashRate,
   warfare,workFractions:gangWarfareWorkFractions(members,warfare,locked),bonusSeconds:Math.max(0,growthHorizon.bonusSeconds||0)};
  purchaseFocusQuote=gangPurchaseFocus({...purchaseFocusContext,rates,previous:priorQuote});
 }
 growthFocus=gangFocus({reputationFocus:options['reputation-focus'],moneyFocus:options['money-focus'],members:myGangMembers.length,
  factionRep:factionRep??0,requiredRep,money,respect:gang.respect,goal:options['disable-adaptive-growth']?null:purchaseGoal,purchaseForecast:purchaseFocusQuote,incomeFunding});
 const augmentationClose=!!purchaseGoal&&Number.isFinite(purchaseFocusQuote?.etaSeconds)&&purchaseFocusQuote.etaSeconds<=600;
 const powerTrainingAlways=options['power-training-always']===true&&!augmentationClose&&Number.isFinite(factionRep)&&factionRep>=requiredRep;
 const statOptions={...options,'power-training-always':powerTrainingAlways};
 if(options['training-first']===true&&options['power-focus']===true&&gangStatPriorityAllowed({preparation:preparationFor(gang),funding:incomeFunding,members:myGangMembers.length,options:statOptions}))growthFocus='stats';
 growthFocus=gangTerritoryDevelopmentFocus(gang,myGangMembers.length,growthFocus,options);
 // Bounded escape from the ninety-percent gate: a territory trend that cannot reach it before the
 // committed route ends, or one that has stopped moving, releases money instead of waiting forever.
 incomeEscape=null;
 try{
  const now=Date.now();let plan;try{plan=JSON.parse(ns.read('tasks/node-route-plan.json'));}catch{}
  const fresh=plan&&plan.nodeReset===resetInfo.lastNodeReset&&Number.isFinite(plan.at)&&plan.at<=now&&now-plan.at<=120000;
  incomeEscape=gangIncomeEscape({territory:gang.territory,trend:territoryTrend,routeRemainingMs:fresh?plan.routes?.[plan.selected]?.etaMs??null:null,now});
 }catch{incomeEscape=null;}
 if(growthFocus!=='money'&&incomeEscape?.allowed)growthFocus='money';
 const focusReason=incomeEscape?.allowed?'Income gate released ('+incomeEscape.reason+'); prioritizing '+growthFocus:
  !gangMoneyAllowed(gang)?'Broad gang income deferred until 90% territory; bounded funding exceptions enabled; prioritizing '+growthFocus:
  growthFocus==='stats'?'Prioritizing gang stat growth'+(powerTrainingAlways?' for sustained power':' until safe clash readiness')+'; retaining a cash producer':null;
 if(focusReason&&updateGrowthFocus.statReason!==focusReason)ns.print?.('INFO: '+focusReason);updateGrowthFocus.statReason=focusReason;
 const incomeReason=(!gangMoneyAllowed(gang)?'territory-locked':incomeFunding.reason)+':'+(incomeObservation.known?'measured':'sampling');
 if(updateGrowthFocus.incomeReason!==incomeReason){updateGrowthFocus.incomeReason=incomeReason;ns.print?.('INFO: Gang income priority: '+(!gangMoneyAllowed(gang)?'Broad income deferred; bounded funding exceptions enabled':incomeFunding.reason)+(Number.isFinite(incomeObservation.gangShare)?' (gang '+(incomeObservation.gangShare*100).toFixed(1)+'% of conservatively credited recurring income)':' (income sampling)'));}
 return growthFocus;
}
function refreshForecastWantedLimits(members,gang){
 const rates=Object.fromEntries(Object.values(members).map(m=>[m.name,allTaskStats[assignedTasks[m.name]||m.task]?computeWantedGains(gang,assignedTasks[m.name]||m.task,m):0]));
 const total=Object.values(rates).reduce((a,b)=>a+b,0),tolerance=gangWantedTolerance(gang,wantedPenaltyThreshold);
 forecastWantedLimits=Object.fromEntries(Object.entries(rates).map(([name,rate])=>[name,tolerance-(total-rate)]));
}
function memberBestValue(member,gang,shadow=null,forcedTask=null){
 const weight=shadow??(purchaseFocusQuote?.weight??gangObjectiveWeight(purchaseGoal));
 const rate=task=>{
  const money=calculateMoneyGains(gang,task,member)*5,respect=computeRepGains(gang,task,member)*5,wanted=computeWantedGains(gang,task,member)*5;
  const stats=growthFocus==='stats'?gangStatTaskRate(member,allTaskStats[task],projectGangMember):0;
  return {value:gangObjectiveValue({money,respect,stats},growthFocus,weight),task,money,respect,wanted};
 };
 if(options.manualTasks?.[member.name])return rate(options.manualTasks[member.name]);
 if(forcedTask&&allTaskStats[forcedTask])return rate(forcedTask);
 const defaultTraining='Train '+(isHackGang?'Hacking':'Combat');
 const bestTraining=growthFocus==='stats'?chooseGangStatTraining(member,allTaskStats,60,projectGangMember,defaultTraining,isHackGang):defaultTraining;
 let best=rate(bestTraining);
 for(const task of allTaskNames){
  if(task.startsWith('Train ')||task==='Territory Warfare')continue;
  const candidate=rate(task);
  if(candidate.wanted/5>(forecastWantedLimits[member.name]??Infinity))continue;
  if(candidate.value>best.value)best=candidate;
 }return best;
}
function gangWarfareThreshold(){return options['warfare-win-chance'];}
function gangTrainingFirst(){return options['training-first']===true&&options['power-focus']===true&&!options['disable-adaptive-growth'];}
function preparationFor(gang){return gangPreparationStatus(gang,lastOtherGangInfo?.gangs?lastOtherGangInfo:gangRivalsSnapshot,gangWarfareThreshold(),Date.now(),gangTrainingFirst());}
async function refreshTrainingPlans(ns,members,gang){
 if(typeof zeroGangSoftcap!=='undefined'&&zeroGangSoftcap){
  const changed=Object.keys(trainingPlans||{}).length>0||Object.keys(trainingEpisodes||{}).length>0||Object.keys(ascensionRecoveries||{}).length>0||trainingReference.length>0||!!wantedPreparation;
  trainingPlans={};trainingForecasts={};trainingEpisodes={};ascensionRecoveries={};trainingReference=[];wantedPreparation=null;
  trainingDiagnostics={model:'softcap-zero',recruitmentSprint:false};
  if(changed)await saveGangTraining(ns);
  return;
 }
 if(options['disable-adaptive-growth'])return;
 trainingPlans={};trainingForecasts={};
 if(wantedPreparation){trainingReference=[];trainingPlans=Object.fromEntries(myGangMembers.map(n=>[n,false]));trainingDiagnostics={model:activeWantedPreparation()?'wanted-preparation':'ascension-review',recruitmentSprint:false,until:wantedPreparation.until};return;}
 const preparation=preparationFor(gang);
 const phase=preparation.reason;if(phase!==lastPreparationReason){lastPreparationReason=phase;log(ns,'INFO: '+phase+(Number.isFinite(preparation.minimum)?' (lowest clash chance '+(preparation.minimum*100).toFixed(1)+'%, target '+(preparation.target*100).toFixed(1)+'%)':''),false);}
 const fundingRelease=releaseGangIncomeTraining(trainingEpisodes,incomeFunding);trainingEpisodes=fundingRelease.episodes;
 const released=releaseGangPreparationTraining(trainingEpisodes,preparation);trainingEpisodes=released.episodes;released.changed ||= fundingRelease.changed;
 const task=allTaskStats['Train '+(isHackGang?'Hacking':'Combat')],at=Date.now(),previousRecoveries=JSON.stringify(ascensionRecoveries);
 for(const [name,recovery]of Object.entries(ascensionRecoveries))if(!members[name]||recovery.resetAt!==lastMemberReset[name]||recovery.until<=at)delete ascensionRecoveries[name];
 const values=Object.fromEntries(Object.values(members).map(member=>[member.name,memberBestValue(member,gang)]));
 const rows=[],recoveryUntil={},recoveryTasks={};
 for(const member of Object.values(members)){
  if(options.manualTasks?.[member.name]){delete trainingEpisodes[member.name];delete ascensionRecoveries[member.name];continue;}
  const current=values[member.name],resetAt=lastMemberReset[member.name]??0;
  const elapsed=at-resetAt,maximum=options['min-training-ticks']*territoryTickTime;
  const permitted=elapsed<maximum||!options['no-training'];
  const recovery=ascensionRecoveries[member.name],recovering=recovery?.resetAt===resetAt&&recovery.until>at;
  const cycle=trainingEpisodes[member.name],cycleActive=!options['no-training']&&!options['no-auto-ascending']&&cycle?.developmentCycle===true&&cycle.resetAt===resetAt&&cycle.until>at&&cycle.until-cycle.startedAt<=120000;
  const mandatory=cycleActive||recovering||elapsed<2000||permitted&&current.value<=0&&elapsed<maximum;
  if(mandatory)recoveryUntil[member.name]=cycleActive?(cycle.until-at)/1000:recovering?(recovery.until-at)/1000:Math.max(0,(current.value<=0?maximum:2000)-elapsed)/1000;
  if(mandatory){recoveryTasks[member.name]=gangTrainingTaskName(cycleActive?cycle.task:recovery?.task||assignedTasks[member.name],isHackGang);if(recovering)assignedTasks[member.name]=recoveryTasks[member.name];}
  rows.push({name:member.name,value:current.value,resetAt,mandatory,permitted,urgent:false});
 }
 const context=purchaseTimingContext||purchaseFocusContext,goals=[];
 if(myGangMembers.length<12&&gang.respectForNextRecruit>gang.respect)
  goals.push({name:'recruit',resource:'respect',amount:gang.respectForNextRecruit-gang.respect});
 if(context){
  const cash=Math.max(0,context.goal.cost-context.money),rep=Math.max(0,context.goal.rep-context.factionRep);
  if(gangMoneyAllowed(gang)&&cash>0)goals.push({name:'augmentationCash',group:'augmentation',resource:'money',amount:cash});
  if(rep>0&&context.respectToRep>0)goals.push({name:'augmentationReputation',group:'augmentation',resource:'respect',amount:rep/context.respectToRep});
 }
 const active=rows.filter(row=>trainingEpisodes[row.name]?.until>at&&trainingEpisodes[row.name].resetAt===row.resetAt);
 const activeTraining=gangCommittedTraining(trainingEpisodes,members,lastMemberReset,at).filter(p=>active.some(row=>row.name===p.name));
 const ascensionRecovering=Object.values(ascensionRecoveries).some(recovery=>recovery.until>at);
 const candidates=rows.filter(row=>(!ascensionRecovering||options['power-focus'])&&row.permitted&&!row.mandatory&&!row.urgent&&(!active.length||active.some(a=>a.name===row.name))).map(row=>row.name);
 const weight=purchaseFocusQuote?.weight??gangObjectiveWeight(purchaseGoal);
 const crew=candidates.length?forecastGangCrewTraining({members,gang,training:task,mixedTraining:options['power-focus']===true,trainingOptions:['Train Combat','Train Hacking','Train Charisma'],allowJointTraining:true,activeTraining,growthFirst:true,prioritizeWeakTraining:true,recruitmentSprint:myGangMembers.length<12,isHackGang,tasks:allTaskStats,assignments:assignedTasks,fixedTasks:options.manualTasks||{},
  evaluate:(m,state,forced)=>memberBestValue(m,state,weight,forced),names:candidates,recoveryUntil,recoveryTasks,committedTraining:gangCommittedTraining(ascensionRecoveries,members,lastMemberReset,at),warfare:gangWarfareContext(gang,lastOtherGangInfo?.gangs?lastOtherGangInfo:gangRivalsSnapshot,gangWarfareThreshold(),Date.now(),{detected:territoryTickDetected,paddingMs:territoryTickWaitPadding,intervalMs:updateInterval,restoreMs:postTickRestoreMs,periodMs:territoryTickTime,powerFocusEnabled:!options['disable-adaptive-growth']&&(options['power-focus']||!options['money-focus']),powerPriority:options['power-focus']===true,trainingFirst:gangTrainingFirst(),incomeFunding}),
  horizonSeconds:growthHorizon.seconds,bonusSeconds:growthHorizon.bonusSeconds,goals,otherCashRate:context?.otherCashRate||0,
  maxPlanningMs:150,maxSimulations:60,valuationOffset:trainingValuationCursor}):{forecasts:{},diagnostics:{model:'whole-crew',simulations:0},nextOffset:trainingValuationCursor};
 trainingValuationCursor=crew.nextOffset;trainingDiagnostics={...crew.diagnostics,preparation};
 for(const row of rows){row.forecast=crew.forecasts[row.name]||{train:false,window:0};trainingForecasts[row.name]=row.forecast;}
 const previousEpisodes=JSON.stringify(trainingEpisodes);
 const plan=planGangTrainingBursts(rows,trainingEpisodes,at,crew.jointPlan,{growthFirst:true,preparation:preparation.active});
 trainingPlans=plan.plans;trainingEpisodes=plan.episodes;
 trainingReference=gangCommittedTraining(trainingEpisodes,members,lastMemberReset,at).filter(p=>trainingPlans[p.name]&&!rows.find(row=>row.name===p.name)?.mandatory);
 for(const [name,episode]of Object.entries(trainingEpisodes))if(trainingPlans[name]&&episode.until>at&&episode.task)assignedTasks[name]=episode.task;
 if(released.changed||JSON.stringify(trainingEpisodes)!==previousEpisodes||JSON.stringify(ascensionRecoveries)!==previousRecoveries)await saveGangTraining(ns);
 for(const row of rows)trainingForecasts[row.name].reason=plan.reasons[row.name];
}
function activeWantedPreparation(name=null){
 if(options['disable-adaptive-growth']||options['no-auto-ascending']||!wantedPreparation)return null;
 const p=restoreGangWantedPreparation({nodeReset:resetInfo.lastNodeReset,augReset:resetInfo.lastAugReset,wantedPreparation},resetInfo,myGangMembers,lastMemberReset);
 return p&&(name===null||name===p.member)?p:null;
}
function memberProtectedTask(name){
 if(options.manualTasks?.[name])return options.manualTasks[name];
 if(typeof zeroGangSoftcap!=='undefined'&&zeroGangSoftcap)return null;
 if(activeWantedPreparation(name))return 'Vigilante Justice';
 return memberNeedsTraining(name)?gangTrainingScheduleTask(ascensionRecoveries[name])||gangTrainingScheduleTask(trainingEpisodes[name])||gangTrainingTaskName(assignedTasks[name],isHackGang):null;
}
function memberRecoveryProtected(name){
 if(typeof zeroGangSoftcap!=='undefined'&&zeroGangSoftcap)return !!options.manualTasks?.[name];
 return !!options.manualTasks?.[name]||!!activeWantedPreparation(name)||
  gangTrainingRequired(lastMemberReset[name],Date.now(),options['min-training-ticks'],territoryTickTime)||
  ascensionRecoveries[name]?.until>Date.now();
}
function expectedAscensionAt(name){
 const now=Date.now(),p=expectedAscensions[name],episode=trainingEpisodes[name];
 const times=[p&&Number.isFinite(p.at)&&p.at<=now&&now-p.at<120000&&Number.isFinite(p.until)&&p.until>=p.at&&p.until<=p.at+120000?p.until:null,
  episode?.developmentCycle&&episode.until>now?episode.until:null,wantedPreparation?.target===name?wantedPreparation.until:null].filter(Number.isFinite);
 return times.length?Math.min(...times):null;
}
function memberNeedsTraining(name){
 if(typeof zeroGangSoftcap!=='undefined'&&zeroGangSoftcap)return false;
 if(!options['disable-adaptive-growth']&&typeof trainingPlans[name]==='boolean')return trainingPlans[name];
 return gangTrainingRequired(lastMemberReset[name],Date.now(),options['min-training-ticks'],territoryTickTime);
}

/** A successful completed controller pass renews the lease; a hung pass cannot keep it alive. */
async function renewWarfareLease(ns){
 const now=Date.now();let previous;try{previous=JSON.parse(ns.read('tasks/gang-warfare-lease.json'));}catch{}
 if(previous?.ownerPid===ns.pid&&now-previous.at<2000)return;
 const tasks=Object.fromEntries(Object.entries(assignedTasks).filter(([name,task])=>task!=='Territory Warfare'&&!options.manualTasks?.[name]));
 await ns.write('tasks/gang-warfare-lease.json',JSON.stringify({at:now,expiresAt:now+60000,ownerPid:ns.pid,nodeReset:resetInfo.lastNodeReset,augReset:resetInfo.lastAugReset,faction:myGangFaction,conditionalAggression:options['aggressive-warfare']===true&&gangWarfareThreshold()===.7&&!options['disable-attrition'],tasks}),'w');
}
function gangRecoveryStatus(gang,members){
 const warfare=gangWarfareContext(gang,lastOtherGangInfo?.gangs?lastOtherGangInfo:gangRivalsSnapshot,gangWarfareThreshold(),Date.now());
 const locked=myGangMembers.filter(n=>memberProtectedTask(n));
 return gangTerritoryRecovery(warfare,gangWarfarePowerPerTick(members,gang.territory,warfare.clashChance??0,locked),gangWarfareReadyDelay,growthHorizon.seconds,growthHorizon.bonusSeconds||0);
}

/** Preserve manual work and mandatory recovery; exposed optional trainees share one guarded slot. */
async function prepareGangPowerPulse(ns,gang){
 const snapshot=await getNsDataThroughFile(ns,'({gang:ns.gang.getGangInformation(),rivals:ns.gang.getAllGangInformation(),members:Object.fromEntries(JSON.parse(ns.args[0]).map(n=>[n,ns.gang.getMemberInformation(n)])),at:Date.now()})','/Temp/gang-pulse-snapshot.txt',[JSON.stringify(myGangMembers)]);
 gang=snapshot.gang;
 const members=snapshot.members,at=Date.now(),pulseTraining={};
 const warfare=gangWarfareContext(gang,{at:snapshot.at,faction:gang.faction,gangs:snapshot.rivals},gangWarfareThreshold(),at,{detected:territoryTickDetected,paddingMs:territoryTickWaitPadding,intervalMs:updateInterval,restoreMs:postTickRestoreMs,periodMs:territoryTickTime,powerFocusEnabled:!options['disable-adaptive-growth']&&(options['power-focus']||!options['money-focus']),powerPriority:options['power-focus']===true,trainingFirst:gangTrainingFirst(),incomeFunding});
 for(const [name,member]of Object.entries(members)){
  const episode=trainingEpisodes[name];
  pulseTraining[name]=!options['disable-adaptive-growth']&&!options['no-training']&&!options.manualTasks?.[name]&&!activeWantedPreparation(name)&&!(ascensionRecoveries[name]?.until>at)&&!episode?.developmentCycle&&at-(lastMemberReset[name]||0)>=2000&&
   episode?.until>at&&gangTraineePulse(member,allTaskStats[episode.task],warfare,growthHorizon.seconds,growthHorizon.bonusSeconds||0,projectGangMember);
 }
 const selected=selectGangTraineePulses(pulseTraining,members,warfare),name=Object.keys(selected).find(n=>selected[n]);
 let traineePulseQuote=null;
 if(warfare.clashChance>0&&name){
  const episode=trainingEpisodes[name],assessment=assessGangTraineePulse(members[name],allTaskStats[episode.task],warfare,growthHorizon.seconds,growthHorizon.bonusSeconds||0,projectGangMember);
  const fields=['hack','str','def','dex','agi','cha'].flatMap(k=>[k,k+'_exp',k+'_mult',k+'_asc_mult']);
  traineePulseQuote={version:1,at,expiresAt:Math.min(at+2000,territoryNextTick),targetTickAt:territoryNextTick,ownerPid:ns.pid,nodeReset:resetInfo.lastNodeReset,augReset:resetInfo.lastAugReset,name,task:episode.task,episodeUntil:episode.until,faction:gang.faction,power:gang.power,territory:gang.territory,member:Object.fromEntries(fields.map(k=>[k,members[name][k]])),...assessment};
 }
 await ns.write('tasks/gang-trainee-pulse.json',JSON.stringify({at,ownerPid:ns.pid,nodeReset:resetInfo.lastNodeReset,augReset:resetInfo.lastAugReset,eligible:Object.keys(pulseTraining).filter(n=>pulseTraining[n]),selected:Object.keys(selected).filter(n=>selected[n]),quote:traineePulseQuote}),'w');
 await updateMemberActivities(ns,members,'Territory Warfare',{...gang,pulseTraining:selected,traineePulseQuote});
}
