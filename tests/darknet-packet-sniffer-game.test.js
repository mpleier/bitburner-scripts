import test from 'node:test';
import assert from 'node:assert/strict';
import {solveFeedbackPassword} from '../darknet-solvers.js';

// Ported from bitburner-src/src/DarkNet/controllers/ServerGenerator.ts getPassword and
// src/DarkNet/models/packetSniffing.ts capturePackets (difficulty > 16 unlabelled payload).
const numbers = '0123456789';
const letters = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';

const getPassword = (length, allowLetters, random) => {
  const characters = numbers + (allowLetters ? letters : '');
  let password = '';
  const cappedLength = Math.max(1, Math.min(64, length));
  for (let i = 0; i < cappedLength; i++) {
    password += characters[Math.floor(random() * characters.length)];
  }
  return password;
};

const capturePackets = (password, hostname, difficulty, random) => {
  const passwordData = difficulty > 16 ? password : ` ${hostname}:${password} `;
  const randomData = getPassword(124 + random() * 20, difficulty > 16, random);
  const insertIndex = Math.floor(random() * (randomData.length - passwordData.length));
  return randomData.slice(0, insertIndex) + passwordData + randomData.slice(insertIndex);
};

const seededRandom = seed => {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 4294967296;
  };
};

const runSniffer = async (password, difficulty, seed) => {
  const random = seededRandom(seed);
  const logs = [];
  let attempts = 0, reads = 0;
  const server = {
    details: {hostname: 'dark:test', modelId: 'OpenWebAccessPoint', passwordLength: password.length,
      passwordFormat: 'alphanumeric', passwordHint: '', data: '', difficulty},
    attempts: () => attempts, reads: () => reads,
    authenticate: async guess => {
      attempts++;
      if (guess === password) return {success: true, code: 200};
      const capture = capturePackets(password, 'dark:test', difficulty, random);
      logs.unshift(JSON.stringify({code: 401, passwordAttempted: guess, data: capture}));
      return {success: false, code: 401};
    },
    readLogs: async () => {
      reads++;
      return {success: true, logs: [...logs]};
    },
  };
  const state = {};
  let result = null;
  for (let turn = 0; turn < 16 && !result?.success; turn++) {
    result = await solveFeedbackPassword(server.details, server.authenticate, server.readLogs, state);
  }
  return {result, attempts: server.attempts(), reads: server.reads(), state};
};

test('unlabelled game packet captures intersect after two captures without a redundant read', async () => {
  const password = 'aB7z';
  const {result, attempts, reads} = await runSniffer(password, 20, 12345);
  assert.equal(result?.success, true, JSON.stringify(result));
  assert.equal(result.password, password);
  assert.ok(attempts <= 3, `${attempts} attempts`);
  assert.ok(reads <= 2, `${reads} heartbleed reads`);
});
