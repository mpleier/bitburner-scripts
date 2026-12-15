/** Diagnostic: stat multiplier sources to tasks/stat-mult-probe.json. @param {NS} ns */
export async function main(ns) {
  const out={at:Date.now()};
  try{out.stanek={w:ns.stanek.giftWidth(),h:ns.stanek.giftHeight(),active:ns.stanek.activeFragments().map(f=>({id:f.id,x:f.x,y:f.y,r:f.rotation,charge:f.numCharge,highestCharge:f.highestCharge,type:f.type,power:f.power,effect:f.effect,limit:f.limit}))};}catch(e){out.stanekError=String(e);}
  try{out.fragments=ns.stanek.fragmentDefinitions();}catch(e){}
  try{const h=ns.hacknet;out.hashes={have:h.numHashes(),cap:h.hashCapacity(),gym:h.getHashUpgradeLevel('Improve Gym Training'),gymCost:h.hashCost('Improve Gym Training'),study:h.getHashUpgradeLevel('Improve Studying'),nodes:h.numNodes()};}catch(e){out.hashError=String(e);}
  try{const p=ns.getPlayer();out.mults=p.mults;out.sf=ns.singularity.getOwnedSourceFiles();}catch(e){out.err=String(e);}
  try{out.bnMults=ns.getBitNodeMultipliers();}catch(e){}
  ns.write('tasks/stat-mult-probe.json',JSON.stringify(out),'w');
}
