/** Diagnostic: snapshot Bladeburner rank drivers to tasks/bladeburner-probe.json. @param {NS} ns */
export async function main(ns) {
  const b = ns.bladeburner, out = {at: Date.now()};
  try {
    out.rank = b.getRank(); out.sp = b.getSkillPoints(); out.city = b.getCity(); out.stamina = b.getStamina();
    out.current = b.getCurrentAction(); out.bonusTime = b.getBonusTime();
    out.skills = Object.fromEntries(b.getSkillNames().map(s => [s, {level: b.getSkillLevel(s), cost: b.getSkillUpgradeCost(s)}]));
    out.cities = Object.fromEntries(['Aevum', 'Chongqing', 'Sector-12', 'New Tokyo', 'Ishima', 'Volhaven'].map(c => [c, {chaos: b.getCityChaos(c), pop: b.getCityEstimatedPopulation(c), comms: b.getCityCommunities(c)}]));
    out.actions = [];
    for (const [type, names] of [['Contracts', b.getContractNames()], ['Operations', b.getOperationNames()]])
      for (const name of names) out.actions.push({type, name, chance: b.getActionEstimatedSuccessChance(type, name), count: b.getActionCountRemaining(type, name),
        level: b.getActionCurrentLevel(type, name), max: b.getActionMaxLevel(type, name), time: b.getActionTime(type, name), rep: b.getActionRepGain(type, name),
        successes: b.getActionSuccesses(type, name), autoLevel: b.getActionAutolevel(type, name), team: type === 'Operations' ? b.getTeamSize(type, name) : null});
    out.teamTotal = b.getTeamSize();
    const next = b.getBlackOpNames().find(n => b.getActionCountRemaining('Black Operations', n) > 0);
    if (next) out.nextBlackOp = {name: next, rank: b.getBlackOpRank(next), chance: b.getActionEstimatedSuccessChance('Black Operations', next), time: b.getActionTime('Black Operations', next)};
    const p = ns.getPlayer(); out.player = {skills: p.skills, mults: {bb_success: p.mults.bladeburner_success_chance, bb_max_stamina: p.mults.bladeburner_max_stamina, bb_stamina_gain: p.mults.bladeburner_stamina_gain, bb_analysis: p.mults.bladeburner_analysis}};
  } catch (e) { out.error = String(e); }
  ns.write('tasks/bladeburner-probe.json', JSON.stringify(out), 'w');
}
