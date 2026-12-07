import {moduleManifest} from './remote-api-command-policy.js';
export {moduleManifest};
export const runtimeScripts=moduleManifest.filter(m=>m.supervised).map(m=>m.script);
export const watchedScripts=moduleManifest.filter(m=>m.watched).map(m=>m.script);
export const statusFiles=Object.fromEntries(moduleManifest.filter(m=>m.statusFile).map(m=>[m.script,m.statusFile]));
export const automaticManagerScripts=moduleManifest.filter(m=>m.launchOrder).sort((a,b)=>a.launchOrder-b.launchOrder).map(m=>m.script);

/** Shared with actual autopilot startup. No API calls or mutations. */
/** Whether a new corporation can repay its $150b in this BitNode. The player gets corporation money only through
 *  investment rounds and share sales (scaled by CorporationValuation) or dividends (raised to the power
 *  CorporationSoftcap - 0.15). BN13 (0.001 and 0.4) gives a thousandth of the valuation and dividends^0.25: its
 *  corporation earned $29k/s profit and returned nothing usable for the $150b it cost. Unknown multipliers allow it. */
export function corporationWorthCreating(multipliers, {devMode = false} = {}) {
  // The game disables corporations when CorporationSoftcap < 0.15 (BN8 sets it to 0; Locations/ui/SpecialLocation.tsx).
  // Dev mode cannot override that: in BN8 it kept liquidating stocks for a $150b corporation that cannot exist.
  const softcap = Number(multipliers?.CorporationSoftcap);
  if (Number.isFinite(softcap) && softcap < 0.15) return false;
  // TEMPORARY development override (autopilot --corporation-dev-mode); see TEMPORARY-SETTINGS.md.
  if (devMode === true) return true;
  const valuation = Number(multipliers?.CorporationValuation);
  if (!Number.isFinite(valuation)) return true;
  // Outside BN3 the Warehouse and Office APIs the managers need cost $100b of the $150b start, so the corporation
  // grows only through investment rounds, which scale with valuation. BN6 (0.2) got a $659m round-1 offer and ran at a
  // loss after 2.5 h; dividends cannot help a corporation with no profit.
  return valuation >= 0.5;
}
/** Single source of truth for "is the corporation controller worth its ~860 GB of home RAM?".
 * Autopilot gates the launch with this and the preview forecasts with it; when they disagreed the dashboard
 * advertised a controller that autopilot had already disabled. */
export function corporationControllerReady({hasCorporation=false,sourceFiles={},node=1,money=0,stocks=0,reserve=0,planAllowance=NaN,allowed=true,disabled=false,nodeDisabled=false,multipliers=null,devMode=false}={}) {
  if (disabled || nodeDisabled) return false;
  if (!(node === 3 || Number(sourceFiles[3]) > 0)) return false;
  if (hasCorporation !== true && !corporationWorthCreating(multipliers, {devMode})) return false;
  // A stock portfolio is liquidatable at bid, so it counts toward the $150b creation cost.
  const liquid = Number(money) + Math.max(0, Number(stocks) || 0);
  const funded = node === 3 || (Number.isFinite(planAllowance) ? planAllowance >= 150e9 : liquid >= 150e9 + Math.max(0, Number(reserve) || 0));
  return hasCorporation === true || (allowed === true && funded);
}
export function priorityManagerPlan({homeRam=0,sourceFiles={},node=1,options={},bladeburnerRank=1,corporationReady=false,corporationKnown=true,corporationRunning=false,route=null,simulacrum=false},manifest=moduleManifest){
 const enabled=name=>{
  switch(name){
   case 'bootstrap-start.js':case 'remote-api-agent.js':return true;
   // Deferred on a small home; see supervisorDeferred in core-startup-policy.js (not imported: keep the manifest dependency-free).
   case 'reliability-manager.js':return !(homeRam>0&&homeRam<256);
   case 'grafting-manager.js':return homeRam>=64&&!!sourceFiles[10]&&!!sourceFiles[4];
   case 'spend-hacknet-hashes.js':return homeRam>=64&&!!sourceFiles[9];
   // Without The Blade's Simulacrum, Bladeburner actions steal the focus needed for faction work.
   case 'bladeburner.js':return homeRam>=64&&!options['disable-bladeburner']&&!!(sourceFiles[6]||sourceFiles[7])&&bladeburnerRank!==0&&!(route==='hacking'&&!simulacrum);
   case 'sleeve.js':return 10 in sourceFiles;
   case 'sleeve-expansion.js':return node===10;
   case 'corporation-manager.js':return corporationReady||!corporationKnown&&corporationRunning;
   case 'achievement-manager.js':return homeRam>=64&&!options['disable-achievements']&&Number(sourceFiles[4])>0;
   case 'soa-manager.js':case 'health-manager.js':return homeRam>=64&&Number(sourceFiles[4])>0;
   case 'go.js':return !options['disable-go']&&homeRam>=32;
   case 'infiltration-manager.js':return !options['disable-infiltration']&&homeRam>=64;
   case 'work-for-factions.js':return Number(sourceFiles[4])>0;
   default:return homeRam>=64;
  }
 };
 return manifest.filter(m=>m.priority).sort((a,b)=>a.priority-b.priority).map(m=>({name:m.script,enabled:!!enabled(m.script),priority:m.priority}));
}
