/** Remote API diagnostic: copy a running script's log to a file the mailbox can read.
 *  run log-dump.js SCRIPT[@HOST] [OUTPUT] — logs of every instance of SCRIPT on HOST (default home), newest lines last.
 *  The host rides in the first argument because the Remote API exec allows only one script argument. @param {NS} ns */
export async function main(ns) {
    const [target = 'autopilot.js', out = 'tasks/log-dump.txt'] = ns.args.map(String);
    const at = target.lastIndexOf('@'), script = at > 0 ? target.slice(0, at) : target, host = at > 0 ? target.slice(at + 1) : 'home';
    const lines = ns.ps(host).filter(p => p.filename.replace(/^\//, '') === script)
        .flatMap(p => [`== ${host}:${p.filename} pid ${p.pid} ${JSON.stringify(p.args)}`, ...ns.getScriptLogs(p.pid).slice(-200)]);
    ns.write(out, lines.length ? lines.join('\n') : `${script} is not running on ${host}`, 'w');
}
