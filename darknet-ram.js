import {readMazeLease,mazeLeaseIdentity} from './darknet-development-policy.js';
export const ramResultFile='tasks/dnet-ram-result.json';
/** A single native action: no retries against an expired grant or vanished neighbor. Every exit records why in
 *  tasks/dnet-ram-result.json on this host; darknet-node.js forwards it to home in its survey report, because this
 *  worker lives for seconds and its log is gone before anyone can read it. */
export async function main(ns){
 ns.disableLog('ALL');
 const [target,parentPid,rawScope,token,password]=ns.args,self=ns.getHostname();
 const record=async(outcome,extra={})=>{try{await ns.write(ramResultFile,JSON.stringify({at:Date.now(),target,outcome,...extra}),'w');}catch{}};
 try{
  const scope=JSON.parse(rawScope),context=JSON.parse(ns.read('tasks/dnet-cache-context.json'));
  if(!Array.isArray(scope)||scope[0]!==context.nodeReset||scope[1]!==context.augReset||scope[2]!==target||scope[3]!=='(RAM Recovery)')return record('stale-scope');
  if(!ns.ps(self).some(p=>p.pid===parentPid&&p.filename===(self==='home'?'darknet-manager.js':'darknet-node.js')))return record('parent-gone');
  if(!ns.dnet.probe().includes(target))return record('not-adjacent');
  if(self!=='home'&&mazeLeaseIdentity(await readMazeLease(ns,scope,{host:self,pid:parentPid}))!==token)return record('lease-changed');
  if(self==='home'&&token!=='root')return record('bad-token');
  let before=ns.dnet.getServerDetails(target);
  // Sessions are per PID: the scout's session does not cover this worker, so claim one with the stored password.
  if(before.hasSession!==true&&typeof password==='string'){try{if(ns.dnet.connectToSession(target,password)?.success===true)before=ns.dnet.getServerDetails(target);}catch{}}
  if(before.hasSession!==true)return record(typeof password==='string'?'session-refused':'no-session');
  if(!(before.blockedRam>0))return record('nothing-blocked');
  if(before.modelId!==scope[4])return record('model-changed');
  const result=await ns.dnet.memoryReallocation(target);
  const after=ns.dnet.getServerDetails(target);
  ns.print(target+': RAM recovery '+(result?.success?'completed':'returned '+result?.code)+'; blocked '+before.blockedRam+' -> '+after.blockedRam+' GB.');
  await record(result?.success?'freed':'failed',{code:result?.code??null,before:before.blockedRam,after:after.blockedRam});
 }catch(error){ns.print('RAM recovery deferred: '+String(error));await record('error',{error:String(error).slice(0,200)});}
}
