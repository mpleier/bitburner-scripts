import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as stat from '../gang-stat-policy.js';
import {projectGangMember} from '../gang-policy.js';

const keys = ['hack', 'str', 'def', 'dex', 'agi', 'cha'];
const member = (name, patch = {}) => ({
 name, task: 'Mug People', earnedRespect: 0, upgrades: [], augmentations: [],
 ...Object.fromEntries(keys.flatMap(k => [[k + '_exp', 0], [k + '_mult', 1], [k + '_asc_mult', 1]])),
 ...patch,
});
const tasks = {
 'Train Combat': {name: 'Train Combat', difficulty: 100, strWeight: 25, defWeight: 25, dexWeight: 25, agiWeight: 25},
 'Train Hacking': {name: 'Train Hacking', difficulty: 45, hackWeight: 100},
 'Train Charisma': {name: 'Train Charisma', difficulty: 8, chaWeight: 100},
 'Mug People': {name: 'Mug People', difficulty: 1, strWeight: 25, defWeight: 25, dexWeight: 25, agiWeight: 10, chaWeight: 15, baseRespect: 0.00005, baseWanted: 0.00005, baseMoney: 3.6},
 'Deal Drugs': {name: 'Deal Drugs', difficulty: 3.5, agiWeight: 20, dexWeight: 20, chaWeight: 60, baseRespect: 0.00006, baseWanted: 0.002, baseMoney: 15},
 'Ransomware': {name: 'Ransomware', difficulty: 1, hackWeight: 100, baseRespect: 0.00005, baseWanted: 0.0001, baseMoney: 3},
 'Phishing': {name: 'Phishing', difficulty: 3.5, hackWeight: 85, chaWeight: 15, baseRespect: 0.00008, baseWanted: 0.003, baseMoney: 7.5},
 'Vigilante Justice': {name: 'Vigilante Justice', difficulty: 1, baseWanted: -0.001},
 'Territory Warfare': {name: 'Territory Warfare', difficulty: 5, strWeight: 20, defWeight: 20, dexWeight: 20, agiWeight: 20},
};

test('a single GangSoftcap <= 0 detector disables money and forces respect focus', () => {
 assert.equal(typeof stat.gangSoftcapZero, 'function');
 for (const value of [0, -0, -0.5, {GangSoftcap: 0}]) assert.equal(stat.gangSoftcapZero(value), true, JSON.stringify(value));
 for (const value of [1, 0.3, NaN, undefined, null, {GangSoftcap: 0.5}]) assert.equal(stat.gangSoftcapZero(value), false, String(value));
 assert.equal(stat.gangMoneyAllowed({territory: 1}), true);
 assert.equal(stat.gangMoneyAllowed({territory: 1}, true), false);
 assert.equal(stat.gangTerritoryDevelopmentFocus({territory: 1}, 12, 'money', {'money-focus': true}), 'money');
 assert.equal(stat.gangTerritoryDevelopmentFocus({territory: 1}, 12, 'money', {'money-focus': true}, true), 'respect');
});

test('softcap-0 picks the lowest-wanted productive task with positive base respect', () => {
 assert.equal(typeof stat.gangSoftcapZeroTask, 'function');
 const combat = ['Train Combat', 'Mug People', 'Deal Drugs', 'Vigilante Justice', 'Territory Warfare'];
 assert.equal(stat.gangSoftcapZeroTask(tasks, combat), 'Mug People');
 const hacking = ['Train Hacking', 'Ransomware', 'Phishing', 'Vigilante Justice'];
 assert.equal(stat.gangSoftcapZeroTask(tasks, hacking), 'Ransomware');
 assert.equal(stat.gangSoftcapZeroTask(tasks, ['Train Combat', 'Vigilante Justice', 'Territory Warfare']), null);
});

test('softcap-0 trains only until the chosen task has a positive respect stat weight', () => {
 assert.equal(typeof stat.gangSoftcapZeroTaskStatWeight, 'function');
 assert.equal(typeof stat.gangSoftcapZeroTrainingTask, 'function');
 assert.equal(typeof stat.planGangSoftcapZeroAssignments, 'function');
 const weak = projectGangMember(member('Weak'), null, 0);
 const strong = projectGangMember(member('Strong', {str_exp: 1e6, def_exp: 1e6, dex_exp: 1e6, agi_exp: 1e6}), null, 0);
 const justEnough = member('Ready', {hack: 5, str: 5, def: 5, dex: 5, agi: 5, cha: 5});
 const chosen = tasks['Mug People'];
 assert.ok(stat.gangSoftcapZeroTaskStatWeight(chosen, weak) <= 0);
 assert.ok(stat.gangSoftcapZeroTaskStatWeight(chosen, strong) > 0);
 const trained = stat.gangSoftcapZeroTrainingTask(weak, chosen, tasks, projectGangMember);
 assert.ok(['Train Combat', 'Train Hacking', 'Train Charisma'].includes(trained));
 assert.equal(stat.gangSoftcapZeroTrainingTask(strong, chosen, tasks, projectGangMember), null);
 assert.equal(stat.gangSoftcapZeroTrainingTask(justEnough, chosen, tasks, projectGangMember), null);
 const plan = stat.planGangSoftcapZeroAssignments({members: {Weak: weak, Strong: strong, Ready: justEnough}, taskStats: tasks, taskNames: Object.keys(tasks), project: projectGangMember});
 assert.equal(plan.task, 'Mug People');
 assert.ok(plan.training.Weak && ['Train Combat', 'Train Hacking', 'Train Charisma'].includes(plan.training.Weak));
 assert.equal(plan.assignments.Weak, plan.training.Weak);
 assert.equal(plan.assignments.Strong, 'Mug People');
 assert.equal(plan.assignments.Ready, 'Mug People');
 assert.equal(plan.training.Strong, undefined);
 assert.equal(plan.training.Ready, undefined);
 const afterTraining = projectGangMember(weak, tasks[plan.training.Weak], 1e6);
 const ready = stat.planGangSoftcapZeroAssignments({members: {Weak: afterTraining}, taskStats: tasks, taskNames: Object.keys(tasks), project: projectGangMember});
 assert.equal(ready.assignments.Weak, 'Mug People');
 assert.deepEqual(ready.training, {});
});

