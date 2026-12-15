/** Company-to-faction invite targets, matching work-for-factions invite rules. */
export const COMPANY_FACTION_REP_REQUIREMENT = 400000;
export const COMPANY_FACTION_BACKDOOR_DISCOUNT = 100000;

const companyFactions = {
  'Bachman & Associates': { faction: 'Bachman & Associates', server: 'b-and-a' },
  'ECorp': { faction: 'ECorp', server: 'ecorp' },
  'Clarke Incorporated': { faction: 'Clarke Incorporated', server: 'clarkinc' },
  'OmniTek Incorporated': { faction: 'OmniTek Incorporated', server: 'omnitek' },
  'NWO': { faction: 'NWO', server: 'nwo' },
  'Blade Industries': { faction: 'Blade Industries', server: 'blade' },
  'MegaCorp': { faction: 'MegaCorp', server: 'megacorp' },
  'KuaiGong International': { faction: 'KuaiGong International', server: 'kuai-gong' },
  'Fulcrum Technologies': { faction: 'Fulcrum Secret Technologies', server: 'fulcrumtech' },
  'Four Sigma': { faction: 'Four Sigma', server: '4sigma' },
};

export function companyFactionConfigs() {
  return Object.fromEntries(Object.entries(companyFactions).map(([company, config]) => [company, { ...config }]));
}

export function companyFactionConfig(companyName) {
  const config = companyFactions[companyName];
  return config ? { ...config } : null;
}

export function companyFactionRepRequirement(backdoored = false, base = COMPANY_FACTION_REP_REQUIREMENT) {
  return base - (backdoored ? COMPANY_FACTION_BACKDOOR_DISCOUNT : 0);
}

/** Self-contained target builder; also embedded into the sleeve.js target refresh worker. */
export function companyFactionTargets({ jobs = {}, companyReps = {}, backdoors = {}, joined = [], invited = [], companyConfigs = {} } = {}) {
  const joinedSet = new Set(Array.isArray(joined) ? joined : []);
  const invitedSet = new Set(Array.isArray(invited) ? invited : []);
  const targets = [];
  for (const name of Object.keys(jobs || {})) {
    const config = companyConfigs && Object.hasOwn(companyConfigs, name) ? companyConfigs[name] : null;
    if (!config || typeof config.faction !== 'string') continue;
    if (joinedSet.has(config.faction) || invitedSet.has(config.faction)) continue;
    const rep = Number(companyReps[name]);
    if (!Number.isFinite(rep)) continue;
    const requiredRep = 400000 - (backdoors && backdoors[config.server] === true ? 100000 : 0);
    if (rep < requiredRep) targets.push({ type: 'COMPANY', name, faction: config.faction, deficit: requiredRep - rep, requiredRep, priority: 2 });
  }
  return targets;
}
