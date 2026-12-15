import { achievementActionAllowed } from './achievement-policy.js';
import { registerAutomation, automationHeartbeat, maintenanceRequested } from './runtime-policy.js';
import { claimSpending } from './spending-policy.js';
import { isScriptPaused } from './automation-control.js';
import { maximumSleeves } from './sleeve-policy.js';
import { readSleeveMemoryPriority } from './sleeve-memory-priority-policy.js';
/** Buys sleeves and raises memory in BN10, without changing sleeve tasks. */
export function expandSleeves(ns, fraction = 1) {
  const reset = ns.getResetInfo();
  if (reset.currentNode !== 10) return { available: false, bought: 0, upgraded: 0 };
  // Memory is permanent BN10 progress. A transient maintenance/achievement
  // window must not strand an affordable memory upgrade.
  if(isScriptPaused(ns,'sleeve-expansion.js'))return {available:false,bought:0,upgraded:0};
  // New sleeves wait for maintenance/achievement windows; permanent memory
  // upgrades do not, so an affordable memory step is never stranded.
  const memoryPriority = readSleeveMemoryPriority(ns, reset);
  const canBuySleeve=!memoryPriority&&!maintenanceRequested(ns)&&achievementActionAllowed(ns,'sleeve');

  const reserve = memoryPriority ? 0 : Math.max(0, Number(ns.read('reserve.txt')) || 0);
  const budgetFraction = memoryPriority ? 1 : fraction;
  let remaining = Math.max(0, ns.getPlayer().money - reserve) * (Number.isFinite(budgetFraction) ? Math.max(0, Math.min(1, budgetFraction)) : 0);
  let bought = 0, upgraded = 0;
  const affordable = cost => Number.isFinite(cost) && cost > 0 && cost <= remaining && ns.getPlayer().money >= cost + reserve;
  if (canBuySleeve && ns.sleeve.getNumSleeves() < maximumSleeves(reset)) {
    const cost = ns.sleeve.getSleeveCost();
    if (affordable(cost)&&claimSpending(ns,"sleeveExpansion",cost)) {
      const before = ns.sleeve.getNumSleeves();
      ns.sleeve.purchaseSleeve();
      if (ns.sleeve.getNumSleeves() > before) { remaining -= cost; bought++; }
    }
  }
  // Memory only sets the starting sync after a BitNode reset (Sleeve.prestige -> max(memory,1)).
  // In BN10 that value is clamped to at least 25, so upgrades that do not raise max(25, memory) are wasted.
  const startSync = memory => reset.currentNode === 10 ? Math.max(25, memory) : Math.max(1, memory);
  const marginalCost = (index, memory) => {
    const cost = typeof ns.sleeve.getMemoryUpgradeCost === 'function' ? ns.sleeve.getMemoryUpgradeCost(index, 1) : NaN;
    return Number.isFinite(cost) && cost > 0 ? cost : 1e12 * Math.pow(1.02, memory - 1);
  };
  const candidates = new Map();
  for (let index = 0; index < ns.sleeve.getNumSleeves(); index++) {
    const memory = ns.sleeve.getSleeve(index).memory;
    if (!Number.isFinite(memory) || memory >= 100 || startSync(memory + 1) <= startSync(memory)) continue;
    const cost = marginalCost(index, memory);
    if (Number.isFinite(cost) && cost > 0) candidates.set(index, { index, memory, cost });
  }
  const nextMemoryCost = () => {
    let cheapest = Infinity;
    for (const item of candidates.values()) if (item.cost < cheapest) cheapest = item.cost;
    return cheapest;
  };
  while (candidates.size) {
    let best = null;
    for (const item of candidates.values()) if (!best || item.cost < best.cost) best = item;
    if (!best || !affordable(best.cost) || !claimSpending(ns, "sleeveExpansion", best.cost)) break;
    const before = ns.sleeve.getSleeve(best.index).memory;
    ns.sleeve.upgradeMemory(best.index, 1);
    const after = ns.sleeve.getSleeve(best.index).memory;
    if (after > before) { remaining -= best.cost; upgraded++; }
    if (after >= 100 || startSync(after + 1) <= startSync(after)) candidates.delete(best.index);
    else candidates.set(best.index, { index: best.index, memory: after, cost: marginalCost(best.index, after) });
  }
  let nextCost = nextMemoryCost();
  return { available: true, bought, upgraded, remaining, nextMemoryCost: Number.isFinite(nextCost) ? nextCost : null };
}

export async function main(ns) {
    if (isScriptPaused(ns, ns.getScriptName())) return;
  ns.disableLog('ALL');
  const options = ns.flags([['budget-fraction', 1]]);
  const fraction=Number(options['budget-fraction']);
  if(!Number.isFinite(fraction)||fraction<0||fraction>1)return ns.tprint('Sleeve expansion: budget-fraction must be between 0 and 1.');
  if ([...ns.ps('home'),...(()=>{try{ns.disableLog?.('scan');return ns.scan('home').filter(h=>h.startsWith('cloud-run')).flatMap(h=>ns.ps(h));}catch{return [];}})()].some(process => process.filename === ns.getScriptName() && process.pid !== ns.pid)) return;
  if (ns.getResetInfo().currentNode !== 10) return;
  registerAutomation(ns);
  while (!isScriptPaused(ns,ns.getScriptName())) {
    automationHeartbeat(ns);
    try {
      const result = expandSleeves(ns, Number(options['budget-fraction']));
      if (result.bought || result.upgraded) ns.print(`Sleeves: ${result.bought} purchased, ${result.upgraded} memory upgrades.`);
      else if (result.available && result.nextMemoryCost)
        ns.print(`Sleeve memory waiting: next upgrade costs $${Math.ceil(result.nextMemoryCost).toLocaleString('en-US')}; usable budget $${Math.floor(result.remaining).toLocaleString('en-US')}.`);
    } catch (error) { ns.print(`Sleeve expansion waiting: ${String(error)}`); }
    await ns.sleep(60_000);
  }
}
