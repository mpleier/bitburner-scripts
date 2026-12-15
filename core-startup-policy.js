import {isScriptPaused} from './automation-control.js';
const startupControllers=['bootstrap-start.js','autopilot.js','reliability-manager.js'];
/** Home RAM at which reliability-manager starts. On a fresh 128 GB home the four controllers took 118 GB, leaving no room
 *  for the casino, hacking or any manager. Until home grows, bootstrap-start restarts autopilot, and autopilot itself
 *  watches the casino, so the 24 GB supervisor waits for the first RAM upgrade. */
export const supervisorHomeRam=256;
export function supervisorDeferred(maximum) {
 return Number.isFinite(maximum)&&maximum>0&&maximum<supervisorHomeRam;
}
/** Small machines must fund controllers before optional resident helpers. */
export function coreStartupReservation(ns,requester,processes=ns.ps('home')) {
 const name=requester.replace(/^\//,''),maximum=ns.getServerMaxRam('home');
 if(startupControllers.includes(name)||maximum<128)return 0;
 const live=new Set(processes.map(p=>p.filename.replace(/^\//,'')));
 return startupControllers.filter(s=>!live.has(s)&&!isScriptPaused(ns,s)&&!(s==='reliability-manager.js'&&supervisorDeferred(maximum)))
  .reduce((sum,s)=>{const ram=ns.getScriptRam(s,'home');return sum+(Number.isFinite(ram)&&ram>0?ram:0);},0);
}

/** Free home RAM a launch must find. casino.js with --kill-all-scripts stops everything else as soon as it starts,
 *  so headroom and the startup-controller reservation only kept it from ever starting: on 2026-11-29 a fresh BN6
 *  home (128 GB, 33.8 GB free) needed 59 GB for the 19 GB casino and the node stalled with nothing running. */
export function killsAllScripts(script,args) {
 return String(script).replace(/^\//,'').split('/').pop()==='casino.js'&&Array.isArray(args)&&args.includes('--kill-all-scripts');
}
/** bootstrap-hacking.js is the one-thread cash fallback for when nothing else fits; it uses no helper scripts and
 *  exits as soon as daemon or the casino starts. Holding headroom and controller RAM against it (4.9 GB script, 61 GB
 *  needed on a 128 GB home) left a fresh node with no income at all while the casino was also blocked. */
// ascend.js either resets (every script restarts, bootstrap-start.js first) or restores what it stopped, so holding
// headroom and absent-controller RAM against it only blocks the install: on a 128 GB home with autopilot (67.6 GB) and
// the Remote API agent running it needed 26.3 + 16 + 11.5 GB of the 36 GB free, and reclaimForInstall stopping
// bootstrap-start.js added its RAM straight back to the reservation. Autopilot retried every few seconds for minutes
// while every manager stayed down for the pending install.
/** ascend.js still needs one temporary getNsDataThroughFile worker before it can stop anything: the script that kills
 *  the other services calls isRunning/ps/kill plus Singularity getCurrentWork and the Bladeburner checks. That is
 *  3.9 GB at SF4.3, but getCurrentWork costs 16x at SF4.1, so the worst case is 1.6 base + 0.1 + 0.2 + 0.5 + 8 + 1 =
 *  11.4 GB (its earlier getResetInfo worker is only 2.6 GB). Reserving that RAM is not the old general 16 GB
 *  headroom: it is the worker memory ascend must hold before it frees the scripts it stops. Without it a home with
 *  free RAM just above ascend's own 26.3 GB launches it, then the stop worker cannot start and the install stalls. */
export const ascendInstallHelperRam=11.4;
export function launchRamNeeded(script,args,required,headroom,core) {
 const name=String(script).replace(/^\//,'').split('/').pop();
 if(name==='ascend.js')return required+ascendInstallHelperRam;
 return killsAllScripts(script,args)||name==='bootstrap-hacking.js'?required:required+headroom+core;
}
/** Make room for a casino that will stop every other script anyway. Once reliability-manager had started on that
 *  128 GB home only 9.85 GB stayed free, so the 19 GB casino still could not launch. Stops home scripts other than
 *  the caller, largest first, only until the casino fits. */
export function clearHomeForKillAll(ns,required) {
 const free=()=>ns.getServerMaxRam('home')-ns.getServerUsedRam('home');
 if(!Number.isFinite(required)||required<=0||required>ns.getServerMaxRam('home'))return false;
 const others=ns.ps('home').filter(p=>p.pid!==ns.pid).map(p=>({pid:p.pid,ram:ns.getScriptRam(p.filename,'home')*(p.threads??1)}))
  .sort((a,b)=>b.ram-a.ram);
 for(const p of others){if(free()>=required)break;ns.kill(p.pid);}
 return free()>=required;
}

/** Only disposable non-focus helpers may yield to core initialization or seed funding. */
/** ascend.js stops every home script except the Remote API agent as its first step and starts bootstrap-start.js after
 *  the install, so stopping bootstrap-start.js early costs nothing. On a small home (the BN1 128 GB challenge) its
 *  11 GB is what the install was short of, and the install retried every few seconds without starting. Stopping it
 *  only helps when its RAM actually closes the gap: otherwise autopilot's recovery check relaunches bootstrap-start.js
 *  on the next tick and the following attempt stops it again, flapping it while the install still cannot start. */
export function reclaimForInstall(ns,required) {
 const free=()=>ns.getServerMaxRam('home')-ns.getServerUsedRam('home');
 if(!Number.isFinite(required)||required<=0||required>ns.getServerMaxRam('home'))return false;
 if(free()>=required)return true;
 const bootstrap=ns.ps('home').filter(p=>p.filename.replace(/^\//,'')==='bootstrap-start.js'&&p.pid!==ns.pid);
 const reclaimable=bootstrap.reduce((sum,p)=>{const ram=ns.getScriptRam(p.filename,'home');return sum+(Number.isFinite(ram)&&ram>0?ram*Math.max(1,p.threads??1):0);},0);
 if(free()+reclaimable<required)return false;
 for(const p of bootstrap)ns.kill(p.pid);
 return free()>=required;
}
export function reclaimStartupHelpers(ns,required) {
 const free=()=>ns.getServerMaxRam('home')-ns.getServerUsedRam('home');
 if(!Number.isFinite(required)||required<=0||required>ns.getServerMaxRam('home'))return false;
 for(const script of ['hacknet-upgrade-manager.js','health-manager.js','stats.js']){
  if(free()>=required)return true;
  for(const p of ns.ps('home'))if(p.filename.replace(/^\//,'')===script&&p.pid!==ns.pid)ns.kill(p.pid);
 }
 return free()>=required;
}
