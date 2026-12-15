import test from 'node:test';
import assert from 'node:assert/strict';
import {solveMastermindPassword} from '../darknet-solvers.js';

// Port of the game's Mastermind feedback (v3.1.0 authentication.ts / darknetAuthUtils.ts).
function gameFeedback(guess, password) {
  const exact = password.split('').map((digit, i) => digit === guess[i]).filter(Boolean).length;
  const remainingPassword = password.split('').filter((digit, i) => digit !== guess[i]);
  const remainingGuess = guess.split('').filter((digit, i) => digit !== password[i]);
  const misplaced = remainingGuess.filter((digit, i) => {
    const inGuessThusFar = remainingGuess.slice(0, i).filter(prev => prev === digit).length;
    const inPassword = remainingPassword.filter(prev => prev === digit).length;
    return remainingPassword.includes(digit) && inGuessThusFar < inPassword;
  }).length;
  return `${exact},${misplaced}`;
}

const alphabets = {
  numeric: '0123456789',
  alphabetic: 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz',
  alphanumeric: '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz',
};
// Average probes measured with the earlier uniform-scan count phase over exactly this seeded set.
const before = {
  numeric: [13.17, 17.93, 22.80],
  alphabetic: [43.70, 55.00, 63.10],
  alphanumeric: [54.93, 64.70, 70.57],
};

test('group testing solves random Mastermind passwords with fewer probes on average', async () => {
  const cases = [
    [4, 'numeric'], [6, 'numeric'], [8, 'numeric'],
    [4, 'alphabetic'], [6, 'alphabetic'], [8, 'alphabetic'],
    [4, 'alphanumeric'], [6, 'alphanumeric'], [8, 'alphanumeric'],
  ];
  let seed = 123456789;
  const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  let total = 0, count = 0, beforeTotal = 0;
  for (const [length, format] of cases) {
    const alphabet = alphabets[format], index = cases.filter(([len, fmt]) => fmt === format).findIndex(([len]) => len === length);
    let caseTotal = 0;
    for (let n = 0; n < 30; n++) {
      let password = '';
      for (let i = 0; i < length; i++) password += alphabet[Math.floor(random() * alphabet.length)];
      const guesses = [], logs = [];
      const authenticate = async guess => {
        guesses.push(guess);
        if (guess === password) return {success: true, code: 200};
        logs.unshift({code: 401, passwordAttempted: guess, data: gameFeedback(guess, password)});
        return {success: false, code: 401};
      };
      const readLogs = async () => ({success: true, logs: [...logs]});
      const state = {};
      let result;
      for (let turn = 0; turn < 12; turn++) {
        result = await solveMastermindPassword({modelId: 'DeepGreen', passwordLength: length, passwordFormat: format},
          authenticate, readLogs, state);
        if (result.success) break;
      }
      assert.equal(result.success, true, `${format}/${length} failed for ${password}: ${JSON.stringify(result)}`);
      assert.equal(result.password, password);
      assert.equal(new Set(guesses).size, guesses.length, 'guesses must not repeat');
      caseTotal += guesses.length;
    }
    const average = caseTotal / 30;
    total += caseTotal; count += 30; beforeTotal += before[format][index] * 30;
    if (format !== 'numeric') assert.ok(average < before[format][index] - 10,
      `${format}/${length} average ${average.toFixed(2)} not clearly below ${before[format][index]}`);
  }
  const average = total / count, beforeAverage = beforeTotal / count;
  assert.ok(average < beforeAverage - 10,
    `overall average ${average.toFixed(2)} must improve on ${beforeAverage.toFixed(2)}`);
});

test('distinct passwords with no duplicates need no uniform multiplicity probes', async () => {
  const password = 'aB3z', guesses = [], logs = [];
  const authenticate = async guess => {
    guesses.push(guess);
    if (guess === password) return {success: true, code: 200};
    logs.unshift({code: 401, passwordAttempted: guess, data: gameFeedback(guess, password)});
    return {success: false, code: 401};
  };
  const result = await solveMastermindPassword({modelId: 'DeepGreen', passwordLength: password.length, passwordFormat: 'alphanumeric'},
    authenticate, async () => ({success: true, logs: [...logs]}), {});
  assert.equal(result.password, password);
  assert.ok(!guesses.some(guess => guess.length === password.length && [...guess].every(char => char === guess[0])),
    'uniform probes are reserved for symbols whose multiplicity can exceed one');
});

test('old count-phase checkpoints migrate and finish solving', async () => {
  const password = '8894', guesses = [], logs = [];
  const details = {modelId: 'DeepGreen', passwordLength: password.length, passwordFormat: 'numeric'};
  const authenticate = async guess => {
    guesses.push(guess);
    if (guess === password) return {success: true, code: 200};
    logs.unshift({code: 401, passwordAttempted: guess, data: gameFeedback(guess, password)});
    return {success: false, code: 401};
  };
  const legacy = {
    signature: JSON.stringify(['DeepGreen', undefined, undefined, password.length, 'numeric', undefined]),
    phase: 'counts', counts: {'0': 0, '1': 0, '2': 0, '3': 0, '4': 1}, charIndex: 5,
    known: Array(password.length).fill(null), groups: [],
  };
  const result = await solveMastermindPassword(details, authenticate, async () => ({success: true, logs: [...logs]}), legacy);
  assert.equal(result.success, true);
  assert.equal(result.password, password);
});
