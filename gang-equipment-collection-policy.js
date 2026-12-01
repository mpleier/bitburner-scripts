/** Every native catalogue item is a goal for every member, regardless of stat type or ROI. */
export function planGangEquipmentCollection(members,equipment,{cash=0,equipmentFraction=.99,augmentationFraction=.99,skipTransient=[],maxOrders=64}={}) {
 const missing=[],blocked=new Set(skipTransient);
 for(const member of Object.values(members||{})){
  if(typeof member?.name!=='string'||!Array.isArray(member.upgrades)||!Array.isArray(member.augmentations))continue;
  const owned=new Set([...member.upgrades,...member.augmentations]);
  for(const item of equipment||[]){
   if(typeof item?.name!=='string'||typeof item.type!=='string'||!Number.isFinite(item.cost)||item.cost<=0||owned.has(item.name))continue;
   if(missing.some(o=>o.member===member.name&&o.equipmentName===item.name))continue;
   missing.push({member:member.name,equipmentName:item.name,type:item.type,cost:item.cost,reason:'priority'});
  }
 }
 missing.sort((a,b)=>a.cost-b.cost||a.equipmentName.localeCompare(b.equipmentName)||a.member.localeCompare(b.member));
 const valid=Number.isFinite(cash)&&cash>=0&&[equipmentFraction,augmentationFraction].every(v=>Number.isFinite(v)&&v>=0&&v<=1);
 let available=valid?cash*.99:0,equip=valid?cash*Math.min(.99,equipmentFraction):0,augs=valid?cash*Math.min(.99,augmentationFraction):0;
 const orders=[];
 for(const order of missing){
  if(orders.length>=Math.max(0,Math.min(64,maxOrders)))break;
  const aug=order.type==='Augmentation';
  if(!aug&&blocked.has(order.member)||order.cost>available||order.cost>(aug?augs:equip))continue;
  orders.push(order);available-=order.cost;if(aug)augs-=order.cost;else equip-=order.cost;
 }
 return {orders,remainingCount:missing.length,remainingCost:missing.reduce((sum,o)=>sum+o.cost,0)};
}

/**
 * Decide whether the "replenish casino cash for gang equipment" loop may reset now. Each reset is a soft reset that
 * discards all cash, stats and Stanek charge for one ~$10b casino payout. On 2026-11-29 it reset while still holding
 * $5.2b, at 0% augmentation gain, against a $614b target that grew to $663b a cycle later, so it could not finish.
 * Two guards:
 *  - unspent: hold while cash is at least `spentFraction` of the last payout, so a reset never throws money away;
 *  - no-progress: hold when the remaining cost has not fallen below what it was `window` cycles ago;
 *  - too-slow: hold when, at the average fall per cycle so far, finishing would take more than `maxCycles` more
 *    resets. In BN6 on 2026-11-29 it fell $1,001b -> $979b in one ~1h cycle: about 43 more resets.
 * One observation (the lowest remaining cost seen) is kept per augmentation reset, at most 8, for the current node.
 * @returns {{reset:boolean, hold:'unspent'|'no-progress'|'too-slow'|null, record:object, changed:boolean, payout:number, baseline:number|null, cyclesLeft:number|null}}
 */
export function gangEquipmentCasinoReset({money, casinoEarnings, remainingCost, record, nodeReset, augReset, spentFraction = .1, window = 2, maxCycles = 6} = {}) {
 const history = record?.schemaVersion === 1 && record.nodeReset === nodeReset && Array.isArray(record.history) ?
  record.history.filter(h => Number.isFinite(h?.augReset) && Number.isFinite(h?.remainingCost)).slice(-8) : [];
 const current = history.find(h => h.augReset === augReset);
 const changed = Number.isFinite(remainingCost) && (!current || remainingCost < current.remainingCost);
 const updated = !changed ? history : current ? history.map(h => h === current ? {...h, remainingCost} : h) :
  [...history, {augReset, remainingCost}].slice(-8);
 const next = {schemaVersion: 1, nodeReset, history: updated};
 const payout = Number.isFinite(casinoEarnings) && casinoEarnings > 0 ? casinoEarnings : 1e10;
 const fresh = !(record?.schemaVersion === 1 && record.nodeReset === nodeReset);
 const result = (reset, hold, baseline = null, cyclesLeft = null) => ({reset, hold, record: next, changed: changed || fresh, payout, baseline, cyclesLeft});
 if (!(Number.isFinite(money) && money < payout * spentFraction)) return result(false, 'unspent');
 const prior = updated.filter(h => h.augReset < augReset);
 if (prior.length >= window) {
  const baseline = prior[prior.length - window].remainingCost;
  if (!(remainingCost < baseline)) return result(false, 'no-progress', baseline);
 }
 if (prior.length) {
  const first = prior[0], fall = (first.remainingCost - remainingCost) / prior.length;
  const cyclesLeft = fall > 0 ? remainingCost / fall : Infinity;
  if (!(cyclesLeft <= maxCycles)) return result(false, 'too-slow', first.remainingCost, cyclesLeft);
 }
 return result(true, null);
}

/** Gang achievements that all-equipment collection can help with. */
export const GANG_ACHIEVEMENTS = ['GANG', 'FULL_GANG', 'GANG_TERRITORY', 'GANG_MEMBER_POWER'];
/**
 * Whether collecting every gang equipment item (gangs.js --prioritize-all-equipment, plus autopilot's casino refill
 * resets) can still pay off. By 2026-11-29 it had spent $543b of $1,025b casino winnings in BN13 for $0.7b of gang
 * income, with all four gang achievements owned and 100% territory. It is wanted only while a gang achievement is
 * missing (or achievement status is unknown). Territory below 100% is no longer a reason: in BN6.2 on 2026-11-30 it
 * spent $59b of $93b income in one augmentation cycle with power ~10k against rivals at <=88, where territory gained
 * per clash grows only with log(power ratio)/log(50) (src/Gang/Gang.ts calculateTerritoryGain). Ordinary
 * return-based equipment buying continues. `territory` is accepted for callers and reported, not gated on.
 * @returns {{wanted:boolean, reason:string}}
 */
export function gangEquipmentCollectionWanted({owned = null, territory = null} = {}) {
 if (!Array.isArray(owned)) return {wanted: true, reason: 'achievement status unknown'};
 const missing = GANG_ACHIEVEMENTS.filter(id => !owned.includes(id));
 if (missing.length) return {wanted: true, reason: 'missing ' + missing.join(', ')};
 const where = Number.isFinite(territory) ? ' (territory ' + (territory * 100).toFixed(1) + '%)' : '';
 return {wanted: false, reason: 'all gang achievements owned' + where};
}
