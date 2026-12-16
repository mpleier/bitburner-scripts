import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {
  charismaAssistGoalFile,
  validCharismaGoal,
  chooseCharismaCourse,
  planSleeveCharismaAssist,
  repTargetNearCompletion,
} from '../sleeve-charisma-assist-policy.js';

const reset = {lastNodeReset: 1, lastAugReset: 2};
const now = 1_000_000;
const goal = {version: 1, state: 'target', nodeReset: 1, augReset: 2, at: now - 10_000, expiresAt: now + 90_000, target: 2500, host: 'lab'};
const makeSleeve = (extra = {}) => ({shock: 0, sync: 100, city: 'Volhaven', skills: {charisma: 10}, mults: {charisma_exp: 1}, ...extra});
const basePlan = (overrides = {}) => ({
  goal,
  reset,
  now,
  player: {skills: {charisma: 287}, exp: {charisma: 1000}, mults: {charisma: 1, charisma_exp: 1}},
  charismaLevelMultiplier: 1,
  sleeves: Array.from({length: 8}, () => makeSleeve()),
  protectedSleeves: [],
  reputationAssignments: {},
  money: 1_000_000_000,
  reserve: 0,
  options: {},
  ...overrides,
});

test('active labyrinth goal assigns healthy spare sleeves to Leadership at the best university', () => {
  const plan = planSleeveCharismaAssist(basePlan());
  assert.equal(plan.active, true);
  assert.equal(plan.course.class, 'Leadership');
  assert.equal(plan.course.location, 'ZB Institute of Technology');
  assert.equal(plan.course.city, 'Volhaven');
  assert.equal(Object.keys(plan.assignments).length, 8);
  assert.equal(plan.assignments[0].course.class, 'Leadership');
  // ZB has the highest native rate and lowest cost per charisma XP among the three universities.
  const best = chooseCharismaCourse({money: 1e9, sleeves: 8});
  assert.equal(best.location, 'ZB Institute of Technology');
  assert.equal(best.expPerSecond, 16);
  assert.equal(best.costPerSecond, 1600);
});

test('shocked, unsynchronized and protected sleeves are left out while spare sleeves study', () => {
  const sleeves = [makeSleeve(), makeSleeve({shock: 1}), makeSleeve({sync: 50}), makeSleeve(), makeSleeve()];
  const plan = planSleeveCharismaAssist(basePlan({sleeves, protectedSleeves: [3]}));
  assert.deepEqual(Object.keys(plan.assignments).map(Number).sort(), [0, 4]);
});

test('no sleeves study when the goal is met, stale, reset-scoped to another epoch, or disabled', () => {
  const met = planSleeveCharismaAssist(basePlan({player: {skills: {charisma: 2500}, exp: {charisma: 1e9}, mults: {charisma: 1, charisma_exp: 1}}}));
  assert.equal(met.active, false);
  assert.equal(met.state, 'complete');
  assert.deepEqual(met.assignments, {});
  for (const patch of [
    {goal: {...goal, expiresAt: now - 1}},
    {goal: {...goal, at: now + 1}},
    {goal: {...goal, state: 'none'}},
    {goal: {...goal, nodeReset: 9}},
    {reset: {lastNodeReset: 9, lastAugReset: 2}},
    {reset: {lastNodeReset: 1, lastAugReset: 3}},
    {options: {'disable-charisma-assist': true}},
    {options: {'no-charisma-assist': true}},
    {options: {'disable-training': true}},
    {money: 0},
  ]) {
    const plan = planSleeveCharismaAssist(basePlan(patch));
    assert.equal(plan.active, false, JSON.stringify(patch));
    assert.deepEqual(plan.assignments, {}, JSON.stringify(patch));
  }
  assert.equal(validCharismaGoal(goal, reset, 287, now), true);
  assert.equal(validCharismaGoal(goal, reset, 2500, now), false);
  assert.equal(validCharismaGoal({...goal, augReset: 3}, reset, 287, now), false);
});

test('reserved and near-complete reputation targets keep their sleeves; other reputation work yields', () => {
  const nearFinish = {type: 'FACTION', name: 'Daedalus', priority: 1, workTypes: ['hacking'], requiredRep: 100_000, deficit: 5_000};
  const critical = {type: 'FACTION', name: 'NiteSec', priority: 0, workTypes: ['hacking'], requiredRep: 500_000, deficit: 400_000};
  const farTarget = {type: 'FACTION', name: 'CyberSec', priority: 1, workTypes: ['hacking'], requiredRep: 500_000, deficit: 450_000};
  assert.equal(repTargetNearCompletion(nearFinish), true);
  assert.equal(repTargetNearCompletion(critical), true);
  assert.equal(repTargetNearCompletion(farTarget), false);
  const plan = planSleeveCharismaAssist(basePlan({
    protectedSleeves: [0],
    reputationAssignments: {0: farTarget, 1: nearFinish, 2: critical, 3: farTarget},
  }));
  assert.deepEqual(Object.keys(plan.assignments).map(Number).sort(), [3, 4, 5, 6, 7]);
  assert.equal(plan.assignments[0], undefined);
  assert.equal(plan.assignments[1], undefined);
  assert.equal(plan.assignments[2], undefined);
});

