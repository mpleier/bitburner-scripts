export const charismaAssistGoalFile = 'tasks/dnet-charisma-goal.json';
export const charismaAssistClass = 'Leadership';
export const charismaAssistStudySeconds = 60;
// LocationsMetadata.ts: Rothman (Sector-12) costMult 3 expMult 2; Summit (Aevum) 4/3; ZB (Volhaven) 5/4.
// Leadership base earnings: money -320 per cycle, chaExp 4. Per second: class exp rate = 4 * expMult,
// cost = 320 * costMult. ZB has both the best rate and the best cost per charisma XP.
export const charismaAssistUniversities = [
  { city: 'Sector-12', location: 'Rothman University', enumKey: 'Sector12RothmanUniversity', costMult: 3, expMult: 2 },
  { city: 'Aevum', location: 'Summit University', enumKey: 'AevumSummitUniversity', costMult: 4, expMult: 3 },
  { city: 'Volhaven', location: 'ZB Institute of Technology', enumKey: 'VolhavenZBInstituteOfTechnology', costMult: 5, expMult: 4 },
];

/** Native PersonObjects/formulas/skill.ts calculateExp. */
export function charismaExpForSkill(skill, mult = 1) {
  if (!Number.isFinite(skill) || !Number.isFinite(mult) || mult <= 0) return null;
  const value = Math.exp((skill / mult + 200) / 32) - 534.6;
  return Number.isFinite(value) && value > 0 ? value : 0;
}

/** A goal is usable only while fresh, inside the current reset epochs, and still above the player's charisma. */
export function validCharismaGoal(goal, reset, currentCharisma, now = Date.now()) {
  if (!goal || typeof goal !== 'object' || goal.version !== 1 || goal.state !== 'target') return false;
  if (!Number.isFinite(goal.nodeReset) || !Number.isFinite(goal.augReset)) return false;
  if (!reset || goal.nodeReset !== reset.lastNodeReset || goal.augReset !== reset.lastAugReset) return false;
  if (!Number.isFinite(goal.at) || !Number.isFinite(goal.expiresAt) || goal.at > now || goal.expiresAt <= now) return false;
  if (!Number.isFinite(goal.target) || goal.target <= 0) return false;
  return Number.isFinite(currentCharisma) && currentCharisma < goal.target;
}

/** Reputation targets that are critical or close enough to completion that their owner should not be reassigned. */
export function repTargetNearCompletion(target) {
  if (!target || typeof target !== 'object') return false;
  if (target.priority === 0 || target.aboutToFinish === true || target.almostDone === true || target.nearCompletion === true) return true;
  const required = Number(target.requiredRep ?? target.required ?? target.repRequired ?? target.neededRep);
  if (!(required > 0) || !Number.isFinite(required)) return false;
  const deficitValue = target.deficit ?? target.remainingRep ?? target.remaining ??
    (target.rep != null ? required - Number(target.rep) : undefined);
  const deficit = Number(deficitValue);
  if (Number.isFinite(deficit) && deficit >= 0) return deficit <= required * 0.1;
  const remainingFraction = Number(target.remainingFraction);
  return Number.isFinite(remainingFraction) && remainingFraction >= 0 && remainingFraction <= 0.1;
}

export function charismaCourseQuotes(studyMult = 1) {
  const mult = Number.isFinite(Number(studyMult)) && Number(studyMult) > 0 ? Number(studyMult) : 1;
  return charismaAssistUniversities.map((university) => ({
    ...university,
    class: charismaAssistClass,
    expPerSecond: 4 * university.expMult * mult,
    costPerSecond: 320 * university.costMult,
  })).sort((a, b) => b.expPerSecond - a.expPerSecond || a.costPerSecond - b.costPerSecond);
}

/** Pick the highest-rate university the available cash (above reserve) can fund for the short study horizon. */
export function chooseCharismaCourse({ money, reserve = 0, sleeves = 1, studyMult = 1 } = {}) {
  const reserveCash = Number.isFinite(Number(reserve)) ? Math.max(0, Number(reserve)) : 0;
  const available = Number.isFinite(Number(money)) ? Math.max(0, Number(money) - reserveCash) : Infinity;
  const count = Math.max(1, Number.isFinite(Number(sleeves)) ? Math.floor(Number(sleeves)) : 1);
  for (const quote of charismaCourseQuotes(studyMult)) {
    if (!Number.isFinite(available)) return { ...quote, maxAffordable: count };
    const perSleeve = quote.costPerSecond * charismaAssistStudySeconds;
    if (available >= perSleeve) return { ...quote, maxAffordable: Math.max(1, Math.floor(available / perSleeve)) };
  }
  return null;
}

/** Native SleeveClassWork/applySleeveGains: the player receives sync% of the sleeve's shock-scaled class XP,
 * without the player's own XP multipliers, so each synchronized sleeve adds 4 * expMult * sleeve.mult *
 * (sync/100) * shockBonus player charisma XP per second. */
export function sleeveCharismaXpPerSecond(sleeve, course) {
  if (!sleeve || !course) return 0;
  const shock = Math.max(0, Math.min(100, Number(sleeve.shock) || 0));
  const sync = Math.max(0, Math.min(100, Number(sleeve.sync) || 0));
  if (shock !== 0 || sync < 100) return 0;
  const expMult = Number.isFinite(Number(sleeve.mults?.charisma_exp)) ? Math.max(0, Number(sleeve.mults.charisma_exp)) : 1;
  return 4 * course.expMult * expMult * ((100 - shock) / 100) * (sync / 100);
}

