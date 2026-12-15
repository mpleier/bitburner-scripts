import test from 'node:test';
import assert from 'node:assert/strict';
import {prioritizeDarknetTargets} from '../darknet-throughput-policy.js';

const hostInfo=rows=>host=>rows[host];
test('value/cost ranking prefers cheap derived hosts over expensive feedback on low-value hosts',()=>{
 const info=hostInfo({
  feedback:{hasSession:false,difficulty:2,requiredCharismaSkill:200,modelId:'DeepGreen',passwordLength:3,passwordFormat:'numeric'},
  derived:{hasSession:false,difficulty:10,requiredCharismaSkill:200,modelId:'DeskMemo_3.1',passwordLength:5,passwordFormat:'numeric'},
 });
 assert.deepEqual(prioritizeDarknetTargets(['feedback','derived'],0,info),['derived','feedback']);
});

test('dictionary and derived models outrank feedback models at equal difficulty and auth cost',()=>{
 const base={hasSession:false,difficulty:8,requiredCharismaSkill:300,passwordLength:4,passwordFormat:'alphabetic'};
 const info=hostInfo({
  feedback:{...base,modelId:'DeepGreen'},
  dictionary:{...base,modelId:'TopPass'},
  derived:{...base,modelId:'MathML'},
 });
 const order=prioritizeDarknetTargets(['feedback','dictionary','derived'],0,info);
 assert.equal(order[0],'derived');
 assert.equal(order[1],'dictionary');
 assert.equal(order[2],'feedback');
});

test('higher expected value per cost ranks a cheaper high-difficulty derived host first',()=>{
 const info=hostInfo({
  hard:{hasSession:false,difficulty:16,requiredCharismaSkill:500,modelId:'FreshInstall_1.0',passwordLength:4,passwordFormat:'alphabetic'},
  easyFeedback:{hasSession:false,difficulty:1,requiredCharismaSkill:500,modelId:'DeepGreen',passwordLength:4,passwordFormat:'alphabetic'},
 });
 assert.deepEqual(prioritizeDarknetTargets(['easyFeedback','hard'],0,info),['hard','easyFeedback']);
});

test('deterministic tie-breaks preserve rotation, then shorter passwords, then host name',()=>{
 const equal=hostInfo({a:{hasSession:false,difficulty:5,requiredCharismaSkill:100,modelId:'DeskMemo_3.1',passwordLength:4},b:{hasSession:false,difficulty:5,requiredCharismaSkill:100,modelId:'DeskMemo_3.1',passwordLength:4},c:{hasSession:false,difficulty:5,requiredCharismaSkill:100,modelId:'DeskMemo_3.1',passwordLength:4}});
 assert.deepEqual(prioritizeDarknetTargets(['a','b','c'],0,equal),['a','b','c']);
 assert.deepEqual(prioritizeDarknetTargets(['a','b','c'],1,equal),['b','c','a']);
 const lengths=hostInfo({long:{hasSession:false,difficulty:5,requiredCharismaSkill:100,modelId:'DeskMemo_3.1',passwordLength:9},short:{hasSession:false,difficulty:5,requiredCharismaSkill:100,modelId:'DeskMemo_3.1',passwordLength:2}});
 assert.deepEqual(prioritizeDarknetTargets(['long','short'],0,lengths),['short','long']);
});
