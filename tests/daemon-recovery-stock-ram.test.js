import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as hackingPolicy from '../hacking-policy.js';

const daemon = readFileSync(new URL('../daemon.js', import.meta.url), 'utf8');

test('weaken-after-growth pads once, not twice', () => {
  const calc = hackingPolicy.weakenThreadsAfterGrowth ?? (() => NaN);
  assert.equal(calc(100, 0.004, 0.05, 4), 32);
  assert.notEqual(calc(100, 0.004, 0.05, 4), 128);
});

test('weaken-after-growth keeps the minimum-two rule when padding > 1', () => {
  const calc = hackingPolicy.weakenThreadsAfterGrowth ?? (() => NaN);
  assert.equal(calc(1, 0.004, 0.05, 4), 2);
  assert.equal(calc(100, 0.004, 0.05, 1), 8);
  assert.equal(calc(0.0001, 0.004, 0.05, 1), 1);
});

test('unpadded grow helper omits recovery padding', () => {
  const grow = hackingPolicy.unpaddedGrowThreadsAfterTheft ?? (() => NaN);
  assert.equal(grow(1e9, 2.2, 1), 3);
  assert.equal(grow(2, 2.2, 1), 2);
});

test('daemon computes weaken-after-growth from unpadded grow threads and pads once', () => {
  assert.match(daemon, /unpaddedGrowThreadsAfterTheft\(this\.getMaxMoney\(\), this\.cyclesNeededForGrowthCoefficientAfterTheft\(\), this\.serverGrowthPercentage\(\)\)/);
  assert.match(daemon, /weakenThreadsAfterGrowth\(unpaddedGrowThreads, growthThreadHardening, actualWeakenPotency\(\), recoveryThreadPadding\)/);
  const body = daemon.slice(daemon.indexOf('getWeakenThreadsNeededAfterGrowth()'), daemon.indexOf('hasRoot()'));
  assert.doesNotMatch(body, /getGrowThreadsNeededAfterTheft\(\)/);
});

test('stock manipulation server map matches game server hostnames and stock symbols', () => {
  const match = daemon.match(/const serverStockSymbols = Object\.fromEntries\(\[([\s\S]*?)\]\);/);
  assert.ok(match, 'serverStockSymbols map must be present');
  const map = Object.fromEntries([...match[1].matchAll(/\["([^"]+)",\s*"([^"]+)"\]/g)].map(([, server, symbol]) => [server, symbol]));
  assert.deepEqual(map, {
    foodnstuff: 'FNS', 'sigma-cosmetics': 'SGC', 'omega-net': 'OMGA', computek: 'CTK', netlink: 'NTLK', syscore: 'SYSC',
    catalyst: 'CTYS', 'lexo-corp': 'LXO', 'alpha-ent': 'APHE', 'rho-construction': 'RHOC', joesguns: 'JGN',
    aerocorp: 'AERO', 'global-pharm': 'GPH', omnia: 'OMN', defcomm: 'DCOMM', solaris: 'SLRS', icarus: 'ICRS',
    'univ-energy': 'UNV', 'nova-med': 'NVMD', 'titan-labs': 'TITN', microdyne: 'MDYN', stormtech: 'STM',
    helios: 'HLS', vitalife: 'VITA', fulcrumtech: 'FLCM', '4sigma': 'FSIG', 'kuai-gong': 'KGI', omnitek: 'OMTK',
    blade: 'BLD', clarkinc: 'CLRK', ecorp: 'ECP', megacorp: 'MGCP',
  });
  assert.equal(map.fulcrumassets, undefined);
  assert.equal(map.comptek, undefined);
  assert.equal(map.computek, 'CTK');
  assert.equal(map.joesguns, 'JGN');
  assert.equal(map['watchdog-security'], undefined);
});
