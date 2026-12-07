import {cloudRunScript,cloudRunHosts} from '../cloud-run-policy.js';
/** Stop a script running on cloud-run hosts (args[0], e.g. daemon.js), and any cloud-run.js runner still starting it.
 *  Autopilot relaunches the script, copying the current files. Usage: run Tasks/stop-cloud-run.js daemon.js
 * @param {NS} ns */
export async function main(ns){
 const target=String(ns.args[0]||'').replace(/^\//,'');
 const procs=[...ns.ps('home').filter(p=>cloudRunScript(p)===target),
  ...cloudRunHosts(ns).flatMap(h=>ns.ps(h)).filter(p=>String(p.filename).replace(/^\//,'')===target)];
 for(const p of procs)ns.kill(p.pid);
 ns.tprint(`Stopped ${procs.length} cloud process(es) for ${target||'(no script given)'}.`);
}
