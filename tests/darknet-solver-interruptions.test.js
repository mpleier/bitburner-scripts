import test from 'node:test';
import assert from 'node:assert/strict';
import {solveFeedbackPassword, passwordLengthMatches} from '../darknet-solvers.js';
import {createAttemptBudget} from '../darknet-throughput-policy.js';

/** Mirrors darknet-node.js: 16 guesses per turn, batches of 8 that are refused without spare threads,
 *  cut short when the budget runs out, and guesses of the wrong length never reach the server. */
async function crack(details, respond, {threads, turns = 200}) {
  const state = {}, logs = [];
  let last;
  for (let turn = 1; turn <= turns; turn++) {
    const take = createAttemptBudget(16, 15000);
    const send = guess => {
      const answer = respond(guess);
      if (answer === true) return {success: true, code: 200};
      logs.unshift(JSON.stringify({code: 401, passwordAttempted: guess, data: answer}));
      logs.length = Math.min(logs.length, 200);
      return {success: false, code: 401};
    };
    const one = async guess => !passwordLengthMatches(details, guess) ? {success: false, code: 401} : !take() ? {success: false, code: 408} : send(guess);
    const many = async guesses => {
      const batch = guesses.slice(0, 8).filter(guess => passwordLengthMatches(details, guess));
      if (!threads || batch.length < 2) return null;
      const sent = batch.filter(() => take());
      if (!sent.length) return null;
      for (const guess of sent) if (send(guess).success) return {success: true, password: guess};
      return {success: false, code: 401};
    };
    last = await solveFeedbackPassword({...details, probeBudget: 8}, one, async () => ({success: true, logs: [...logs]}), state, null, null, many);
    if (last.success) return last.password;
  }
  return 'unsolved: ' + last.reason;
}

const details = (modelId, password, difficulty, data = '') => ({modelId, passwordLength: password.length, passwordFormat: 'numeric', data, difficulty});

for (const threads of [true, false]) {
  const how = threads ? 'batched' : 'when every batch is refused';
  test('divisibility passwords are factored ' + how, async () => {
    // 574 has fewer digits than the largest primes; 242587494 and 138740875064 need every queued prime.
    for (const [password, difficulty] of [['1', 6], ['56', 6], ['574', 6], ['2522', 10], ['242587494', 15], ['138740875064', 22], ['19881', 10]])
      assert.equal(await crack(details('Factori-Os', password, difficulty), guess => guess === password || String(Number(password) % Number(guess) === 0), {threads}), password);
  });

  test('the hill peak is found ' + how, async () => {
    // Side hills as in the game: three widths apart, 2600 lower per step, ignored within 3% of the peak.
    for (const password of ['7', '42', '982', '750', '31380', '36450', '91557', '10000', '99999']) {
      const peak = Number(password), width = 10 ** Math.max(password.length - 2, 0) + 1;
      const hill = (x, at, height) => height * Math.exp(-((x - at) ** 2) / width ** 2);
      const respond = guess => {
        const x = Number(guess);
        if (guess === password) return true;
        if (Math.abs((x - peak) / peak) < 0.03) return String(hill(x, peak, 10000));
        return String([-1, 0, 1, 2, 3].reduce((sum, i) => sum + hill(x, peak + i * width * 3, 10000 - Math.abs(i) * 2600), 0));
      };
      assert.equal(await crack(details('KingOfTheHill', password, 20), respond, {threads}), password);
    }
  });
}

test('a Roman range wider than the password length is still searched', async () => {
  for (const [password, range] of [['0', 'nulla,CIII'], ['63', 'XLI,CCI'], ['971', 'nulla,MLXXXVII'], ['100', 'LX,CC'], ['99', 'LX,CC']])
    assert.equal(await crack(details('BellaCuore', password, 10, range), guess => guess === password || (Number(guess) > Number(password) ? 'ALTUS NIMIS' : 'PARUM BREVIS'), {threads: true, turns: 30}), password);
});
