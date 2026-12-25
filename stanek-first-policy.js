import {achievementActionAllowed} from './achievement-policy.js';

/** Stanek's Gift must be accepted before any non-NeuroFlux augmentation is purchased. */
export const stanekGiftName = "Stanek's Gift - Genesis";
const neuroFluxName = 'NeuroFlux Governor';

export function stanekAccess(reset) {
  if (reset?.currentNode === 8)
    return {eligible: false, reason: 'Stanek grid is negligible in BN8 (StaneksGiftExtraSize -99)'};
  const sf13 = Number(reset?.ownedSF?.[13] ?? reset?.ownedSF?.get?.(13) ?? 0);
  if (!(reset?.currentNode === 13 || sf13 > 0))
    return {eligible: false, reason: 'Stanek requires SF13 or BitNode 13'};
  return {eligible: true, reason: null};
}

/** Autopilot writes the challenge profile once per BitNode; until then the file is missing or describes the previous node.
 * challengeProfile only starts a challenge in a node's first 45 seconds, so after a minute there is nothing to wait for. */
function challengeUndecided(ns, reset) {
  if (reset.currentNode !== 13 || !(Date.now() - reset.lastNodeReset < 60000)) return false;
  try { return JSON.parse(ns.read('tasks/achievement-profile.json')).nodeReset !== reset.lastNodeReset; }
  catch { return true; }
}

export function stanekFirstState(ns) {
  const reset = ns.getResetInfo();
  const access = stanekAccess(reset);
  if (!access.eligible)
    return {eligible: false, installed: false, canAccept: false, blockers: [], reason: access.reason};
  let owned, installed;
  try {
    owned = ns.singularity.getOwnedAugmentations(true);
    installed = ns.singularity.getOwnedAugmentations(false);
  } catch {
    return {eligible: false, installed: false, canAccept: false, blockers: [], reason: 'Augmentation ownership unavailable'};
  }
  if (!Array.isArray(owned) || !Array.isArray(installed))
    return {eligible: false, installed: false, canAccept: false, blockers: [], reason: 'Invalid augmentation ownership'};
  if (installed.includes(stanekGiftName))
    return {eligible: true, installed: true, canAccept: false, blockers: [], reason: 'Stanek already installed'};
  if (!achievementActionAllowed(ns, 'stanek'))
    return {eligible: false, installed: false, canAccept: false, reserved: true, blockers: [], reason: 'Refused for the BN13 challenge'};
  if (challengeUndecided(ns, reset))
    return {eligible: false, installed: false, canAccept: false, pending: true, blockers: [], reason: 'Waiting for autopilot to decide the BN13 challenge'};
  const blockers = owned.filter(name => name !== neuroFluxName && name !== stanekGiftName);
  return {eligible: true, installed: false, canAccept: blockers.length === 0, blockers,
    reason: blockers.length ? 'Other augmentations already block the Church' : 'Ready to accept Stanek first'};
}

export function ensureStanekFirst(ns) {
  const state = stanekFirstState(ns);
  if (!state.eligible || state.installed || !state.canAccept) return state;
  try {
    return {...state, accepted: ns.stanek.acceptGift() === true};
  } catch (error) {
    return {...state, accepted: false, reason: String(error)};
  }
}
