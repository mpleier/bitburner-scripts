import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('all Bladeburner sleeve artifact readers reject a mismatched nodeReset', () => {
  const stats = readFileSync(new URL('../stats.js', import.meta.url), 'utf8');
  assert.match(stats, /saved\?\.nodeReset===resetInfo\.lastNodeReset/);
  const sleeve = readFileSync(new URL('../sleeve.js', import.meta.url), 'utf8');
  assert.match(sleeve, /saved\.nodeReset===reset\.lastNodeReset&&saved\.at/);
  assert.match(sleeve, /saved\.nodeReset===reset\.lastNodeReset&&saved\.augReset/);
});

test('stale Bladeburner sleeve artifacts are cleared or rewritten on a node reset', () => {
  const sleeve = readFileSync(new URL('../sleeve.js', import.meta.url), 'utf8');
  assert.match(sleeve, /clearedBladeburnerArtifactsNodeReset!==reset\.lastNodeReset/);
  assert.match(sleeve, /saved\.nodeReset!==reset\.lastNodeReset\)await ns\.write\(file,''/);
  const bladeburner = readFileSync(new URL('../bladeburner.js', import.meta.url), 'utf8');
  assert.match(bladeburner, /saved\.nodeReset!==resetInfo\.lastNodeReset\)await ns\.write\(file,''/);
  assert.match(bladeburner, /tasks\/bladeburner-sleeve-plan\.json/);
});
