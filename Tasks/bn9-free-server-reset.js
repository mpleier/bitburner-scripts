/** Soft reset once at BN9 start so SF9.3's free hacknet server (lost at the first augmentation reset) cannot earn
 * Hacknet income under CHALLENGE_BN9. Launched by bootstrap-start.js; the soft reset relaunches bootstrap-start.js.
 * @param {NS} ns */
export async function main(ns) {
    const reset = ns.getResetInfo();
    if (reset.currentNode !== 9 || reset.lastAugReset !== reset.lastNodeReset) return;
    if (ns.hacknet.numNodes() === 0) return;
    ns.tprint('INFO: CHALLENGE_BN9: soft reset to drop the free starting hacknet server.');
    ns.singularity.softReset('bootstrap-start.js');
}
