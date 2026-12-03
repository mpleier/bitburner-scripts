import {bestSleeveCrime,sleeveCrimeChance} from './sleeve-policy.js';
/** Free crime conditioning; compare both paths with their own evolving XP and karma. */
export function sleeveKarmaTrainingPlan({sleeves=[],tasks=[],crimes={},workers=[],assignments=null,karma=0,nodeMultiplier=1,crimeExpMultiplier=1,levelMultipliers={},recoveryRates=[],externalKarmaPerSecond=0,enabled=true,canEvaluate=()=>true}){
 const result={choices:{},best:null,evaluations:0,deferred:false};
 if(!enabled||!Number.isFinite(karma)||karma<=-54000||!Number.isFinite(crimeExpMultiplier)||crimeExpMultiplier<0)return result;
 const activeWorkers=[...new Set(workers)].filter(i=>Number.isSafeInteger(i)&&i>=0&&i<sleeves.length&&(assignments?assignments[i]==='karma':!['RECOVERY','SYNCHRO'].includes(tasks[i]?.type)));
 result.activeWorkers=activeWorkers;result.otherKarmaPerSecond={};
 const keys=['hacking','strength','defense','dexterity','agility','charisma'];
 const rate=s=>{const c=crimes[bestSleeveCrime(s,crimes,'karma',nodeMultiplier)];return c?.time>0?sleeveCrimeChance(s,c,nodeMultiplier)*Math.max(0,c.karma||0)*s.sync/100/(c.time/1000):0;};
 const remaining=54000+karma;
 const forecast=(s,other,training=null,seconds=0,goal=remaining)=>{
  const p={...s,skills:{...s.skills},exp:{...s.exp}},shock=Math.max(0,1-s.shock/100);let elapsed=0,earned=0;
  for(let n=0;n<1000&&elapsed<900;n++){
   const name=elapsed<seconds?training:bestSleeveCrime(p,crimes,'karma',nodeMultiplier),c=crimes[name];
   if(!c||!Number.isFinite(c.time)||c.time<1000||c.time>300000)return Infinity;
   const dt=c.time/1000,chance=sleeveCrimeChance(p,c,nodeMultiplier);
   earned+=other*dt+chance*Math.max(0,c.karma||0)*p.sync/100;elapsed+=dt;
   if(earned>=goal)return elapsed;
   for(const k of keys){p.exp[k]+=Math.max(0,c[k+'_exp']||0)*(p.mults?.[k+'_exp']??1)*crimeExpMultiplier*(.25+.75*chance)*shock;p.skills[k]=Math.max(1,Math.floor((32*Math.log(p.exp[k]+534.6)-200)*(p.mults?.[k]??1)*(levelMultipliers[k]??1)));}
  }
  const tail=other+rate(p);return tail>0?elapsed+Math.max(0,goal-earned)/tail:Infinity;
 };
 for(const i of activeWorkers){
  const s=sleeves[i],task=tasks[i];if(!s||s.sync!==100||!(s.shock>=0&&s.shock<100)||keys.some(k=>!Number.isFinite(s.exp?.[k])||s.exp[k]<0||!Number.isFinite(s.skills?.[k])||!Number.isFinite(s.mults?.[k]??1)||!Number.isFinite(levelMultipliers[k]??1)))continue;
  if(task?.type==='CRIME'&&task.cyclesWorked>0&&task.cyclesNeeded>task.cyclesWorked&&crimes[task.crimeType]){result.choices[i]=task.crimeType;continue;}
  if(!canEvaluate()){result.deferred=true;break;}
  const external=Number.isFinite(externalKarmaPerSecond)?Math.max(0,externalKarmaPerSecond):0;
  const other=external+activeWorkers.filter(j=>j!==i).reduce((sum,j)=>sum+rate(sleeves[j]),0);
  result.otherKarmaPerSecond[i]=other;
  const immediate=forecast(s,other);let baseline=immediate;const recovery=recoveryRates[i];
  if(Number.isFinite(recovery)&&recovery>0){const delay=s.shock/recovery,left=remaining-other*delay;if(left<=0)baseline=Math.min(baseline,remaining/other);else {const recovered=forecast({...s,shock:0},other,null,0,left);baseline=Math.min(baseline,delay+recovered);}}
  if(s.shock>0&&Number.isFinite(baseline)&&baseline<immediate*.9&&immediate-baseline>(result.best?.gainSeconds||0))result.best={index:i,action:'recovery',baselineSeconds:immediate,etaSeconds:baseline,gainSeconds:immediate-baseline};
  const weights=crimes[bestSleeveCrime(s,crimes,'karma',nodeMultiplier)]||{};
  const candidates=Object.entries(crimes).filter(([,c])=>Number.isFinite(c.time)&&c.time>=1000&&c.time<=60000).map(([name,c])=>({name,score:keys.reduce((sum,k)=>sum+Math.max(0,weights[k+'_success_weight']||0)*Math.max(0,c[k+'_exp']||0)*(s.mults?.[k+'_exp']??1),0)/c.time})).sort((a,b)=>b.score-a.score).slice(0,3);
  for(const c of candidates)for(const seconds of [60,180,300]){
   if(!canEvaluate()){result.deferred=true;break;}
   result.evaluations++;const eta=forecast(s,other,c.name,seconds),gain=immediate-eta;
   if(Number.isFinite(baseline)&&Number.isFinite(eta)&&eta<baseline*.9&&gain>(result.best?.gainSeconds||0))result.best={index:i,action:'crime',name:c.name,trainingSeconds:seconds,baselineSeconds:baseline,etaSeconds:eta,gainSeconds:gain};
  }
 }
 if(result.best?.action==='crime')result.choices[result.best.index]=result.best.name;
 return result;
}

