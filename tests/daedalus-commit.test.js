import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {planRedPill, daedalusEntryEtaMs, DAEDALUS_COMMIT_MS, DAEDALUS_COMMIT_MIN_RUN_MS} from '../red-pill-policy.js';
import {nodeRouteSnapshotSource, routeRequiredExperience} from '../node-route-policy.js';

const hour = 3600000, augReset = 1_000_000;
const training = (seconds) => Object.fromEntries(['strength', 'defense', 'dexterity', 'agility'].map(k => [k, {need: seconds * 1000, rate: 1000}]));
const snap = (patch = {}) => ({singularityKnown: true, daedalus: false, hasRedPill: false, queuedRedPill: false, installedAugs: 65, daedalusAugsRequired: 30,
 hacking: 160, combatReady: false, worth: 2e9, augReset, at: augReset + 20 * 60000, combatTraining: training(1800), ...patch});

test('entry ETA trains one stat at a time from the best gym rate', () => {
 assert.equal(daedalusEntryEtaMs(snap()), 4 * 1800 * 1000);
 assert.equal(daedalusEntryEtaMs(snap({combatReady: true})), 0);
 const t = training(100); t.agility = {need: 0, rate: 0};
 assert.equal(daedalusEntryEtaMs(snap({combatTraining: t})), 3 * 100 * 1000, 'a finished stat needs no rate');
 const u = training(100); u.defense = {need: 5, rate: 0};
 assert.equal(daedalusEntryEtaMs(snap({combatTraining: u})), null);
 assert.equal(daedalusEntryEtaMs(snap({combatTraining: undefined})), null);
});

test('both requirements inside the window commit the run: resets held, $100b reserved', () => {
 const cashRate = (100e9 - 2e9) / (3 * 3600); // $100b in 3h
 const r = planRedPill(snap(), {cashRate});
 assert.equal(r.stage, 'commit'); assert.equal(r.active, true); assert.equal(r.holdResets, true); assert.equal(r.reserve, 100e9);
 assert.equal(r.entryEtaMs, 2 * hour); assert.ok(Math.abs(r.cashEtaMs - 3 * hour) < 1000); assert.equal(r.etaMs, r.cashEtaMs);
 assert.match(r.reason, /Committed to Daedalus: 1,500 combat in ~2\.0h, \$100b in ~3\.0h/);
});

test('the live numbers do not commit: cash would take days', () => {
 // ~$330k/s of non-casino income, $97.9b short.
 const r = planRedPill(snap({worth: 2.09e9}), {cashRate: 330e3});
 assert.equal(r.stage, 'prepare'); assert.equal(r.holdResets, false); assert.equal(r.reserve, 0);
 assert.match(r.reason, /estimated 82\.\dh; commits within 6\.0h/);
});

test('a young run is not committed on the post-install casino burst, an old commitment holds with hysteresis', () => {
 const burst = planRedPill(snap({at: augReset + DAEDALUS_COMMIT_MIN_RUN_MS - 1}), {cashRate: 50e6});
 assert.equal(burst.stage, 'prepare');
 const slow = (100e9 - 2e9) / (9 * 3600); // 9h: outside 6h, inside 12h
 assert.equal(planRedPill(snap(), {cashRate: slow}).stage, 'prepare');
 assert.equal(planRedPill(snap(), {cashRate: slow}, {previousStage: 'commit'}).stage, 'commit');
 assert.equal(planRedPill(snap(), {cashRate: (100e9 - 2e9) / (13 * 3600)}, {previousStage: 'commit'}).stage, 'prepare', 'released past 2x the window');
 assert.equal(planRedPill(snap({at: augReset + 1000}), {cashRate: slow}, {previousStage: 'commit'}).stage, 'commit', 'an existing commitment is not dropped for run age');
});

test('unmet augmentations, unknown rates and ready stats keep the previous behaviour', () => {
 assert.equal(planRedPill(snap({installedAugs: 10}), {cashRate: 1e9}).stage, 'prepare');
 assert.equal(planRedPill(snap({installedAugs: 10}), {cashRate: 1e9}).reason, 'Build augmentation count and entry stats before committing to Daedalus');
 assert.match(planRedPill(snap(), {}).reason, /estimate unavailable: combat 2\.0h, cash unknown/);
 const join = planRedPill(snap({combatReady: true}), {});
 assert.deepEqual([join.stage, join.holdResets, join.reserve], ['join', true, 100e9]);
});

test('the route snapshot measures XP needed for 1,500 and the best gym rate with formulas', () => {
 const gymRate = {'Powerhouse Gym': 40, 'Snap Fitness Gym': 20, 'Millenium Fitness Gym': 30};
 const p = {exp: {hacking: 100, strength: 1e6, defense: 1e6, dexterity: 1e6, agility: 1e6}, skills: {hacking: 100, strength: 300, defense: 300, dexterity: 300, agility: 300},
  mults: {hacking: 1, faction_rep: 1, strength: 2, defense: 2, dexterity: 2, agility: 2}, money: 0, city: 'Aevum', factions: []};
 const ns = {getPlayer: () => p, getResetInfo: () => ({lastAugReset: 1, lastNodeReset: 1, currentNode: 13, ownedAugs: {}}), serverExists: () => false, ps: () => [],
  fileExists: f => f === 'Formulas.exe', getServerMaxRam: () => 0, getServerUsedRam: () => 0, read: () => '',
  enums: {LocationName: {Sector12PowerhouseGym: 'Powerhouse Gym', AevumSnapFitnessGym: 'Snap Fitness Gym', VolhavenMilleniumFitnessGym: 'Millenium Fitness Gym'},
   GymType: {strength: 'str', defense: 'def', dexterity: 'dex', agility: 'agi'}},
  formulas: {work: {gymGains: (_p, type, gym) => ({strExp: type === 'str' ? gymRate[gym] : 0, defExp: type === 'def' ? gymRate[gym] : 0, dexExp: type === 'dex' ? gymRate[gym] : 0, agiExp: type === 'agi' ? gymRate[gym] : 0})}}};
 const s = vm.runInNewContext(nodeRouteSnapshotSource(false, false, {StrengthLevelMultiplier: .7, DefenseLevelMultiplier: .7, DexterityLevelMultiplier: .7, AgilityLevelMultiplier: .7}), {ns});
 const need = routeRequiredExperience(1500, 2 * .7) - 1e6;
 assert.ok(need > 0);
 assert.equal(s.combatTraining.strength.need, need); assert.equal(s.combatTraining.strength.rate, 200, 'best gym (Powerhouse) at 5 cycles per second');
 assert.equal(daedalusEntryEtaMs(s), 4 * need / 200 * 1000);
});

test('work-for-factions trains for a committed Daedalus run before the cash is there', () => {
 const w = readFileSync(new URL('../work-for-factions.js', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
 assert.match(w, /const daedalusCommitted = factionName === 'Daedalus' && \['commit', 'join'\]\.includes\(readNodeRoutePlan\(ns\)\?\.redPill\?\.stage\);\n\s*if \(moneyGate && !daedalusCommitted\) return/);
 const a = readFileSync(new URL('../autopilot.js', import.meta.url), 'utf8');
 assert.match(a, /planRedPill\(s,routeObservation,\{route:committedRoute\(routePlan\),previousStage:lastRedPillStage\}\);\s*lastRedPillStage=routePlan\.redPill\.stage;/);
 assert.equal(DAEDALUS_COMMIT_MS, 6 * hour);
});
