/** Diagnostic: write darknet instability and frozen/backdoored counts to tasks/dnet-instability.json. @param {NS} ns */
export async function main(ns) {
  let instability = null; try { instability = ns.dnet.getDarknetInstability(); } catch (e) { instability = String(e); }
  ns.write('tasks/dnet-instability.json', JSON.stringify({at: Date.now(), instability}), 'w');
}