test('gang karma keeps every sleeve and limited cash caps how many can afford the course', () => {
  const karma = planSleeveCharismaAssist(basePlan({gangKarmaPending: true}));
  assert.equal(karma.active, false);
  assert.deepEqual(karma.assignments, {});
  const capped = planSleeveCharismaAssist(basePlan({money: 96_000}));
  assert.equal(capped.course.location, 'ZB Institute of Technology');
  assert.equal(Object.keys(capped.assignments).length, 1);
});

test('sleeve.js reads the charisma goal and returns a Leadership university course task', async () => {
  const source = readFileSync(new URL('../sleeve.js', import.meta.url), 'utf8');
  assert.match(source, /import \{ charismaAssistGoalFile, planSleeveCharismaAssist \} from '\.\/sleeve-charisma-assist-policy\.js'/);
  assert.ok(source.includes(`['disable-charisma-assist', false]`));
  assert.ok(source.includes(`['no-charisma-assist', false]`));
  assert.match(source, /ns\.read\(charismaAssistGoalFile\)/);
  assert.match(source, /planSleeveCharismaAssist\(\{/);
  assert.match(source, /ns\.sleeve\.setToUniversityCourse\(ns\.args\[0\], ns\.args\[1\], ns\.args\[2\]\)/);
  assert.match(source, /assistCourse\.location/);

  const plan = planSleeveCharismaAssist(basePlan({sleeves: [makeSleeve()]}));
  const start = source.indexOf('async function pickSleeveTask(');
  const end = source.indexOf('/** Helper to prepare the shock recovery task', start);
  const keys = ['hacking', 'strength', 'defense', 'dexterity', 'agility', 'charisma'];
  const context = {
    startupPlan: {assignments: {}},
    lastSleeveHp: [],
    lastSleeveShock: [],
    worldDaemonPriority: false,
    reputationAssignments: {},
    options: {'min-shock-recovery': 0, 'shock-recovery': 0},
    bladeburnerSupportSleeves: new Set(),
    charismaAssist: plan,
    shockRecoveryTask: () => ['recovery'],
    crimeTask: async () => ['crime'],
    trainStats: keys.slice(1, 5),
    trainSmarts: ['hacking', 'charisma'],
    log: () => {},
    getNsDataThroughFile: async () => true,
    sleeveControlAllowed: () => true,
    achievementActionAllowed: () => true,
  };
  vm.runInNewContext(source.slice(start, end) + ';globalThis.pick=pickSleeveTask;', context);
  const sleeve = {shock: 0, sync: 100, city: 'Volhaven', hp: {current: 10}, skills: Object.fromEntries(keys.map(k => [k, 100])), mults: {}};
  const ns = {enums: {UniversityClassType: {algorithms: 'Algorithms', leadership: 'Leadership'}, CityName: {Volhaven: 'Volhaven', Sector12: 'Sector-12'}, LocationName: {VolhavenZBInstituteOfTechnology: 'ZB Institute of Technology'}}};
  const [task, command, args] = await context.pick(ns, {}, {}, 0, sleeve, true);
  assert.match(task, /study charisma \(ZB Institute of Technology\)/);
  assert.equal(command, 'ns.sleeve.setToUniversityCourse(ns.args[0], ns.args[1], ns.args[2])');
  assert.deepEqual([...args], [0, 'ZB Institute of Technology', 'Leadership']);
});

test('charisma assist stands down for an absent or no-value goal', () => {
  for (const badGoal of [null, {...goal, state: 'no-value', target: null, reason: 'BitNode zeros labyrinth rewards'}]) {
    const plan = planSleeveCharismaAssist(basePlan({goal: badGoal}));
    assert.equal(plan.active, false);
    assert.deepEqual(plan.assignments, {});
    assert.equal(plan.target, null);
  }
  const explicit = planSleeveCharismaAssist(basePlan({goal: {...goal, state: 'no-value', target: null, reason: 'BitNode zeros labyrinth rewards'}}));
  assert.equal(explicit.state, 'no-value');
  assert.equal(explicit.reason, 'BitNode zeros labyrinth rewards');
});
