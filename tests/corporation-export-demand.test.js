import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const manager = readFileSync(new URL('../corporation-manager.js', import.meta.url), 'utf8');

test('a consuming target receives its consumption minus a tenth of its stock, never a negative export', () => {
  // Division.ts:644-646 and 905-906 record consumption as negative target productionAmount (IPROD);
  // Division.ts:733-735 pass IPROD and target stored (IINV); Division.ts:730-743 evaluate the formula per second.
  const formula = manager.match(/const CONSUMER_EXPORT_FORMULA = "([^"]+)";/)?.[1];
  assert.ok(formula, 'consumer export formula must exist');
  assert.equal(formula, '(IPROD+IINV/10)*(-1)');
  const evaluate = new Function('IPROD', 'IINV', `return ${formula};`);
  assert.equal(evaluate(-100, 0), 100, 'exports what the target consumes when it has no stock');
  assert.equal(evaluate(-100, 500), 50, 'leaves a tenth of the target stock as a buffer');
  assert.equal(evaluate(-100, 1000) + 0, 0, 'a full ten-second buffer stops the export');
  assert.ok(evaluate(-100, 2000) < 0, 'surplus evaluates negative, which Division.ts:758 skips so exports stay non-negative');
  assert.match(manager, /const consumer = Object\.hasOwn\(target\.industry\.requiredMaterials \|\| \{\}, material\);/);
  const route = manager.indexOf("const material = safe('Read existing export routes'");
  const consumer = manager.indexOf('c.exportMaterial(sourceDiv, city, targetDiv, city, sourceMat, formula)', route);
  const fallback = manager.indexOf('c.exportMaterial(sourceDiv, city, targetDiv, city, sourceMat, EXPORT_FORMULA)', route);
  assert.ok(route > 0 && consumer > route && fallback > route,
    'consuming targets use the demand formula; other targets keep the production-driven formula');
});

test('several sources to one consuming target each send only their share of demand', () => {
  // Division.ts:761-762 adds every route's importAmount without splitting, so the manager divides the demand.
  const formula = manager.match(/const CONSUMER_EXPORT_FORMULA = "([^"]+)";/)?.[1];
  assert.ok(formula, 'consumer export formula must exist');
  assert.match(manager, /const sources = data\.filter\(item => item\.name !== target\.name && item\.industry\.producedMaterials\?\.includes\(material\)\);/);
  assert.match(manager, /routes\.push\(\[source\.name, material, target\.name, sources\.length, consumer\]\);/);
  assert.match(manager, /sourceCount > 1 \? `\$\{CONSUMER_EXPORT_FORMULA\}\/\$\{sourceCount\}` : CONSUMER_EXPORT_FORMULA/);
  const split = new Function('IPROD', 'IINV', `return ${formula}/2;`);
  assert.equal(split(-100, 0), 50, 'two sources each send half the demand');
});
