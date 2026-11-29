/** Remote API diagnostic: copy a running script's log to a file the mailbox can read.
 *  run log-dump.js SCRIPT [OUTPUT] — logs of every instance of SCRIPT on home, newest lines last. @param {NS} ns */
export async function main(ns) {
    const [script = 'autopilot.js', out = 'tasks/log-dump.txt'] = ns.args.map(String);
    const lines = ns.ps('home').filter(p => p.filename.replace(/^\//, '') === script)
        .flatMap(p => [`== ${p.filename} pid ${p.pid} ${JSON.stringify(p.args)}`, ...ns.getScriptLogs(p.pid).slice(-200)]);
    ns.write(out, lines.length ? lines.join('\n') : `${script} is not running on home`, 'w');
}
