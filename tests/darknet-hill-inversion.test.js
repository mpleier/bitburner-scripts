import test from 'node:test';
import assert from 'node:assert/strict';
import {solveAdvancedPassword} from '../darknet-advanced.js';

// Ported from bitburner-src/src/Casino/RNG.ts (WHRNG) and src/DarkNet/effects/authentication.ts.
class WHRNG {
  constructor(seed) {
    const v = (seed / 1000) % 30000;
    this.s1 = v; this.s2 = v; this.s3 = v;
  }
  step() {
    this.s1 = (171 * this.s1) % 30269;
    this.s2 = (172 * this.s2) % 30307;
    this.s3 = (170 * this.s3) % 30323;
  }
  random() {
    this.step();
    return (this.s1 / 30269.0 + this.s2 / 30307.0 + this.s3 / 30323.0) % 1.0;
  }
}

const getAltitudeGivenHillSpecs = (x, location, height, width) =>
  height * Math.exp(((x - location) ** 2 / width ** 2) * -1);

// Ported exactly from getKingOfTheHillAltitude.
const getKingOfTheHillAltitude = (password, difficulty, attemptedPassword) => {
  const centre = Number(password);
  const x = Number(attemptedPassword);
  const rng = new WHRNG(centre);
  const hillCount = Math.min(Math.floor(difficulty / 8), 4) * 2 + 1;
  const passwordHillIndex = Math.floor(rng.random() * (hillCount - 2)) + 1;
  const width = 10 ** Math.max(String(password).length - 2, 0) + 1;
  if (Math.abs((x - centre) / centre) < 0.03) {
    return getAltitudeGivenHillSpecs(x, centre, 10000, width);
  }
  let altitude = 0;
  for (let i = 0; i < hillCount; i++) {
    const locationOffset = (i - passwordHillIndex) * width * 3 * (rng.random() * 0.2 + 0.9);
    const heightOffset = Math.abs((i - passwordHillIndex) * 2600) * (rng.random() * 0.1 + 0.95);
    altitude += getAltitudeGivenHillSpecs(x, centre + locationOffset, 10000 - heightOffset, width);
  }
  return altitude;
};

const formatDetails = password => ({
  modelId: 'KingOfTheHill', passwordLength: String(password).length, passwordFormat: 'numeric',
  passwordHint: 'Ascend the highest mountain!', data: '', difficulty: 24,
});

async function solveGameHill(password, difficulty = 24, batched = false) {
  const details = {...formatDetails(password), difficulty};
  const calls = [];
  const outcome = raw => {
    const guess = String(Math.round(Number(raw)));
    calls.push(guess);
    if (guess === String(Number(password))) return {success: true, password: guess};
    return {feedback: {data: String(getKingOfTheHillAltitude(password, difficulty, guess))}};
  };
  const probe = async raw => outcome(raw);
  const probeMany = batched ? async list => {
    if (list.some(raw => String(Math.round(Number(raw))) === String(Number(password)))) {
      return [{success: true, password: String(Number(password))}];
    }
    return list.map(outcome);
  } : null;
  const state = {};
  let result = null;
  for (let turn = 0; turn < 80 && !result?.success; turn++) {
    result = await solveAdvancedPassword(details, probe, async () => ({success: true, logs: []}), state, null, null, probeMany);
  }
  return {result, calls, state};
}

test('inverting the clean game hill solves near peaks in a handful of probes', async () => {
  for (const password of ['10200', '10500', '11000']) {
    const {result, calls} = await solveGameHill(password);
    assert.equal(result?.success, true, `${password}: ${JSON.stringify(result)}`);
    assert.equal(result.password, password);
    assert.ok(calls.length <= 4, `${password}: ${calls.length} probes ${calls.join(',')}`);
  }
});

test('generated multi-hill game altitudes invert instead of golden-section refinement', async () => {
  const {result, calls} = await solveGameHill('50000');
  assert.equal(result?.success, true, JSON.stringify(result));
  assert.equal(result.password, '50000');
  assert.ok(calls.length < 100, `${calls.length} probes`);
});

test('batched game hill scan returns the game batch success shape', async () => {
  const {result, calls} = await solveGameHill('50000', 24, true);
  assert.equal(result?.success, true, JSON.stringify(result));
  assert.equal(result.password, '50000');
  assert.ok(calls.length < 100, `${calls.length} probes`);
});