/** Gang karma route for shocked sleeves: recover first, or gym-train Strength and Defense now and then commit Homicide.
 *  Crime success does not depend on shock; shock only scales experience by (100 - shock)%. Experience is shared: every
 *  other sleeve also receives a working sleeve's (already shocked) gains, scaled by its own shock bonus, so with n sleeves
 *  on the same plan each gains f*(1+(n-1)f) of the base rate (8x at 0% shock, ~0.15x at 91%). Shock also falls slowly
 *  without the recovery task (~2%/h in BN6, a third of the recovery rate). BN6 on 2026-11-29: recovering eight sleeves
 *  from 93% took ~17 h; training now reached Strength/Defense 28 in ~50 min. 30 s steps; unknown inputs keep recovery. */
export function shockedKarmaRoute({sleeves=[],crime=null,karma=0,recoveryRate=0,passiveRecoveryRate=null,externalKarmaPerSecond=0,nodeMultiplier=1,crimeExpMultiplier=1,
  levelMultipliers={},gymExpPerSecond=10,recoverTargets={strength:105,defense:105,dexterity:70,agility:70},trainTargets=[0,25,40,50,60,75,100,150],horizonSeconds=720000,currentTarget=null}={}){
 const remaining=54000+Number(karma);
 const shocked=sleeves.filter(s=>s&&s.shock>0&&s.sync>=100);
 const keep={action:'recover'};
 if(!shocked.length||!(remaining>0)||!crime||!(crime.time>0)||!(crime.karma>0)||!(crime.difficulty>0)||!(recoveryRate>0)||!(gymExpPerSecond>0))return keep;
 const passive=Number.isFinite(passiveRecoveryRate)&&passiveRecoveryRate>=0?passiveRecoveryRate:recoveryRate/3;
 const stats=['strength','defense','dexterity','agility'],n=sleeves.filter(s=>s&&s.sync>=100).length;
 const mean=k=>shocked.reduce((sum,s)=>sum+(Number(k(s))||0),0)/shocked.length;
 const base={shock:mean(s=>s.shock),int:mean(s=>s.skills?.intelligence),exp:Object.fromEntries(stats.map(k=>[k,mean(s=>s.exp?.[k])])),
  mults:Object.fromEntries(stats.map(k=>[k,mean(s=>s.mults?.[k]??1)||1])),expMults:Object.fromEntries(stats.map(k=>[k,mean(s=>s.mults?.[k+'_exp']??1)||1])),crimeSuccess:mean(s=>s.mults?.crime_success??1)||1};
 const level=(e,k)=>Math.max(1,Math.floor((32*Math.log(e+534.6)-200)*base.mults[k]*(Number(levelMultipliers[k])||1)));
 const external=Math.max(0,Number(externalKarmaPerSecond)||0),step=30,perAttempt=step/(crime.time/1000);
 const share=shock=>{const f=Math.max(0,100-shock)/100;return f*(1+(n-1)*f);};
 const simulate=(recoverFirst,targets)=>{
  let t=0,earned=0,shock=base.shock;const exp={...base.exp};
  while(earned<remaining&&t<horizonSeconds){
   if(recoverFirst&&shock>0){shock=Math.max(0,shock-recoveryRate*step);earned+=external*step;t+=step;continue;}
   const gain=share(shock),train=stats.find(k=>level(exp[k],k)<(targets[k]||0));
   if(train)exp[train]+=gymExpPerSecond*base.expMults[train]*gain*step,earned+=external*step;
   else{
    const sleeve={skills:{...Object.fromEntries(stats.map(k=>[k,level(exp[k],k)])),intelligence:base.int},mults:{crime_success:base.crimeSuccess}};
    const chance=sleeveCrimeChance(sleeve,crime,nodeMultiplier);
    earned+=(n*chance*crime.karma/(crime.time/1000)+external)*step;
    for(const k of stats)exp[k]+=perAttempt*Math.max(0,Number(crime[k+'_exp'])||0)*base.expMults[k]*crimeExpMultiplier*(.25+.75*chance)*gain;
   }
   shock=Math.max(0,shock-passive*step);t+=step;
  }
  return earned>=remaining?t:Infinity;
 };
 const recoverSeconds=simulate(true,recoverTargets);
 // Training must clearly beat recovering (10%); among training targets take the fastest. The 10% margin used to apply
 // between targets too, so BN14 kept target 0 (21,690 s) over 50 (20,490 s). The running target keeps a 2% hysteresis
 // so ten-minute re-plans do not flip between near-equal targets.
 let fastest=null;
 for(const target of trainTargets){
  const eta=simulate(false,{strength:target,defense:target});
  if(Number.isFinite(eta)&&(!fastest||eta<fastest.etaSeconds))fastest={target,etaSeconds:eta};
 }
 if(!fastest||!(fastest.etaSeconds<recoverSeconds*.9))return {action:'recover',etaSeconds:recoverSeconds,recoverSeconds};
 if(Number.isFinite(currentTarget)&&currentTarget!==fastest.target&&trainTargets.includes(currentTarget)){
  const incumbent=simulate(false,{strength:currentTarget,defense:currentTarget});
  if(Number.isFinite(incumbent)&&incumbent<=fastest.etaSeconds*1.02)return {action:'train',target:currentTarget,etaSeconds:incumbent,recoverSeconds};
 }
 return {action:'train',target:fastest.target,etaSeconds:fastest.etaSeconds,recoverSeconds};
}

