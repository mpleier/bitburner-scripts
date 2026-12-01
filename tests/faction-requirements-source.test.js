import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, existsSync} from 'node:fs';

// Cross-check work-for-factions.js's hard-coded invite requirements against the game source, when a checkout of
// bitburner-src sits next to this repository. The tables avoid the RAM of ns.singularity.getFactionInviteRequirements;
// this test keeps them honest instead.
const sourcePath = new URL('../../bitburner-src/src/Faction/FactionInfo.tsx', import.meta.url);
const enumPath = new URL('../../bitburner-src/src/Faction/Enums.ts', import.meta.url);

test('hard-coded faction invite requirements match the game source', {skip: !existsSync(sourcePath) && 'bitburner-src not checked out'}, () => {
 const info = readFileSync(sourcePath, 'utf8'), enums = readFileSync(enumPath, 'utf8');
 const names = Object.fromEntries([...enums.matchAll(/(\w+) = "([^"]+)"/g)].map(m => [m[1], m[2]]));
 const reqs = {};
 for (const block of info.split(/\n  \[FactionName\./).slice(1)) {
  const key = block.match(/^(\w+)\]/)?.[1], invite = block.match(/inviteReqs: \[([\s\S]*?)\],\n/)?.[1];
  if (!key || !invite || !names[key]) continue;
  const r = {};
  const hack = invite.match(/haveSkill\("hacking", (\d+)\)/); if (hack) r.hack = +hack[1];
  const combat = invite.match(/haveCombatSkills\((\d+)\)/); if (combat) r.combat = +combat[1];
  const karma = invite.match(/haveKarma\(-(\d+)\)/); if (karma) r.karma = +karma[1];
  const kills = invite.match(/haveKilledPeople\((\d+)\)/); if (kills) r.kills = +kills[1];
  reqs[names[key]] = r;
 }
 const src = readFileSync(new URL('../work-for-factions.js', import.meta.url), 'utf8');
 const table = name => JSON.parse(src.match(new RegExp(`const ${name} = (\\{[^}]*\\});`))[1].replace(/"/g, '"'));
 for (const [field, name] of [['hack', 'requiredHackByFaction'], ['combat', 'requiredCombatByFaction'], ['karma', 'requiredKarmaByFaction'], ['kills', 'requiredKillsByFaction']])
  for (const [faction, value] of Object.entries(table(name)))
   assert.equal(value, reqs[faction]?.[field], `${faction} ${field}: script ${value}, game ${reqs[faction]?.[field]}`);
});
