/** Diagnostic: last log lines of recently ended scripts matching args[0] to tasks/recent-probe.txt. @param {NS} ns */
export async function main(ns){
 const want=String(ns.args[0]||'');
 const out=ns.getRecentScripts().filter(s=>s.filename.includes(want)).slice(0,3).map(s=>`== ${s.server}:${s.filename} pid ${s.pid} ended ${new Date(s.timeOfDeath).toISOString()}\n`+s.logs.slice(-12).join('\n'));
 ns.write('tasks/recent-probe.txt',out.join('\n\n')||'none','w');
}
