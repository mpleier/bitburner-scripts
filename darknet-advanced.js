// Additional solvers for the game's password puzzles. All work is bounded per pass.
import {feedbackTurnBudget} from './darknet-feedback.js';
import {observeLabyrinth,nextLabyrinthMove,labyrinthMoveOptions} from './darknet-labyrinth-policy.js';
const factorPrimes = [2,3,5,7,11,13,17,19,23,29,31,37,41,43,47,53,59,61,67,71,73,79,83,89,97,
  1069,1409,1471,1567,1597,1601,1697,1747,1801,1889,1979,1999,2063,2207,2371,2503,2539,2693,2741,
  2753,2801,2819,2837,2909,2939,3169,3389,3571,3761,3881,4217,4289,4547,4729,4789,4877,4943,4951,
  4957,5393,5417,5419,5441,5519,5527,5647,5779,5881,6007,6089,6133,6389,6451,6469,6547,6661,6719,
  6841,7103,7549,7559,7573,7691,7753,7867,8053,8081,8221,8329,8599,8677,8761,8839,8963,9103,9199,
  9343,9467,9551,9601,9739,9749,9859];

export function packetCandidates(text, length, hostname = '') {
  const candidates = new Set();
  if (hostname) {
    const marker = hostname + ':', start = text.indexOf(marker);
    if (start >= 0) candidates.add(text.slice(start + marker.length, start + marker.length + length));
  }
  for (const match of text.matchAll(/Logging in with passcode:\s*(\S+)\s+\.\.\./g)) candidates.add(match[1]);
  for (let index = 0; index + length <= text.length; index++) {
    const word = text.slice(index, index + length);
    if (/^[a-z0-9]+$/i.test(word)) candidates.add(word);
  }
  return [...candidates].filter(word => word.length === length);
}

const factorLargePrimeLimit = details => {
  const difficulty = Number(details?.difficulty);
  if (!Number.isFinite(difficulty)) return Infinity;
  return difficulty > 24 ? 2 : difficulty > 12 ? 1 : 0;
};
const factorLargeCount = entries => entries.reduce((count, entry) => count + (Number(entry.prime) > 97 ? 1 : 0), 0);

