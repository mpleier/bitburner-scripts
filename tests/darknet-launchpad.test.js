import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {main as launchpad} from '../Tasks/darknet-launchpad.js';

const mock=(over={})=>{const calls=[];return {calls,ns:{args:[JSON.stringify(['darknet-node.js','darknet-crack-policy.js'])],disableLog(){},print(){},serverExists:()=>true,
 scp:async(f,d,s)=>{calls.push(`scp:${f.length}:${s}>${d}`);return true;},ps:()=>[{filename:'darknet-node.js',pid:4},{filename:'other.js',pid:5}],kill:pid=>calls.push('kill:'+pid),
 getScriptRam:()=>6,getServerMaxRam:()=>16,getServerUsedRam:()=>2,exec:(f,h)=>{calls.push(`exec:${f}@${h}`);return 9;},...over}};};

test('the home launchpad copies the deployment set to darkweb and restarts its scout', async () => {
 const {ns,calls}=mock();await launchpad(ns);
 assert.deepEqual(calls,['scp:2:home>darkweb','kill:4','exec:darknet-node.js@darkweb']);
 const bad=mock();bad.ns.args=['["x.js"]'];await launchpad(bad.ns);assert.deepEqual(bad.calls,[],'a set without the scout does nothing');
});
test('a darknet manager off home hands the darkweb scout launch to the home launchpad', () => {
 const s=readFileSync(new URL('../darknet-manager.js',import.meta.url),'utf8');
 assert.match(s,/else if \(ns\.serverExists\('darkweb'\) && ns\.getHostname\(\) !== 'home'\)/);
 assert.match(s,/const pid = ns\.exec\(launchpadFile, 'home', 1, JSON\.stringify\(syncFiles\)\);/);
 assert.match(s,/const launchpadFile = 'Tasks\/darknet-launchpad\.js';/);
});
