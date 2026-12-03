import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gangFallbackWait, gangCreationHost} from '../faction-policy.js';

test('a fallback host waits up to the configured time per BitNode for the preferred invitation', () => {
 const t0 = 1e12, opts = {fallbackFrom: 'Speakers for the Dead', nodeReset: 5, waitMs: 30 * 60000};
 const first = gangFallbackWait(null, {...opts, now: t0});
 assert.equal(first.wait, true); assert.deepEqual(first.record, {nodeReset: 5, host: 'Speakers for the Dead', startedAt: t0});
 assert.equal(gangFallbackWait(first.record, {...opts, now: t0 + 29 * 60000}).wait, true);
 assert.equal(gangFallbackWait(first.record, {...opts, now: t0 + 30 * 60000}).wait, false, 'then falls back');
 assert.equal(gangFallbackWait(first.record, {...opts, nodeReset: 6, now: t0 + 31 * 60000}).wait, true, 'a new BitNode restarts the wait');
 assert.equal(gangFallbackWait(null, {nodeReset: 5, now: t0}).wait, false, 'no fallback, no wait');
 assert.equal(gangFallbackWait(null, {...opts, now: t0, waitMs: 0}).wait, false, '0 minutes disables it');
});

test('the BN6.3 position (only Slum Snakes joined) is a fallback that now waits', () => {
 const plan = gangCreationHost(['Slum Snakes', 'Church of the Machine God'], {'gang-faction': 'Speakers for the Dead', 'gang-type': 'combat'});
 assert.equal(plan.host, 'Slum Snakes'); assert.equal(plan.fallbackFrom, 'Speakers for the Dead');
 const src = readFileSync(new URL('../gangs.js', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
 const wait = src.indexOf('gangFallbackWait(waitRecord'), create = src.indexOf('ns.gang.createGang(p.host)');
 assert.ok(wait > 0 && create > wait, 'the wait is checked before createGang');
 assert.match(src, /\['gang-host-wait-minutes', 60\]/);
});
test('work-for-factions reports a joined gang host instead of "no eligible host remains"', () => {
 const src=readFileSync(new URL('../work-for-factions.js',import.meta.url),'utf8');
 assert.match(src,/const message=hostPlan\.host\?`INFO: Gang host \$\{hostPlan\.host\} joined;/);
});
