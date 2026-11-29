import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {darknetUnlockPurchases, DARKNET_UNLOCK_PRICES} from '../darknet-economics-policy.js';

test('TOR and DarkscapeNavigator are bought only from money above reserve.txt', () => {
 // The live case: ~$350M of casino cash, an augmentation reserve holding most of it.
 assert.deepEqual(darknetUnlockPurchases({money: 350e6, reserve: 320e6, hasTor: false, hasNavigator: false}), {tor: true, navigator: false});
 assert.deepEqual(darknetUnlockPurchases({money: 350e6, reserve: 349.9e6, hasTor: false, hasNavigator: false}), {tor: false, navigator: false});
 assert.deepEqual(darknetUnlockPurchases({money: 350e6, reserve: 299.8e6, hasTor: false, hasNavigator: false}), {tor: true, navigator: true});
 assert.deepEqual(darknetUnlockPurchases({money: 350e6, reserve: 299.9e6, hasTor: false, hasNavigator: false}), {tor: true, navigator: false}, 'both must fit together');
 assert.deepEqual(darknetUnlockPurchases({money: 60e6, reserve: 10e6, hasTor: true, hasNavigator: false}), {tor: false, navigator: true});
 assert.deepEqual(darknetUnlockPurchases({money: 1e12, reserve: 0, hasTor: true, hasNavigator: true}), {tor: false, navigator: false});
});

test('bad money or reserve values never authorize a purchase beyond what is safe', () => {
 assert.deepEqual(darknetUnlockPurchases({money: NaN, reserve: 0, hasTor: false, hasNavigator: false}), {tor: false, navigator: false});
 assert.deepEqual(darknetUnlockPurchases({money: 1e9, reserve: NaN, hasTor: false, hasNavigator: false}), {tor: true, navigator: true}, 'unreadable reserve counts as none, like tor-manager');
 assert.equal(DARKNET_UNLOCK_PRICES.navigator, 50e6); assert.equal(DARKNET_UNLOCK_PRICES.tor, 200e3);
});

test('darknet-manager routes both purchases through the reserve rule', () => {
 const s = readFileSync(new URL('../darknet-manager.js', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
 const body = s.slice(s.indexOf('const ensureDarknetUnlock = () => {'), s.indexOf('};', s.indexOf('const ensureDarknetUnlock = () => {')));
 assert.match(body, /darknetUnlockPurchases\(\{ money: ns\.getPlayer\(\)\.money, reserve: Number\(ns\.read\('reserve\.txt'\)\) \|\| 0/);
 assert.ok(body.indexOf('if (buy.tor)') < body.indexOf('purchaseTor()'));
 assert.ok(body.indexOf('if (buy.navigator') < body.indexOf('purchaseProgram('));
});
