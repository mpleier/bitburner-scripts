import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../work-for-factions.js', import.meta.url), 'utf8').replaceAll('\r\n', '\n');

function extractExpression(pattern, label) {
  const match = source.match(pattern);
  assert.ok(match, `expected ${label} in work-for-factions.js`);
  return match[1];
}

test('a backdoored company position required rep from the API is used as-is', () => {
  // getCompanyPositionInfo already returns requiredReputation * 0.75 for a backdoored company.
  const apiRep = 400000 * 0.75;
  const requiredExpr = extractExpression(
    /const requiredRep = (?!nextRep)([^;]+);/,
    'requiredRep expression'
  );
  const requiredRep = new Function('entry', 'backdoored', `return ${requiredExpr};`)(
    { info: { requiredReputation: apiRep } },
    true
  );
  assert.equal(requiredRep, apiRep);

  const nextExpr = extractExpression(/const nextRep = ([^;]+);/, 'nextRep expression');
  const nextRep = new Function('nextInfo', 'repRequiredForFaction', 'backdoored', `return ${nextExpr};`)(
    { info: { requiredReputation: apiRep } },
    400000,
    true
  );
  assert.equal(nextRep, apiRep);
});