test('softcap-0 controller disables ascension and equipment, clears recovery and writes records', async () => {
 const source = readFileSync(new URL('../gangs.js', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
 assert.match(source, /import \{[^}]*gangSoftcapZero,planGangSoftcapZeroAssignments[^}]*\} from '\.\/gang-stat-policy\.js';/);
 assert.match(source, /multGangSoftcap = \(await tryGetBitNodeMultipliers\(ns\)\)\.GangSoftcap;\n\s*zeroGangSoftcap = gangSoftcapZero\(multGangSoftcap\);/);
 assert.match(source, /if\(typeof zeroGangSoftcap!=='undefined'&&zeroGangSoftcap\)\{ascensionDiagnostics=\{passAt:Date\.now\(\),reason:'Softcap zero: ascensions disabled'\}/);

 const ascendStart = source.indexOf('async function tryAscendMembers(');
 const ascendEnd = source.indexOf('\n/** @param {NS} ns\n * @param {{[gangMember: string]: GangMemberInfo;}} dictMembers', ascendStart);
 assert.ok(ascendStart > 0 && ascendEnd > ascendStart);
 const ascend = Function(`let zeroGangSoftcap=true,ascensionDiagnostics=null,expectedAscensions={},plannedAscensions=new Set();${source.slice(ascendStart, ascendEnd)};return async()=>{await tryAscendMembers({}, {}, {});return {ascensionDiagnostics,expectedAscensions,plannedAscensions};};`)();
 const ascension = await ascend();
 assert.match(ascension.ascensionDiagnostics.reason, /Softcap zero: ascensions disabled/);
 assert.equal(ascension.expectedAscensions && Object.keys(ascension.expectedAscensions).length, 0);

 const upgradeStart = source.indexOf('async function tryUpgradeMembers(');
 const upgradeEnd = source.indexOf('/** @param {NS} ns\n * Spawn a temporary taask', upgradeStart);
 assert.ok(upgradeStart > 0 && upgradeEnd > upgradeStart);
 const writes = [];
 const purchase = Function('ns', `let zeroGangSoftcap=true,equipmentDiagnostics=null,equipmentOpportunity=null,equipmentFundingQuote=null;const resetInfo={lastNodeReset:1,lastAugReset:2},growthHorizon={seconds:900},ascensionDiagnostics={passAt:1,reason:'Softcap zero: ascensions disabled'};${source.slice(upgradeStart, upgradeEnd)};return ()=>tryUpgradeMembers(ns, {});`)({pid: 7, write: async (file, data) => writes.push([file, JSON.parse(data)])});
 await purchase();
 const growth = writes.find(([file]) => file === 'tasks/gang-growth.json');
 const priority = writes.find(([file]) => file === 'tasks/gang-equipment-priority.json');
 assert.ok(growth && priority);
 assert.equal(growth[1].softcapZero, true);
 assert.equal(priority[1].enabled, false);
 assert.equal(writes.some(([file]) => /equipment|purchase/.test(file) && file !== 'tasks/gang-equipment-priority.json'), false);

 const plansStart = source.indexOf('async function refreshTrainingPlans(');
 const plansEnd = source.indexOf('\nfunction activeWantedPreparation(', plansStart);
 assert.ok(plansStart > 0 && plansEnd > plansStart);
 const refresh = Function(`let zeroGangSoftcap=true,trainingPlans={A:true},trainingForecasts={A:{}},trainingEpisodes={A:{task:'Train Combat'}},ascensionRecoveries={A:{until:1}},trainingReference=[{name:'A'}],wantedPreparation={member:'A'},trainingDiagnostics=null,saveCalls=0;const saveGangTraining=async()=>{saveCalls++;};${source.slice(plansStart, plansEnd)};return async()=>{await refreshTrainingPlans({}, {}, {});return {trainingPlans,trainingForecasts,trainingEpisodes,ascensionRecoveries,trainingReference,wantedPreparation,trainingDiagnostics,saveCalls};};`)();
 const cleared = await refresh();
 assert.deepEqual(cleared.trainingPlans, {});
 assert.deepEqual(cleared.trainingEpisodes, {});
 assert.deepEqual(cleared.ascensionRecoveries, {});
 assert.deepEqual(cleared.trainingReference, []);
 assert.equal(cleared.wantedPreparation, null);
 assert.equal(cleared.trainingDiagnostics.model, 'softcap-zero');
 assert.equal(cleared.saveCalls, 1);
 assert.match(source, /if\(typeof zeroGangSoftcap!=='undefined'&&zeroGangSoftcap\)\{\s*const planned=planGangSoftcapZeroAssignments\(\{members:dictMembers,taskStats:allTaskStats,taskNames:allTaskNames,project:projectGangMember\}\)/);
});
