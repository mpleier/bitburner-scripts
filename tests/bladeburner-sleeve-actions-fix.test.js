import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sleeveBladeburnerTasks, sleeveReputationReservations } from '../sleeve-policy.js';

const sleeve = (charisma = 100) => ({ shock: 0, sync: 100, skills: { hacking: 100, strength: 100, defense: 100, dexterity: 100, agility: 100, charisma, intelligence: 100 }, mults: {} });
const basePlan = { chaos: 0, threshold: 0.99, rankReady: true, chance: [0.5, 0.6], counts: { Assassination: 100 } };

test('spare healthy sleeves use Hyperbolic Regeneration Chamber when stamina is low or a Black Op is planned', () => {
  const sleeves = Array.from({ length: 4 }, () => sleeve());
  const low = sleeveBladeburnerTasks(sleeves, [], { ...basePlan, stamina: [20, 100] });
  assert.equal(Object.values(low).filter(action => action === 'Hyperbolic Regeneration Chamber').length, 4);
  const planned = sleeveBladeburnerTasks(sleeves, [], { ...basePlan, stamina: [100, 100], target: 'Operation X' });
  assert.equal(Object.values(planned).filter(action => action === 'Hyperbolic Regeneration Chamber').length, 4);
  const resting = sleeveBladeburnerTasks(sleeves, [], { ...basePlan, stamina: [100, 100] });
  assert.ok(!Object.values(resting).includes('Hyperbolic Regeneration Chamber'));
});

test('adaptive spare-sleeve scoring uses Field Analysis rank/exp gains and Training permanent stamina bonus', () => {
  const sleeves = Array.from({ length: 4 }, () => sleeve());
  const analysis = sleeveBladeburnerTasks(sleeves, [], { ...basePlan, rankMult: 20, stamina: undefined });
  assert.ok(Object.values(analysis).includes('Field Analysis'));
  const training = sleeveBladeburnerTasks(sleeves, [], { ...basePlan, stamina: [100, 100] });
  assert.ok(Object.values(training).includes('Training'));
  const disabled = sleeveBladeburnerTasks(sleeves, [], { ...basePlan, stamina: [100, 100], disableTraining: true });
  assert.ok(!Object.values(disabled).includes('Training'));
});

test('contract and team-building options reserve sleeves within adaptive scoring', () => {
  const sleeves = Array.from({ length: 8 }, (_, i) => sleeve(i === 6 ? 5000 : 100));
  const result = sleeveBladeburnerTasks(sleeves, [], basePlan, [], true, {
    enableBladeburnerContracts: true,
    enableBladeburnerTeamBuilding: true,
    contractCandidates: [1, 2, 3],
  });
  assert.equal(result[1], 'Take on contracts');
  assert.equal(result[2], 'Take on contracts');
  assert.equal(result[3], 'Take on contracts');
  assert.equal(result[0], 'Support main sleeve');
  assert.equal(result[6], 'Recruitment');
  assert.equal(sleeveReputationReservations(result).includes(6), true);
  const policy = readFileSync(new URL('../sleeve-policy.js', import.meta.url), 'utf8');
  assert.match(policy, /Math\.pow\(cha, 0\.45\) \/ \(humans \+ 1\)/);
  assert.match(policy, /sleeveRecruitmentChance\(charisma, teamSize = 0, sleeveSize = 0\)/);
});
