/** Diagnostic: sleeve and crime state for karma planning to tasks/sleeve-karma-probe.json. @param {NS} ns */
export async function main(ns){
 const out={at:Date.now(),karma:ns.getPlayer().karma,sleeves:[],crimes:{}};
 for(let i=0;i<ns.sleeve.getNumSleeves();i++){const s=ns.sleeve.getSleeve(i);out.sleeves.push({shock:s.shock,sync:s.sync,skills:s.skills,exp:s.exp,mults:s.mults,city:s.city,task:ns.sleeve.getTask(i)});}
 for(const c of Object.values(ns.enums.CrimeType))out.crimes[c]=ns.singularity.getCrimeStats(c);
 try{out.trainingMult=ns.hacknet.getTrainingMult();out.gymLevel=ns.hacknet.getHashUpgradeLevel('Improve Gym Training');out.gymCost=ns.hacknet.hashCost('Improve Gym Training');out.hashes=ns.hacknet.numHashes();}catch{}
 try{out.focused=ns.singularity.isFocused();out.work=ns.singularity.getCurrentWork();}catch{}
 try{out.bn=ns.getBitNodeMultipliers();}catch{}
 ns.write('tasks/sleeve-karma-probe.json',JSON.stringify(out),'w');
}