export async function solveAdvancedPassword(details, probe, readLogs, state, readLabReport,readLabRadar, probeMany = null) {
  const length = details.passwordLength;
  // A batch can be refused (no spare threads, turn budget spent) or cut short. Report only what was
  // really answered, and fall back to one direct probe so a refused batch still makes progress.
  const askMany = async guesses => {
    const results = probeMany ? await probeMany(guesses) : null;
    if (results?.some(result => result?.success || result?.feedback)) return results;
    return [await probe(guesses[0])];
  };
  if (details.modelId === '(The Labyrinth)') return solveLabyrinth(probe, state, readLabReport,readLabRadar,feedbackTurnBudget(details),labyrinthMoveOptions(details.hostname));
  for (let tries = 0; tries < feedbackTurnBudget(details); tries++) {
    if (details.modelId === 'PHP 5.4') {
      if (length < 5 || length > 32) return { success: false, reason: 'unsupported RMS length' };
      const index = state.rmsDigits?.length || 0;
      // Every position probe is independent once the baseline is known, so one batch covers them.
      if (state.rmsBaseline !== undefined && index === 0 && length > 1) {
        const positions = Array.from({ length }, (_, i) => '0'.repeat(i) + '9' + '0'.repeat(length - i - 1));
        const results = probeMany ? await probeMany(positions) : null;
        if (results && results.length === length) {
          const squared = results.map(result => Number(String(result?.feedback?.data ?? '').match(/RMS Deviation:\s*([\d.]+)$/)?.[1]) ** 2 * length);
          if (squared.every(Number.isFinite)) {
            const digits = squared.map(value => (state.rmsBaseline + 81 - Math.round(value)) / 18);
            if (digits.every(digit => Number.isInteger(digit) && digit >= 0 && digit <= 9)) {
              state.rmsDigits = digits.map(String);
              continue;
            }
          }
        }
      }
      const guess = state.rmsBaseline === undefined ? '0'.repeat(length) :
        index < length ? '0'.repeat(index) + '9' + '0'.repeat(length - index - 1) : state.rmsDigits.join('');
      const result = await probe(guess);
      if (!result.feedback) return result;
      const rms = Number(String(result.feedback.data).match(/RMS Deviation:\s*([\d.]+)$/)?.[1]);
      if (!Number.isFinite(rms)) return { success: false, reason: 'invalid RMS feedback' };
      const squared = Math.round(rms * rms * length);
      if (state.rmsBaseline === undefined) { state.rmsBaseline = squared; state.rmsDigits = []; }
      else if (index < length) {
        const digit = (state.rmsBaseline + 81 - squared) / 18;
        if (!Number.isInteger(digit) || digit < 0 || digit > 9) return { success: false, reason: 'inconsistent RMS feedback' };
        state.rmsDigits.push(String(digit));
      } else { state.signature = null; return { success: false, reason: 'RMS confirmation failed; resetting progress' }; }
    } else if (details.modelId === 'Factori-Os') {
      state.factorIndex ??= 0; state.factorPower ??= 1n; state.factorProduct ??= 1n;
      const product = String(state.factorProduct);
      // Divisibility by each prime is independent, so a batch settles eight primes per round
      // instead of one. Power discovery stays sequential: it depends on the previous answer.
      if (probeMany) {
        state.factorPhase ??= 'bulk'; state.factorQueue ??= [...factorPrimes]; state.factorDivisors ??= [];
        if (state.factorPhase === 'bulk') {
          const largeLimit = factorLargePrimeLimit(details);
          const largeFound = factorLargeCount(state.factorDivisors);
          state.factorQueue = state.factorQueue.filter(prime => String(prime).length <= length && (prime < 100 || largeFound < largeLimit));
          if (!state.factorQueue.length) { state.factorPhase = 'powers'; continue; }
          const batch = state.factorQueue.slice(0, 8);
          const results = await askMany(batch.map(String));
          const solved = results.find(result => result?.success);
          if (solved) return solved;
          const settled = new Set();
          for (let index = 0; index < batch.length; index++) {
            const answer = results[index]?.feedback?.data;
            if (answer !== 'true' && answer !== 'false') continue;
            settled.add(batch[index]);
            if (answer === 'false') continue;
            state.factorProduct *= BigInt(batch[index]);
            state.factorDivisors.push({ prime: batch[index], power: BigInt(batch[index]) });
          }
          if (!settled.size) return results[0]?.feedback ? { success: false, reason: 'invalid divisibility feedback' } : results[0];
          // Unanswered primes stay queued: skipping one would lose a factor.
          state.factorQueue = state.factorQueue.filter(prime => !settled.has(prime));
          continue;
        }
        if (state.factorPhase === 'powers') {
          const entry = state.factorDivisors[0];
          if (!entry) { state.factorPhase = 'confirm'; continue; }
          const divisor = entry.power * BigInt(entry.prime);
          // A longer number cannot divide the password, and the game never answers a wrong-length guess.
          if (String(divisor).length > length) { state.factorDivisors.shift(); continue; }
          const result = await probe(String(divisor));
          if (!result.feedback) return result;
          if (result.feedback.data === 'true') { entry.power = divisor; state.factorProduct *= BigInt(entry.prime); }
          else if (result.feedback.data === 'false') state.factorDivisors.shift();
          else return { success: false, reason: 'invalid divisibility feedback' };
          continue;
        }
        const result = await probe(product);
        if (result.feedback) { state.signature = null; return { success: false, reason: 'factor confirmation failed; resetting progress' }; }
        return result;
      }
      if (product.length === length && state.factorConfirmed !== product) {
        const result = await probe(product);
        if (!result.feedback) return result;
        if (result.feedback.data !== 'true') { state.signature = null; return { success: false, reason: 'inconsistent factor feedback; resetting progress' }; }
        state.factorConfirmed = product;
        continue;
      }
      const largeLimit = factorLargePrimeLimit(details);
      state.factorLargeCount ??= 0;
      const allowedPrimes = state.factorPower === 1n && state.factorLargeCount >= largeLimit
        ? factorPrimes.filter(prime => prime < 100) : factorPrimes;
      const prime = allowedPrimes[state.factorIndex];
      if (!prime) {
        const result = await probe(String(state.factorProduct));
        if (result.feedback) { state.signature = null; return { success: false, reason: 'factor confirmation failed; resetting progress' }; }
        return result;
      }
      const divisor = state.factorPower * BigInt(prime);
      if (String(divisor).length > length) { state.factorIndex++; state.factorPower = 1n; continue; }
      const result = await probe(String(divisor));
      if (!result.feedback) return result;
      if (result.feedback.data === 'true') {
        if (prime > 97 && state.factorPower === 1n) state.factorLargeCount++;
        state.factorPower = divisor; state.factorProduct *= BigInt(prime);
      }
      else if (result.feedback.data === 'false') { state.factorIndex++; state.factorPower = 1n; }
      else return { success: false, reason: 'invalid divisibility feedback' };
    } else if (details.modelId === 'OpenWebAccessPoint') {
      state.packetGuesses ??= [];
      const guess = state.packetGuesses[0] || '■'.repeat(length);
      const result = await probe(guess);
      if (!result.feedback) return result;
      if (state.packetGuesses.length) state.packetGuesses.shift();
      const capture = String(result.feedback.data || '');
      const windows = packetCandidates(capture, length, details.hostname);
      const direct = [];
      const marker = details.hostname ? capture.indexOf(details.hostname + ':') : -1;
      if (marker >= 0) direct.push(capture.slice(marker + details.hostname.length + 1, marker + details.hostname.length + 1 + length));
      if (windows.length) {
        const filtered = state.packetWindows ? state.packetWindows.filter(word => windows.includes(word)) : windows;
        state.packetWindows = filtered.length ? filtered : windows;
      } else if (!state.packetWindows) state.packetWindows = [];
      state.packetCaptures = (state.packetCaptures || 0) + 1;
      state.packetTried ??= new Set(); state.packetTried.add(guess);
      state.packetGuesses = [...new Set([...direct, ...state.packetGuesses,
        ...(state.packetWindows.length > 0 && state.packetWindows.length <= 20 ? state.packetWindows : [])])]
        .filter(word => !state.packetTried.has(word));
    } else if (details.modelId === 'KingOfTheHill') {
      if (length > 12) return { success: false, reason: 'unsupported hill range' };
      const width = 10 ** Math.max(length - 2, 0) + 1;
      const min = length === 1 ? 0 : 10 ** (length - 1), max = 10 ** length - 1;
      state.hill ??= { cursor: min, bestX: min, bestY: -Infinity, phase: 'scan' };
      const hill = state.hill; hill.tried ??= new Set();
      const considerHillSample = (x, altitude) => {
        if (!Number.isFinite(altitude)) return;
        if (altitude > hill.bestY) { hill.bestY = altitude; hill.bestX = x; }
        if (!(altitude > 8000) || altitude > 10000) return;
        const offset = width * Math.sqrt(Math.log(10000 / altitude));
        if (!Number.isFinite(offset)) return;
        const bases = [Math.round(x - offset), Math.round(x + offset)];
        const candidates = [];
        const valid = candidate => candidate >= min && candidate <= max && candidate !== x && !hill.tried.has(candidate) &&
          (candidate === 0 ? x === 0 : Math.abs(x - candidate) / candidate < 0.03);
        for (const base of bases) if (valid(base) && !candidates.includes(base)) candidates.push(base);
        for (const base of bases) for (const delta of [-1, 1]) {
          const candidate = base + delta;
          if (valid(candidate) && !candidates.includes(candidate)) candidates.push(candidate);
        }
        if (candidates.length) hill.invert = [...candidates, ...(hill.invert || [])];
      };
      if (hill.invert?.length) {
        const guess = String(hill.invert[0]);
        const result = await probe(guess);
        // An interrupted probe was never answered: keep the candidate for the next turn.
        if (!result.feedback) return result;
        hill.invert.shift(); hill.tried.add(Number(guess));
        const altitude = Number(result.feedback.data), x = Number(guess);
        if (!Number.isFinite(altitude)) return { success: false, reason: 'invalid altitude feedback' };
        considerHillSample(x, altitude);
        continue;
      }
      // The opening sweep only records the highest sample, so its positions are independent and can
      // be probed in batches. Refinement depends on each answer and stays sequential.
      if (hill.phase === 'scan') {
        const step = Math.max(1, width / 2);
        hill.queue ??= [];
        while (hill.queue.length < 8 && hill.cursor <= max) {
          const x = Math.round(hill.cursor);
          hill.queue.push(x);
          hill.cursor = x === max ? max + 1 : Math.min(max, hill.cursor + step);
        }
        if (!hill.queue.length) {
          hill.phase = 'refine'; hill.left = Math.max(min, hill.bestX - width); hill.right = Math.min(max, hill.bestX + width); hill.sample = 0;
          continue;
        }
        const batch = hill.queue.slice(0, 8), results = await askMany(batch.map(String));
        const solved = results.find(result => result?.success);
        if (solved) return solved;
        const settled = new Set();
        for (let index = 0; index < batch.length; index++) {
          const data = results[index]?.feedback?.data, altitude = data === undefined || data === '' ? NaN : Number(data);
          if (!Number.isFinite(altitude)) continue;
          settled.add(batch[index]); hill.tried.add(batch[index]);
          considerHillSample(batch[index], altitude);
        }
        if (!settled.size) return results[0]?.feedback ? { success: false, reason: 'invalid altitude feedback' } : results[0];
        // Unanswered positions stay queued: skipping one can miss the peak.
        hill.queue = hill.queue.filter(x => !settled.has(x));
        continue;
      }
      let guess;
      if (hill.phase === 'refine') guess = String(Math.round(hill.left + (hill.right - hill.left) * (hill.sample === 0 ? 0.382 : 0.618)));
      else guess = String(Math.round(hill.bestX));
      const result = await probe(guess);
      if (!result.feedback) return result;
      hill.tried.add(Number(guess));
      const altitude = Number(result.feedback.data), x = Number(guess);
      if (!Number.isFinite(altitude)) return { success: false, reason: 'invalid altitude feedback' };
      considerHillSample(x, altitude);
      if (hill.phase === 'refine') {
        if (hill.sample === 0) { hill.first = { x, altitude }; hill.sample = 1; }
        else {
          if (hill.first.altitude < altitude) hill.left = hill.first.x;
          else hill.right = x;
          hill.sample = 0;
          if (hill.right - hill.left <= 3) { hill.phase = 'confirm'; hill.confirm = Math.floor(hill.left); }
        }
      } else {
        // Verify each integer in the final bracket; authentication requires an exact match.
        if (hill.confirm > Math.ceil(hill.right)) { state.signature = null; return { success: false, reason: 'hill confirmation failed; resetting progress' }; }
        hill.bestX = hill.confirm++;
      }
    } else return { success: false, reason: 'unsupported advanced model' };
  }
  return { success: false, reason: 'probe budget reached; progress retained' };
}

