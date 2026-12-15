/** Track persistent launch attempts separately from controllers that remain alive but stall. */
export function launchCooldown(previous,{now=Date.now(),reset,signature,alive=false,benign=false,reason=null,stableMs=60000,baseMs=30000,maxMs=300000}={}){
 let state=previous&&previous.reset===reset&&previous.signature===signature&&previous.at<=now?{...previous}:
  {reset,signature,pid:0,startedAt:0,strikes:0,retryAt:0,at:now};
 state.benign=false;state.reason=null;
 if(state.pid){
  if(alive){if(now-state.startedAt>=stableMs){state.strikes=0;state.retryAt=0;}}
  else if(benign){
   // A script that stood down on purpose (another copy already owns its resource, the user paused it, its args are
   // unusable) is not a crash. Striking it stretched the retry delay and logged "exited repeatedly" for a healthy
   // script, while the healthy copy it yielded to kept running; only the quiet base delay is warranted.
   state.strikes=0;state.pid=0;state.retryAt=now+baseMs;state.benign=true;state.reason=reason;
  }
  else{
   state.strikes=now-state.startedAt<stableMs?state.strikes+1:0;state.pid=0;
   state.retryAt=state.strikes>=2?now+Math.min(maxMs,baseMs*2**Math.min(20,state.strikes-2)):0;
  }
 }
 state.at=now;return state;
}
export function recordLaunch(state,pid,now=Date.now()){
 return {...state,pid:pid||0,startedAt:now,at:now,strikes:pid?state.strikes:state.strikes+1,
  retryAt:!pid&&state.strikes>=1?now+Math.min(300000,30000*2**Math.min(20,state.strikes-1)):state.retryAt};
}
export function launchCooldownKey(script,args=[]){return script.replace(/^\//,'')+' '+JSON.stringify(args);}
/** Exit reasons a supervised script records in tasks/<name>-exit.json when it left on purpose, not by crashing. */
export const benignExitReasons=new Set(['duplicate-instance','superseded-owner','paused','invalid-options-or-help']);
/** Scripts that arbitrate single-instance ownership themselves and exit on purpose while another copy holds the job. */
export const singleInstanceScripts=new Set(['work-for-factions.js','spend-hacknet-hashes.js']);
/** Accept a recorded exit note only when it describes the attempt we just watched: same pid, written after it started.
 * A cloud-run-launched worker has the runner's pid in launch history, so there the file name plus the timestamp is
 * what ties the note to the attempt. */
export function benignExitNote(note,{pid=0,startedAt=0,cloudRun=false}={}){
 if(!note||!benignExitReasons.has(note.reason))return null;
 if(pid&&Number(note.pid)!==Number(pid)&&!cloudRun)return null;
 if(startedAt&&Number(note.at)<Number(startedAt))return null;
 return {reason:note.reason,at:Number(note.at),pid:Number(note.pid)};
}
/**
 * Arguments to relaunch a tracked script with when the caller passed none. A bare relaunch (the hash overflow guard
 * is one) used to drop the policy the previous launch carried — the hash-spending target among them — so the most
 * recent argument list recorded for this script within the current reset is reused.
 */
export function recordedArgs(history,script,resetAt=0){
 const name=String(script).replace(/^\//,'').split('/').pop();
 const entries=[...(history?.values?.()??history??[])];
 const best=entries
  .filter(h=>h&&String(h.script??'').replace(/^\//,'').split('/').pop()===name&&Array.isArray(h.args)&&h.args.length&&(h.at??h.startedAt??0)>=resetAt)
  .sort((a,b)=>(b.at??b.startedAt??0)-(a.at??a.startedAt??0))[0];
 return best?[...best.args]:null;
}
