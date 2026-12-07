import {cloudRunScript} from '../cloud-run-policy.js';
/** Stop the cloud-run.js runner(s) for a script (args[0], e.g. daemon.js); each runner kills its cloud copy on exit.
 *  Autopilot relaunches the script, copying the current files. Usage: run Tasks/stop-cloud-run.js daemon.js
 * @param {NS} ns */
export async function main(ns){
 const target=String(ns.args[0]||'').replace(/^\//,'');
 const runners=ns.ps('home').filter(p=>cloudRunScript(p)===target);
 for(const p of runners)ns.kill(p.pid);
 ns.tprint(`Stopped ${runners.length} cloud-run runner(s) for ${target||'(no script given)'}.`);
}