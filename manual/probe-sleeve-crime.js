/** Diagnostic: sleeve crime success chances and karma rates to tasks/sleeve-crime-probe.json. @param {NS} ns */
export async function main(ns) {
  const out = {at: Date.now(), sleeves: []};
  try {
    for (let i = 0; i < ns.sleeve.getNumSleeves(); i++) {
      const s = ns.sleeve.getSleeve(i), row = {i, shock: s.shock, skills: s.skills, crimes: {}};
      for (const c of ['Shoplift', 'Mug', 'Larceny', 'Deal Drugs', 'Homicide']) {
        const chance = ns.formulas.work.crimeSuccessChance(s, c), st = ns.singularity.getCrimeStats(c);
        row.crimes[c] = {chance, karmaPerSec: st.karma * chance * 1000 / st.time};
      }
      out.sleeves.push(row);
    }
  } catch (e) { out.error = String(e); }
  ns.write('tasks/sleeve-crime-probe.json', JSON.stringify(out), 'w');
}
