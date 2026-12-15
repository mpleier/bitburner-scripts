/** Diagnostic: gang summary to tasks/gang-probe.json. @param {NS} ns */
export async function main(ns){let g=null;try{g=ns.gang.getGangInformation();}catch(e){g={error:String(e)};}ns.write('tasks/gang-probe.json',JSON.stringify({at:Date.now(),g,members:ns.gang.getMemberNames().length}),'w');}