const directions = [{ name: 'north', dx: 0, dy: -2 }, { name: 'east', dx: 2, dy: 0 },
  { name: 'south', dx: 0, dy: 2 }, { name: 'west', dx: -2, dy: 0 }];
export async function solveLabyrinth(probe, state, readReport,readRadar=null, turnBudget=64, moveOptions={}) {
  if (!readReport) return { success: false, reason: 'waiting for an adjacent Dark Net scout' };
  state.labVisited ??= new Set(); state.labPath ??= [];
  for (let moves = 0; moves < feedbackTurnBudget({probeBudget:turnBudget}); moves++) {
    const report = await readReport();
    if (!report?.success || !Array.isArray(report.coords) || report.coords.length !== 2 || !report.coords.every(Number.isInteger))
      return { success: false, reason: 'labyrinth location unavailable' };
    const [x, y] = report.coords, key = `${x},${y}`;
    if (state.labPath.at(-1) !== key) {
      const previous = state.labPath.indexOf(key);
      if (previous >= 0) state.labPath.length = previous + 1;
      else state.labPath.push(key);
    }
    let radar=null;
    if(readRadar&&(state.labReports||0)%8===0)try{radar=await readRadar();}catch{/* Radar is optional. */}
    state.labReports=(state.labReports||0)+1;
    observeLabyrinth(state,report,radar);
    let next = directions.find(direction=>direction.name===nextLabyrinthMove(state,[x,y],moveOptions));
    if (!next && state.labPath.length > 1) {
      const [px, py] = state.labPath[state.labPath.length - 2].split(',').map(Number);
      next = directions.find(direction => x + direction.dx === px && y + direction.dy === py && report[direction.name] === true);
    }
    if (!next) { state.signature = null; return { success: false, reason: 'labyrinth exhausted; resetting progress' }; }
    const result = await probe(next.name);
    if (result?.success) return result;
    if (!result.feedback) return result;
  }
  return { success: false, reason: 'maze move budget reached; progress retained' };
}
