import {setScriptPaused} from './automation-control.js';
/** Remote API helper: clear a script's pause flag without starting it, so its normal launcher picks it up.
 *  run clear-pause.js SCRIPT  @param {NS} ns */
export async function main(ns) {
    const script = String(ns.args[0] ?? '');
    if (!script) return ns.tprint('Usage: run clear-pause.js SCRIPT');
    await setScriptPaused(ns, script, false);
    // Some readers use the full path (remote-control/paused/Tasks/ram-manager.js.txt) rather than pauseFile's basename.
    const raw = 'remote-control/paused/' + script.replace(/^\/+/, '');
    for (const file of [raw + '.txt', raw + '.scope.json']) if (ns.fileExists(file, 'home')) ns.rm(file, 'home');
    ns.tprint(`Cleared the pause flag for ${script}.`);
}
