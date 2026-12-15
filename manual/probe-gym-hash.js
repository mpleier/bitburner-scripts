import {hashSpendingDecision} from '../hash-spending-policy.js';
import {committedSleeveGymSeconds} from '../bb-stat-development-policy.js';
/** Diagnostic: why Improve Gym Training is or is not bought. @param {NS} ns */
export async function main(ns){
 const out={at:Date.now()};
 try{const plan=JSON.parse(ns.read('tasks/sleeve-gym-plan.json'));out.plan={at:plan.at,targets:plan.targets,commitments:plan.commitments};out.seconds=committedSleeveGymSeconds(ns,plan);}catch(e){out.planError=String(e);}
 for(const s of [900,3600,36000])try{out['decision'+s]=hashSpendingDecision(ns,'Improve Gym Training',{trainingSeconds:s,ownerPid:ns.pid,script:'probe'});}catch(e){out['err'+s]=String(e);}
 ns.write('tasks/gym-hash-probe.json',JSON.stringify(out),'w');
}
