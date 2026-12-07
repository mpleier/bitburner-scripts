import test from 'node:test';
import assert from 'node:assert/strict';
import {observeLabyrinth,nextLabyrinthMove} from '../darknet-labyrinth-policy.js';

// Mazes built as src/DarkNet/effects/labyrinth.ts builds them: four depth-first sub-mazes stitched with one doorway per
// stitched wall half, exit at (width-2, height-2).
function rng(seed){return ()=>{seed=(seed*1103515245+12345)%2147483648;return seed/2147483648;};}
function subMaze(w,h,r){w=w%2?w:w+1;h=h%2?h:h+1;const m=Array.from({length:h},()=>Array(w).fill('#'));const st=[[1,1]];m[1][1]=' ';
 while(st.length){const [x,y]=st.pop();const nb=[[0,-1],[1,0],[0,1],[-1,0]].map(([dx,dy])=>[x+dx*2,y+dy*2]).filter(([a,b])=>a>0&&a<w&&b>0&&b<h&&m[b][a]==='#');
  if(nb.length){st.push([x,y]);const [a,b]=nb[Math.floor(r()*nb.length)];m[(y+b)/2][(x+a)/2]=' ';m[b][a]=' ';st.push([a,b]);}}return m;}
function maze(W,H,r){const hw=Math.ceil(W/2),hh=Math.ceil(H/2),[a,b,c,d]=[0,1,2,3].map(()=>subMaze(hw,hh,r));
 const m=a.map((row,y)=>row.slice(0,-1).concat(b[y])).slice(0,-1).concat(c.map((row,y)=>row.slice(0,-1).concat(d[y])));
 const sw=a[0].length-1,sh=a.length-1,odd=n=>Math.floor(r()*Math.floor(n/2))*2+1;
 m[odd(sh)][sw]=' ';m[sh+odd(m.length-sh-1)][sw]=' ';m[sh][odd(sw)]=' ';m[sh][sw+odd(m[0].length-sw-1)]=' ';return m;}
function solve(m,goalWeight){
 const end=[m[0].length-2,m.length-2],D={north:[0,-1],east:[1,0],south:[0,1],west:[-1,0]},state={};let pos=[1,1],moves=0;
 while(moves<5000){
  observeLabyrinth(state,{coords:[...pos],north:m[pos[1]-1][pos[0]]===' ',east:m[pos[1]][pos[0]+1]===' ',south:m[pos[1]+1][pos[0]]===' ',west:m[pos[1]][pos[0]-1]===' '});
  if(pos[0]===end[0]&&pos[1]===end[1])return moves;
  const dir=nextLabyrinthMove(state,pos,{goalWeight});assert.ok(dir,'navigator gave up');
  const [dx,dy]=D[dir];assert.equal(m[pos[1]+dy][pos[0]+dx],' ','moved into a wall');pos=[pos[0]+dx*2,pos[1]+dy*2];moves++;
 }
 assert.fail('no exit within 5000 moves');
}

test('goal-directed exploration reaches the exit in far fewer moves than nearest-frontier exploration', () => {
 for(const [W,H] of [[20,14],[40,26],[60,40]]){
  let nearest=0,directed=0;const r=rng(W*H);
  for(let i=0;i<20;i++){const m=maze(W,H,r);nearest+=solve(m,0);directed+=solve(m,2);}
  assert.ok(directed<nearest*0.8,`${W}x${H}: ${directed} vs ${nearest}`);
 }
});

test('a visible exit is still taken by the shortest known route', () => {
 const s={labMap:{'1,1':2|4,'3,1':8,'1,3':1},labVisited:new Set(['1,1']),labEnd:'3,1'};
 assert.equal(nextLabyrinthMove(s,[1,1]),'east');
});
