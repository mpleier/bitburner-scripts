import test from 'node:test';
import assert from 'node:assert/strict';
import {main} from '../log-dump.js';

const run = async (args, procs) => {
 const files = new Map(), asked = [];
 await main({args, ps: host => (asked.push(host), procs[host] || []), getScriptLogs: pid => ['log ' + pid], write: (f, t) => files.set(f, t)});
 return {files, asked};
};

test('log-dump reads home by default and another host after @', async () => {
 let r = await run(['autopilot.js'], {home: [{filename: 'autopilot.js', pid: 2, args: []}]});
 assert.deepEqual(r.asked, ['home']); assert.match(r.files.get('tasks/log-dump.txt'), /home:autopilot\.js pid 2[\s\S]*log 2/);
 r = await run(['darknet-node.js@654321'], {'654321': [{filename: 'darknet-node.js', pid: 7, args: []}]});
 assert.deepEqual(r.asked, ['654321']); assert.match(r.files.get('tasks/log-dump.txt'), /654321:darknet-node\.js pid 7/);
 r = await run(['x.js@nowhere'], {});
 assert.equal(r.files.get('tasks/log-dump.txt'), 'x.js is not running on nowhere');
});
