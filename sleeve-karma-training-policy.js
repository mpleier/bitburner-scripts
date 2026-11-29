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
 *  Crime success does not depend on shock; shock only scales experience by (100 - shock)%. Recovering all eight sleeves
 *  from BN6's 93% shock took ~17 h at the measured 0.00154 %/s, while gym training at 7% experience and then Homicide
 *  reached -54k karma in ~9 h in the same model (2026-11-29). Models one average sleeve with closed-form recovery and
 *  training and 30 s crime steps. Returns the faster route; unknown inputs keep the recovery route. */
export function shockedKarmaRoute({sleeves=[],crime=null,karma=0,recoveryRate=0,externalKarmaPerSecond=0,nodeMultiplier=1,crimeExpMultiplier=1,
  levelMultipliers={},gymExpPerSecond=10,recoverTargets={strength:105,defense:105,dexterity:70,agility:70},trainTargets=[0,25,50,75,100,150],horizonSeconds=720000}={}){
 const remaining=54000+Number(karma);
 const shocked=sleeves.filter(s=>s&&s.shock>0&&s.sync>=100);
 const keep={action:'recover'};
 if(!shocked.length||!(remaining>0)||!crime||!(crime.time>0)||!(crime.karma>0)||!(crime.difficulty>0)||!(recoveryRate>0)||!(gymExpPerSecond>0))return keep;
 const stats=['strength','defense','dexterity','agility'],n=sleeves.filter(s=>s&&s.sync>=100).length;
 const mean=k=>shocked.reduce((sum,s)=>sum+(Number(k(s))||0),0)/shocked.length;
 const base={shock:mean(s=>s.shock),int:mean(s=>s.skills?.intelligence),exp:Object.fromEntries(stats.map(k=>[k,mean(s=>s.exp?.[k])])),
  mults:Object.fromEntries(stats.map(k=>[k,mean(s=>s.mults?.[k]??1)||1])),expMults:Object.fromEntries(stats.map(k=>[k,mean(s=>s.mults?.[k+'_exp']??1)||1])),crimeSuccess:mean(s=>s.mults?.crime_success??1)||1};
 const level=(e,k)=>Math.max(1,Math.floor((32*Math.log(e+534.6)-200)*base.mults[k]*(Number(levelMultipliers[k])||1)));
 const expFor=(target,k)=>Math.max(0,Math.exp((target/(base.mults[k]*(Number(levelMultipliers[k])||1))+200)/32)-534.6);
 const external=Math.max(0,Number(externalKarmaPerSecond)||0);
 const simulate=(recoverFirst,targets)=>{
  let t=0,earned=0,shock=base.shock;const exp={...base.exp};
  if(recoverFirst){const dt=shock/recoveryRate;t+=dt;earned+=external*dt;shock=0;}
  const factor=(100-shock)/100;
  if(!(factor>0))return Infinity;
  for(const k of stats){const need=expFor(targets[k]||0,k)-exp[k];if(need>0){const dt=need/(gymExpPerSecond*base.expMults[k]*factor);t+=dt;earned+=external*dt;exp[k]+=need;}}
  const step=30;
  while(earned<remaining&&t<horizonSeconds){
   const sleeve={skills:{...Object.fromEntries(stats.map(k=>[k,level(exp[k],k)])),intelligence:base.int},mults:{crime_success:base.crimeSuccess}};
   const chance=sleeveCrimeChance(sleeve,crime,nodeMultiplier);
   earned+=(n*chance*crime.karma/(crime.time/1000)+external)*step;
   const attempts=step/(crime.time/1000);
   for(const k of stats)exp[k]+=attempts*Math.max(0,Number(crime[k+'_exp'])||0)*base.expMults[k]*crimeExpMultiplier*(.25+.75*chance)*factor;
   t+=step;
  }
  return earned>=remaining?t:Infinity;
 };
 const recoverSeconds=simulate(true,recoverTargets);
 let best={action:'recover',etaSeconds:recoverSeconds,recoverSeconds};
 for(const target of trainTargets){
  const eta=simulate(false,{strength:target,defense:target});
  if(eta<best.etaSeconds*.9)best={action:'train',target,etaSeconds:eta,recoverSeconds};
 }
 return best;
}
