/** Whether a shocked sleeve should recover rather than do shock-scaled work (gym, study, faction or company work).
 *  Those gains, including the XP shared with the player, scale by (100-shock)% (src/PersonObjects/Sleeve/Work). Shock
 *  falls 0.0001/cycle passively and 0.0003/cycle while recovering, both times the intelligence bonus
 *  (Sleeve.ts process, SleeveRecoveryWork.ts). A second of recovery forgoes (1-shock/100) of work and lowers shock by
 *  the extra rate for every later second until passive recovery would have cleared it, within the horizon. The old
 *  5% random roll left a sleeve at 79 shock doing one-fifth-strength work for ~40 h. */
export function sleeveShockRecoveryWorthwhile({shock,intelligence=0,horizonSeconds=24*3600}={}){
 if(!Number.isFinite(shock)||shock<=0||shock>100||!Number.isFinite(horizonSeconds)||horizonSeconds<=0)return false;
 const bonus=1+.75*Math.pow(Math.max(0,Number(intelligence)||0),.8)/600;
 const passive=.0005*bonus,extra=.001*bonus;
 const gain=extra/100*Math.min(horizonSeconds,shock/passive),cost=1-shock/100;
 return gain>cost;
}