/** Assign healthy spare sleeves to Leadership for an active labyrinth charisma goal.
 * Reserved sleeves (urgent startup, Bladeburner, follow-player), critical reputation and near-complete
 * reputation targets keep their workers; other non-charisma work is paused while the marginal charisma
 * XP shortens the player's remaining time to the labyrinth. Returns no assignments once the goal is met/stale. */
export function planSleeveCharismaAssist({
  goal = null,
  reset = {},
  player = {},
  charismaLevelMultiplier = 1,
  sleeves = [],
  actualTasks = [],
  protectedSleeves = [],
  reputationAssignments = {},
  gangKarmaPending = false,
  worldDaemonPriority = false,
  money,
  reserve = 0,
  options = {},
  now = Date.now(),
} = {}) {
  const rawTarget = goal?.target;
  const target = rawTarget != null && Number.isFinite(Number(rawTarget)) ? Number(rawTarget) : null;
  const empty = (state, reason) => ({ active: false, state, reason, target, course: null, assignments: {} });
  if (options['disable-charisma-assist'] || options['no-charisma-assist'] || options['disable-training'])
    return empty('disabled', 'Charisma assist is disabled');
  if (!goal || typeof goal !== 'object')
    return empty('inactive', 'No charisma goal is published');
  if (goal.state === 'no-value')
    return empty('no-value', typeof goal.reason === 'string' && goal.reason ? goal.reason : 'The labyrinth has no valued rewards in this BitNode');
  const current = Number(player?.skills?.charisma);
  if (!validCharismaGoal(goal, reset, current, now))
    return empty(Number.isFinite(current) && goal && Number.isFinite(Number(goal.target)) && current >= Number(goal.target) ? 'complete' : 'inactive', 'No fresh charisma goal above current charisma');
  if (gangKarmaPending) return empty('protected', 'Gang karma milestone has priority');
  const mult = (Number.isFinite(Number(player?.mults?.charisma)) ? Number(player.mults.charisma) : 1) *
    (Number.isFinite(Number(charismaLevelMultiplier)) ? Number(charismaLevelMultiplier) : 1);
  if (!(mult > 0)) return empty('inactive', 'Charisma cannot grow with a zero level multiplier');
  const course = chooseCharismaCourse({ money, reserve, sleeves: sleeves.length });
  if (!course) return empty('unaffordable', 'University cost exceeds available cash above reserve');

  const protectedSet = new Set((Array.isArray(protectedSleeves) ? protectedSleeves : []).map(Number).filter(Number.isInteger));
  for (const [key, rep] of Object.entries(reputationAssignments || {})) {
    const index = Number(key);
    if (Number.isInteger(index) && rep && (worldDaemonPriority && rep.priority === 0 || repTargetNearCompletion(rep))) protectedSet.add(index);
  }

  const requiredExp = charismaExpForSkill(target, mult);
  if (requiredExp === null) return empty('inactive', 'Invalid charisma XP formula inputs');
  const expNow = Number(player?.exp?.charisma);
  const currentExp = Number.isFinite(expNow) ? expNow : charismaExpForSkill(current, mult) ?? 0;
  const remainingXp = Math.max(1, requiredExp - currentExp);
  const playerRate = 4 * course.expMult * Math.max(0, Number(player?.mults?.charisma_exp ?? 1));
  const baselineRate = playerRate > 0 ? playerRate : 4 * course.expMult;

  const candidates = [];
  for (let i = 0; i < sleeves.length; i++) {
    if (protectedSet.has(i)) continue;
    const sleeve = sleeves[i];
    const rate = sleeveCharismaXpPerSecond(sleeve, course);
    if (!(rate > 0)) continue;
    const rep = reputationAssignments[i];
    const foregoneSeconds = Number.isFinite(Number(rep?.remainingSeconds)) ? Math.max(0, Number(rep.remainingSeconds)) : 0;
    candidates.push({ index: i, rate, foregoneSeconds });
  }
  candidates.sort((a, b) => b.rate - a.rate || a.index - b.index);
  const assignments = {};
  let rateSoFar = baselineRate;
  let assigned = 0;
  for (const candidate of candidates) {
    if (assigned >= course.maxAffordable) break;
    const before = remainingXp / rateSoFar;
    const after = remainingXp / (rateSoFar + candidate.rate);
    const marginalSecondsSaved = before - after;
    if (!(marginalSecondsSaved > 0) || candidate.foregoneSeconds > marginalSecondsSaved) continue;
    assignments[candidate.index] = {
      course,
      target,
      charismaPerSecond: candidate.rate,
      marginalSecondsSaved,
      remainingXp,
    };
    rateSoFar += candidate.rate;
    assigned++;
  }
  return {
    active: assigned > 0,
    state: assigned > 0 ? 'active' : 'no-spare-sleeves',
    reason: assigned > 0 ? 'Spare sleeves study Leadership for the labyrinth charisma goal' : 'No spare healthy sleeve is available',
    target,
    course,
    remainingXp,
    etaSeconds: assigned > 0 ? remainingXp / rateSoFar : null,
    assignments,
  };
}
