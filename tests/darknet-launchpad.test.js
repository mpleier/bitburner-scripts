import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {main as launchpad} from '../Tasks/darknet-launchpad.js';
import {launchpadResultFile,darknetLaunchpadAction} from '../darknet-throughput-policy.js';

const mock=(over={})=>{const calls=[],files=new Map();return {calls,files,ns:{pid:21,args:[JSON.stringify(['darknet-node.js','darknet-crack-policy.js'])],disableLog(){},print(){},serverExists:()=>true,
 write:async(f,v)=>files.set(f,v),scp:async(f,d,s)=>{calls.push(`scp:${f.length}:${s}>${d}`);return true;},ps:()=>[{filename:'darknet-node.js',pid:4},{filename:'other.js',pid:5}],kill:pid=>calls.push('kill:'+pid),
 getScriptRam:()=>6,getServerMaxRam:()=>16,getServerUsedRam:()=>2,exec:(f,h)=>{calls.push(`exec:${f}@${h}`);return 9;},...over}};};

test('the home launchpad copies the deployment set to darkweb and restarts its scout', async () => {
 const {ns,calls,files}=mock();await launchpad(ns);
 assert.deepEqual(calls,['scp:2:home>darkweb','kill:4','exec:darknet-node.js@darkweb']);
 assert.equal(JSON.parse(files.get(launchpadResultFile)).ok,true);
 const bad=mock();bad.ns.args=['["x.js"]'];await launchpad(bad.ns);assert.deepEqual(bad.calls,[],'a set without the scout does nothing');
 assert.equal(JSON.parse(bad.files.get(launchpadResultFile)).ok,false);
});
test('a darknet manager off home hands the darkweb scout launch to the home launchpad', () => {
 const s=readFileSync(new URL('../darknet-manager.js',import.meta.url),'utf8');
 assert.match(s,/else if \(ns\.serverExists\('darkweb'\) && ns\.getHostname\(\) !== 'home'\)/);
 assert.match(s,/const pid = ns\.exec\(launchpadFile, 'home', 1, JSON\.stringify\(syncFiles\)\);/);
 assert.match(s,/const launchpadFile = 'Tasks\/darknet-launchpad\.js';/);
 assert.match(s,/darknetLaunchpadAction\(\{ codeSignature, launchpadSignature, pending: launchpadPending/);
});
test('a launched launchpad that fails leaves the old scout unconfirmed so the next cycle hands off again', async () => {
 const failed=mock({scp:async()=>false,ps:()=>[{filename:'darknet-node.js',pid:4}]});failed.ns.pid=20;
 await launchpad(failed.ns);
 const failure=JSON.parse(failed.files.get(launchpadResultFile));
 assert.equal(failure.ok,false);assert.equal(failure.pid,20);
 const codeSignature='code-v2',pending={signature:codeSignature,pid:20,at:1000};
 const first=darknetLaunchpadAction({codeSignature,launchpadSignature:null,pending:null,scouting:true,launchpadRunning:false,result:null,now:1000});
 assert.equal(first.action,'launch');
 const retry=darknetLaunchpadAction({codeSignature,launchpadSignature:first.signature,pending,scouting:true,launchpadRunning:false,result:failure,now:2000});
 assert.equal(retry.action,'launch');assert.equal(retry.signature,null);assert.equal(retry.pending,null);
 const running=darknetLaunchpadAction({codeSignature,launchpadSignature:first.signature,pending,scouting:true,launchpadRunning:true,result:failure,now:2000});
 assert.equal(running.action,'wait');
 const ok=mock();ok.ns.pid=21;await launchpad(ok.ns);
 const success=JSON.parse(ok.files.get(launchpadResultFile));
 const confirmed=darknetLaunchpadAction({codeSignature,launchpadSignature:null,pending:{signature:codeSignature,pid:21,at:1000},scouting:true,launchpadRunning:false,result:success,now:2000});
 assert.equal(confirmed.action,'confirmed');assert.equal(confirmed.signature,codeSignature);assert.equal(confirmed.pending,null);
 const steady=darknetLaunchpadAction({codeSignature,launchpadSignature:confirmed.signature,pending:confirmed.pending,scouting:true,launchpadRunning:false,result:success,now:2000});
 assert.equal(steady.action,'none');
});
test('a vanished launchpad without a visible result waits out the home-to-cloud sync grace period before retrying', () => {
 const codeSignature='code-v2',pending={signature:codeSignature,pid:20,at:1000};
 const waiting=darknetLaunchpadAction({codeSignature,launchpadSignature:null,pending,scouting:true,launchpadRunning:false,result:null,now:1000+29999});
 assert.equal(waiting.action,'wait');assert.deepEqual(waiting.pending,pending);
 const stale=darknetLaunchpadAction({codeSignature,launchpadSignature:null,pending,scouting:true,launchpadRunning:false,result:{pid:19,ok:true},now:1000+29999});
 assert.equal(stale.action,'wait');assert.deepEqual(stale.pending,pending);
 const expired=darknetLaunchpadAction({codeSignature,launchpadSignature:null,pending,scouting:true,launchpadRunning:false,result:null,now:1000+30000});
 assert.equal(expired.action,'launch');assert.equal(expired.pending,null);
 const failed=darknetLaunchpadAction({codeSignature,launchpadSignature:null,pending,scouting:true,launchpadRunning:false,result:{pid:20,ok:false},now:2000});
 assert.equal(failed.action,'launch');assert.equal(failed.pending,null);
});
