import test from 'node:test';
import assert from 'node:assert/strict';
import {observeLabyrinth,nextLabyrinthMove} from '../darknet-labyrinth-policy.js';

// Faithful port of src/DarkNet/effects/labyrinth.ts generateMaze: four depth-first sub-mazes stitched
// with the game's four wall gaps.
function rng(seed){return ()=>{seed=(seed*1103515245+12345)%2147483648;return seed/2147483648;};}
function subMaze(setWidth,setHeight,r){
 const width=setWidth%2===0?setWidth+1:setWidth,height=setHeight%2===0?setHeight+1:setHeight;
 const maze=Array.from({length:height},()=>Array(width).fill('#'));
 const stack=[[1,1]];maze[1][1]=' ';
 while(stack.length){
  const [x,y]=stack.pop();
  const neighbors=[[0,-1],[1,0],[0,1],[-1,0]].map(([dx,dy])=>[x+dx*2,y+dy*2]).filter(([nx,ny])=>nx>0&&nx<width&&ny>0&&ny<height&&maze[ny][nx]==='#');
  if(neighbors.length){stack.push([x,y]);const [nx,ny]=neighbors[Math.floor(r()*neighbors.length)];maze[(y+ny)/2][(x+nx)/2]=' ';maze[ny][nx]=' ';stack.push([nx,ny]);}
 }
 return maze;
}
function gameMaze(width,height,r){
 if(width<5)return subMaze(width,height,r).map(row=>row.join(''));
 const hw=Math.ceil(width/2),hh=Math.ceil(height/2);
 const [m1,m2,m3,m4]=[0,1,2,3].map(()=>subMaze(hw,hh,r));
 const top=m1.map((row,y)=>row.slice(0,-1).concat(m2[y]));
 const bottom=m3.map((row,y)=>row.slice(0,-1).concat(m4[y]));
 const m=top.slice(0,-1).concat(bottom);
 const sw=m1[0].length-1,sh=m1.length-1;
 m[Math.floor(r()*hh/4)*2+1][sw]=' ';
 m[sh][Math.floor(r()*hw/4)*2+1]=' ';
 m[m.length-(Math.floor(r()*hh/4)*2+1)-1][sw]=' ';
 m[sh][m[0].length-(Math.floor(r()*hw/4)*2+1)-1]=' ';
 return m.map(row=>row.join(''));
}
const DIRS={north:[0,-1],east:[1,0],south:[0,1],west:[-1,0]};
function solve(maze,start,end,options){
 const state={};let pos=[...start],moves=0;
 while(moves<4000){
  observeLabyrinth(state,{coords:[...pos],north:maze[pos[1]-1]?.[pos[0]]===' ',east:maze[pos[1]]?.[pos[0]+1]===' ',south:maze[pos[1]+1]?.[pos[0]]===' ',west:maze[pos[1]]?.[pos[0]-1]===' '});
  if(pos[0]===end[0]&&pos[1]===end[1])return moves;
  const dir=nextLabyrinthMove(state,pos,options);assert.ok(dir,'navigator gave up');
  const [dx,dy]=DIRS[dir];assert.equal(maze[pos[1]+dy]?.[pos[0]+dx],' ','moved into a wall');
  pos=[pos[0]+dx*2,pos[1]+dy*2];moves++;
 }
 assert.fail('no exit within 4000 moves');
}
function offsetPair(W,H,r,threadLevel){
 const maze=gameMaze(W,H,r),width=maze[0].length,height=maze.length;
 const maxOffset=Math.min(3+threadLevel/3,height/4);
 const ox=Math.floor(r()*maxOffset)*2,oy=Math.floor(r()*maxOffset)*2;
 const ex=Math.floor(r()*maxOffset)*2,ey=Math.floor(r()*maxOffset)*2;
 return {maze,width,height,start:[1+ox,1+oy],end:[width-2-ex,height-2-ey]};
}
test('offset labs weight the plausible exit band instead of hard-biasing bottom-right',()=>{
 for(const [W,H,threadLevel,count] of [[20,14,0,30],[40,26,0,24],[60,40,0,20]]){
  const r=rng(W*H+11);let before=0,after=0;
  for(let i=0;i<count;i++){
   const {maze,width,height,start,end}=offsetPair(W,H,r,threadLevel);
   before+=solve(maze,start,end,{goalWeight:2,offsetStartAndEnd:false});
   after+=solve(maze,start,end,{goalWeight:2,offsetStartAndEnd:true,width,height,threadLevel});
  }
  assert.ok(after<before,`${W}x${H}: offset band ${after} moves vs hard bottom-right ${before}`);
 }
});

test('offset band follows maxOffset=min(3+thread/3, height/4) and non-offset labs keep the old bias',()=>{
 const maze=gameMaze(60,40,rng(101)),width=maze[0].length,height=maze.length;
 assert.deepEqual([width,height],[61,41]);
 // Two equal-cost branches: A=(55,35) lies inside the offset exit band, B=(59,33) is the closer
 // bottom-right corner for the old heuristic. The old bias picks east to B; the band picks west to A.
 const makeState=entrance=>({labEntrance:entrance,labMap:{'57,35':2|8,'55,35':0,'59,35':1|8,'59,33':0},labVisited:new Set(['57,35','59,35']),labEnd:null});
 assert.equal(nextLabyrinthMove(makeState('1,1'),[57,35],{goalWeight:2}),'east');
 assert.equal(nextLabyrinthMove(makeState('1,1'),[57,35],{goalWeight:2,offsetStartAndEnd:true,width,height}),'west');
 assert.equal(nextLabyrinthMove(makeState('5,5'),[57,35],{goalWeight:2,width,height}),'west');
});
