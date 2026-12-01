/** Diagnostic: compare combat-exp rates of crime vs gym and list sleeve tasks, to tasks/stat-gain-probe.json. @param {NS} ns */
export async function main(ns) {
  const out = {at: Date.now()};
  try {
    const p = ns.getPlayer(), f = ns.formulas.work;
    out.player = {city: p.city, money: p.money, skills: p.skills, exp: p.exp, karma: ns.heart.break(), mults: {str: p.mults.strength_exp, def: p.mults.defense_exp, dex: p.mults.dexterity_exp, agi: p.mults.agility_exp, crime: p.mults.crime_success}};
    out.work = ns.singularity.getCurrentWork();
    const cycles = 5; // gains are per game cycle (200 ms)
    out.crimes = {};
    for (const c of ['Shoplift', 'Rob Store', 'Mug', 'Larceny', 'Deal Drugs', 'Traffick Arms', 'Homicide', 'Grand Theft Auto', 'Kidnap', 'Assassination', 'Heist']) {
      const g = f.crimeGains(p, c), chance = ns.formulas.work.crimeSuccessChance(p, c), t = ns.singularity.getCrimeStats(c).time;
      out.crimes[c] = {chance, timeS: t / 1000, perSec: Object.fromEntries(['strExp', 'defExp', 'dexExp', 'agiExp'].map(k => [k, g[k] * chance * 1000 / t])), karmaPerSec: ns.singularity.getCrimeStats(c).karma * chance * 1000 / t};
    }
    out.gyms = {};
    for (const [gym, city] of [['Powerhouse Gym', 'Sector-12'], ['Millenium Fitness Gym', 'Volhaven'], ['Snap Fitness Gym', 'Aevum'], ['Iron Gym', 'Sector-12'], ['Crush Fitness Gym', 'Aevum']])
      for (const stat of ['str', 'def', 'dex', 'agi']) { const g = f.gymGains(p, stat, gym); out.gyms[gym + '/' + stat] = {city, perSec: (g.strExp + g.defExp + g.dexExp + g.agiExp) * cycles}; }
    out.sleeves = [];
    for (let i = 0; i < ns.sleeve.getNumSleeves(); i++) { const s = ns.sleeve.getSleeve(i); out.sleeves.push({i, task: ns.sleeve.getTask(i), shock: s.shock, sync: s.sync, skills: s.skills, city: s.city}); }
  } catch (e) { out.error = String(e); }
  ns.write('tasks/stat-gain-probe.json', JSON.stringify(out), 'w');
}
