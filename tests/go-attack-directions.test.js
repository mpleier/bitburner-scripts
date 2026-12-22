import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {analyzeGoBoard, goMoveOutcome, shuffleGoMoves} from '../go-policy.js';

const source = readFileSync(new URL('../go.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const grab = name => {
  const start = source.indexOf(`    function ${name}(`), end = source.indexOf('\n    }', start);
  assert.ok(start > 0 && end > start, name);
  return source.slice(start, end + 6);
};
const names = ['getAggroAttack', 'getDefAttack', 'getChainAttack', 'getChainValue', 'getSurroundLibs', 'getSurroundLibSpread', 'getSurroundEnemiesFull',
  'getEyeValue', 'getFreeSpace', 'getHeatMap', 'createsLib', 'getAllValidMoves'];
/** The attack helpers live inside go.js main(), so run them against a supplied board. */
const load = new Function('board', 'validMove', 'validLibMoves', 'contested', 'shuffleGoMoves', 'goMoveOutcome',
  `let turn = 5, currentValidMovesTurn = -1, currentValidMoves, currentValidContestedMoves, goOptions = {}, boardAnalysis = null, moveOutcomes = new Map();
  ${names.map(grab).join('\n')}
  return {getAggroAttack, getDefAttack, getSurroundEnemiesFull};`);
const at = (board, only) => {
  const n = board.length, a = analyzeGoBoard(board);
  const libs = board.map((row, x) => [...row].map((_, y) => a.at[x * n + y] < 0 ? -1 : a.groups[a.at[x * n + y]].liberties.size));
  const contested = board.map(row => row.replace(/\./g, '?').replace(/[XO]/g, '.'));
  const valid = board.map((row, x) => [...row].map((_, y) => !!only && only[0] === x && only[1] === y));
  return load(board, valid, libs, contested, shuffleGoMoves, goMoveOutcome);
};
const place = stones => Array.from({length: 7}, (_, x) => Array.from({length: 7}, (_, y) => stones[x + ',' + y] || '.').join(''));
const sides = [[-1, 0], [1, 0], [0, -1], [0, 1]];

test('an enemy is attacked from every side, within the liberty limit', () => {
  for (const [dx, dy] of sides) {
    const board = place({[`${3 + dx},${3 + dy}`]: 'O'}); // four liberties
    for (const attack of ['getAggroAttack', 'getDefAttack']) {
      assert.deepEqual(at(board, [3, 3])[attack](4, 7, 3, 1, 0).coords, [3, 3], `${attack} enemy at ${dx},${dy}`);
      assert.equal(at(board, [3, 3])[attack](1, 3, 3, 1, 0).coords, undefined, `${attack} respects the maximum at ${dx},${dy}`);
    }
  }
});

test('a diagonal enemy chain counts the same on every diagonal', () => {
  const values = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([dx, dy]) =>
    at(place({[`${3 + dx},${3 + dy}`]: 'O', [`${3 + 2 * dx},${3 + dy}`]: 'O'})).getSurroundEnemiesFull(3, 3));
  assert.ok(values[0] > 0);
  assert.deepEqual(values, values.map(() => values[0]));
});
