import test from 'node:test';
import assert from 'node:assert/strict';
import {solveAdvancedPassword} from '../darknet-advanced.js';
import {solveFeedbackPassword} from '../darknet-solvers.js';

// Ported from bitburner-src/src/DarkNet/controllers/ServerGenerator.ts.
const smallPrimes = [
  2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47, 53, 59, 61, 67, 71, 73, 79, 83, 89, 97,
];
const largePrimes = [
  1069, 1409, 1471, 1567, 1597, 1601, 1697, 1747, 1801, 1889, 1979, 1999, 2063, 2207, 2371, 2503, 2539, 2693, 2741,
  2753, 2801, 2819, 2837, 2909, 2939, 3169, 3389, 3571, 3761, 3881, 4217, 4289, 4547, 4729, 4789, 4877, 4943, 4951,
  4957, 5393, 5417, 5419, 5441, 5519, 5527, 5647, 5779, 5881, 6007, 6089, 6133, 6389, 6451, 6469, 6547, 6661, 6719,
  6841, 7103, 7549, 7559, 7573, 7691, 7753, 7867, 8053, 8081, 8221, 8329, 8599, 8677, 8761, 8839, 8963, 9103, 9199,
  9343, 9467, 9551, 9601, 9739, 9749, 9859,
];

const getPasswordMadeUpOfPrimesProduct = (difficulty = 1, random = Math.random) => {
  const scale = Math.min(difficulty / 2, 15);
  let password;
  do {
    password = BigInt(Math.floor(random() * 5 * (scale + 1)) + 1);
    for (let i = 0; i < scale / 3; i++) {
      if (random() < 0.5) password *= BigInt(Math.ceil(random() * 5));
      else password *= BigInt(smallPrimes[Math.floor(random() * smallPrimes.length)]);
    }
    if (difficulty > 12) password *= BigInt(largePrimes[Math.floor(random() * largePrimes.length)]);
    if (difficulty > 24) password *= BigInt(largePrimes[Math.floor(random() * largePrimes.length)]);
  } while (BigInt(Number(password)) !== password);
  return password.toString();
};

const seededRandom = seed => {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 4294967296;
  };
};

const sequenceRandom = values => {
  const queue = [...values];
  return () => queue.shift() ?? 0;
};

async function solveFactori(details, probeMany, probe = null) {
  const attempts = [];
  const divides = value => BigInt(details.password) % BigInt(value) === 0n;
  const single = probe ?? (async raw => {
    const guess = String(Number(raw));
    attempts.push(guess);
    if (guess === details.password) return {success: true, password: guess};
    return {feedback: {data: divides(guess) ? 'true' : 'false'}};
  });
  const batch = probeMany ? async list => {
    attempts.push(...list.map(String));
    return list.map(raw => {
      const guess = String(Number(raw));
      if (guess === details.password) return {feedback: {data: 'true'}};
      return {feedback: {data: divides(guess) ? 'true' : 'false'}};
    });
  } : null;
  const state = {};
  let result = null;
  for (let turn = 0; turn < 64 && !result?.success; turn++) {
    result = await solveAdvancedPassword({modelId: 'Factori-Os', passwordLength: details.password.length,
      passwordFormat: 'numeric', passwordHint: '', data: '', difficulty: details.difficulty},
      single, async () => ({success: true, logs: []}), state, null, null, batch);
  }
  return {result, attempts};
}

test('Factori-Os batch success from a one-element authenticateMany result returns immediately', async () => {
  const password = '7';
  const batches = [];
  const details = {hostname: 'dark:test', modelId: 'Factori-Os', passwordLength: 1,
    passwordFormat: 'numeric', passwordHint: '', data: ''};
  const result = await solveFeedbackPassword(details,
    async guess => ({success: guess === password, code: guess === password ? 200 : 401}),
    async () => ({success: true, logs: []}),
    {},
    null, null,
    async passwords => {
      batches.push(passwords);
      return passwords.includes(password) ? {success: true, password} : {success: false, code: 401};
    });
  assert.equal(result?.success, true, JSON.stringify(result));
  assert.equal(result.password, password);
  assert.ok(batches.some(list => list.includes(password)), 'the batch contained the password');
});

test('low-difficulty game passwords never scan large primes', async () => {
  const difficulty = 10;
  const password = getPasswordMadeUpOfPrimesProduct(difficulty, seededRandom(7));
  const {result, attempts} = await solveFactori({password, difficulty}, true);
  assert.equal(result?.success, true, JSON.stringify(result));
  assert.equal(result.password, password);
  const largeAttempts = attempts.map(Number).filter(value => largePrimes.includes(value));
  assert.equal(largeAttempts.length, 0, `probed large primes ${largeAttempts.join(',')}`);
});

test('difficulty above 12 stops scanning after one large prime is found', async () => {
  const difficulty = 13;
  const width = largePrimes.length;
  const password = getPasswordMadeUpOfPrimesProduct(difficulty, sequenceRandom([
    0.1, 0.9, 0, 0.9, 0, 0.9, 0, 1.5 / width,
  ]));
  assert.equal(password, String(4 * 2 * 2 * 2 * largePrimes[1]));
  const {result, attempts} = await solveFactori({password, difficulty}, true);
  assert.equal(result?.success, true, JSON.stringify(result));
  assert.equal(result.password, password);
  const largeAttempts = attempts.map(Number).filter(value => largePrimes.includes(value));
  assert.ok(largeAttempts.length <= 8, `${largeAttempts.length} large primes probed`);
  assert.ok(!largeAttempts.includes(largePrimes.at(-1)));
});

test('difficulty above 24 allows a second large prime', async () => {
  const difficulty = 25;
  const width = largePrimes.length;
  const password = getPasswordMadeUpOfPrimesProduct(difficulty, sequenceRandom([
    0.1, 0.9, 0, 0.9, 0, 0.9, 0, 0.9, 0, 0.9, 0, 1.5 / width, 30.5 / width,
  ]));
  const largeFactors = largePrimes.filter(prime => BigInt(password) % BigInt(prime) === 0n);
  assert.deepEqual(largeFactors, [largePrimes[1], largePrimes[30]]);
  const {result, attempts} = await solveFactori({password, difficulty}, true);
  assert.equal(result?.success, true, JSON.stringify(result));
  assert.equal(result.password, password);
  const largeAttempts = attempts.map(Number).filter(value => largePrimes.includes(value));
  assert.ok(largeAttempts.length < largePrimes.length, `${largeAttempts.length} large primes probed`);
});
