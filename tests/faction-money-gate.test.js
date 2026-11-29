import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {unaffordableFactionInvite} from '../faction-policy.js';

test('billion-dollar faction gates defer the invite until the money is there', () => {
 // The live case: $4.4b on hand, Daedalus wants $100b (and 2500 hack), Covenant $75b, Illuminati $150b.
 for (const required of [75e9, 100e9, 150e9]) assert.match(unaffordableFactionInvite(required, 4.394e9), /not grinding/);
 assert.match(unaffordableFactionInvite(100e9, 4.394e9), /\$100b.*\$4\.4b/);
 assert.equal(unaffordableFactionInvite(100e9, 100e9), null);
 assert.equal(unaffordableFactionInvite(75e9, 80e9), null);
});

test('small cash gates and factions without one never block the grind', () => {
 for (const required of [undefined, 0, 1e6, 15e6, 50e6, 999e6]) assert.equal(unaffordableFactionInvite(required, 0), null);
 assert.match(unaffordableFactionInvite(1e9, NaN), /\$0\.0m/); // unreadable money counts as none
});

test('work-for-factions checks the cash gate before any crime or studying', () => {
 const source = readFileSync(new URL('../work-for-factions.js', import.meta.url), 'utf8');
 const start = source.indexOf('async function earnFactionInvite('), body = source.slice(start, source.indexOf('\nasync function ', start + 10));
 const gate = body.indexOf('unaffordableFactionInvite(requiredMoneyByFaction[factionName], player.money)');
 assert.ok(gate > 0, 'gate is called inside earnFactionInvite');
 for (const later of ['crimeForKillsKarmaStats(', 'study(ns, false, "Algorithms")', 'trainCombatStatAtGym(', 'monitorStudies('])
  if (body.includes(later)) assert.ok(gate < body.indexOf(later), 'gate precedes ' + later);
 assert.ok(body.slice(gate, gate + 450).includes('if (moneyGate && !daedalusCommitted) return'), 'an unaffordable invite returns before grinding');
 assert.match(body, /const daedalusCommitted = factionName === 'Daedalus' &&/, 'only a committed Daedalus run is exempt');
});
