import test from 'node:test';
import assert from 'node:assert/strict';
import {chooseGangStatTraining} from '../gang-stat-policy.js';
import {projectGangMember} from '../gang-policy.js';
const keys=['hack','str','def','dex','agi','cha'];
const tasks={
 Work:{name:'Work',difficulty:0,strWeight:100},
 'Train Combat':{name:'Train Combat',difficulty:100,strWeight:25,defWeight:25,dexWeight:25,agiWeight:25},
 'Train Hacking':{name:'Train Hacking',difficulty:45,hackWeight:100},
 'Train Charisma':{name:'Train Charisma',difficulty:8,chaWeight:100},
};
function member(){
 const base={name:'A',task:'Work',upgrades:[],augmentations:[],earnedRespect:0};
 for(const k of keys)Object.assign(base,{[k+'_exp']:0,[k+'_asc_points']:0,[k+'_asc_mult']:1,[k+'_mult']:1});
 return projectGangMember(base,null,0);
}
test('hacking gangs weight training toward hacking while combat gangs weight combat stats',()=>{
 const project=(m,t)=>({...m,
  hack:m.hack+(t.name==='Train Hacking'?100:t.name==='Train Combat'?10:0),
  str:m.str+(t.name==='Train Combat'?40:0),def:m.def+(t.name==='Train Combat'?40:0),
  dex:m.dex+(t.name==='Train Combat'?40:0),agi:m.agi+(t.name==='Train Combat'?40:0)});
 const m=member();
 assert.equal(chooseGangStatTraining(m,tasks,30,project,'Train Combat',true),'Train Hacking');
 assert.equal(chooseGangStatTraining(m,tasks,30,project,'Train Combat',false),'Train Combat');
 // Native task weights: combat's four 25% stats must not dominate a hacking gang.
 assert.equal(chooseGangStatTraining(m,tasks,30,projectGangMember,'Train Combat',true),'Train Hacking');
});
