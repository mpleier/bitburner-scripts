import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {goRescueCheat,analyzeGoBoard,goMoveOutcomes} from '../go-policy.js';

const play = board => { const a = analyzeGoBoard(board); const valid = board.map(r => [...r].map(c => c === '.')); return [a, goMoveOutcomes(board, valid, a)]; };

test('a 4-stone group in atari with no saving move is rescued by repairing an adjacent offline node', () => {
 // Group X at (1,0)-(1,3); its last liberty (1,4) is surrounded by enemy routers that have other liberties.
 const board = ['OOOOO..', 'XXXX.O.', 'O#OOOO.', '.......', '.......', '.......', '.......'];
 const [a, outcomes] = play(board);
 const r = goRescueCheat(board, a, outcomes);
 assert.equal(r?.type, 'repairOfflineNode'); assert.deepEqual(r.coords, [2, 1]); assert.equal(r.value, 4);
});

test('without an offline node it removes an adjacent enemy router; small or savable groups are left alone', () => {
 const board = ['OOOOO..', 'XXXX.O.', 'OOOOOO.', '.......', '.......', '.......', '.......'];
 const [a, outcomes] = play(board);
 assert.equal(goRescueCheat(board, a, outcomes)?.type, 'removeRouter');
 assert.equal(goRescueCheat(board, a, outcomes, {minStones: 5}), null);
 const savable = ['.....', 'XXXX.', 'OOOO.', '.....', '.....'];
 const [b, out2] = play(savable);
 assert.equal(goRescueCheat(savable, b, out2), null, 'two liberties: not in atari');
});

test('go.js calls the rescue cheat behind the cheat-chance gate', () => {
 const src = readFileSync(new URL('../go.js', import.meta.url), 'utf8');
 assert.match(src, /results=await moveCheatRescue\(ns,goRescueCheat\(board,boardAnalysis,moveOutcomes\)\)/);
 // Static calls: a computed ns.go.cheat[method] escapes the game's RAM analysis and the worker is killed.
 assert.match(src, /method==="removeRouter"\?ns\.go\.cheat\.removeRouter\(x,y\):method==="repairOfflineNode"\?ns\.go\.cheat\.repairOfflineNode\(x,y\):null/);
 assert.doesNotMatch(src, /ns\.go\.cheat\[/);
});