/** Base gym experience per second implied by two snapshots of sleeves that all stayed at the gym. Each sleeve's combat
 *  experience grows by base * f * (1 + (n-1) f) per second; returns that base, or null without two clean snapshots. */
export function observeSleeveGymRate(previous,sleeves,tasks,now=Date.now()){
 const stats=['strength','defense','dexterity','agility'];
 const gym=sleeves.length>0&&sleeves.every((s,i)=>s&&s.sync>=100&&tasks[i]?.type==='CLASS'&&['str','def','dex','agi'].includes(tasks[i].classType));
 const snapshot={at:now,gym,shock:sleeves.map(s=>Number(s?.shock)||0),exp:sleeves.map(s=>stats.reduce((sum,k)=>sum+(Number(s?.exp?.[k])||0),0))};
 if(!gym||!previous?.gym||previous.exp?.length!==sleeves.length)return {snapshot,rate:null};
 const seconds=(now-previous.at)/1000;if(!(seconds>=60&&seconds<=1800))return {snapshot,rate:null};
 const n=sleeves.length,f=sleeves.reduce((sum,s,i)=>sum+(200-s.shock-previous.shock[i])/200,0)/n,share=f*(1+(n-1)*f);
 const gained=snapshot.exp.reduce((sum,e,i)=>sum+(e-previous.exp[i]),0)/n;
 const rate=share>0&&gained>0?gained/seconds/share:null;
 return {snapshot,rate:Number.isFinite(rate)?rate:null};
}
