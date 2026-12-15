import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {hashSpendingDecision,spendHashesWithPolicy} from '../hash-spending-policy.js';
import {readAutomationPerformance} from '../performance-status-policy.js';
import {renderCommandJob} from '../remote-api-command.js';

function corporateHashFixture(entries){
 const now=Date.now(),files={},calls=[];
 const reset={lastNodeReset:1,lastAugReset:1};
 const goal={schemaVersion:2,at:now,ownerPid:3,nodeReset:1,augReset:1,priority:true,
  milestone:{action:'Sell for Corporation Funds',label:'Upgrade office Tobacco/Sector-12',target:2.37e9,gap:1e9,reward:1e9,purchases:1,totalHashes:100}};
 files['tasks/corporation-hash-goal.json']=JSON.stringify(goal);
 files['tasks/corporation-hash-budget.json']=JSON.stringify({schemaVersion:1,nodeReset:1,entries});
 const processes=[{pid:1,filename:'autopilot.js',args:[]},{pid:3,filename:'corporation-manager.js',args:[]}];
 const ns={pid:2,args:[],getResetInfo:()=>reset,read:f=>files[f]||'',write:(f,v)=>{files[f]=v;},getPlayer:()=>({money:1e12}),
  ps:()=>processes,scan:()=>[],ls:()=>[],disableLog(){},
  hacknet:{numHashes:()=>2000,hashCapacity:()=>4000,hashCost:()=>100,spendHashes:a=>{calls.push(a);return true;}}};
 return {ns,files,calls,processes,now};
}

test('obsolete per-cost hash ledger entries are pruned instead of blocking a new milestone',()=>{
 const oldLabel='Upgrade office Tobacco/Sector-12';
 const obsolete=Object.fromEntries(Array.from({length:128},(_,i)=>[JSON.stringify(['Sell for Corporation Funds',oldLabel,2.30e9+i*5e5]),{purchases:1,spent:100,at:1}]));
 const f=corporateHashFixture(obsolete);
 const options={ownerPid:3,script:'corporation-manager.js',corporationUseful:true,observeCorporation:()=>({funds:0,research:{}})};
 const decision=hashSpendingDecision(f.ns,'Sell for Corporation Funds',options);
 assert.equal(decision.allowed,true,decision.reason);
 const receipt=spendHashesWithPolicy(f.ns,'Sell for Corporation Funds',undefined,1,options);
 assert.equal(receipt.success,true);
 const saved=JSON.parse(f.files['tasks/corporation-hash-budget.json']),keys=Object.keys(saved.entries);
 const currentKey=JSON.stringify(['Sell for Corporation Funds',oldLabel,2.37e9]);
 assert.deepEqual(keys,[currentKey]);
 assert.equal(saved.entries[currentKey].purchases,1);
 // The active milestone's purchase cap still binds when exhausted alongside obsolete entries.
 const exhausted={...obsolete,[currentKey]:{purchases:16,spent:1600}};
 const g=corporateHashFixture(exhausted);
 assert.equal(hashSpendingDecision(g.ns,'Sell for Corporation Funds',options).allowed,false);
});

test('performance manager view ignores corporation status stamped by an older reset',()=>{
 const now=1000000,reset={lastNodeReset:100,lastAugReset:200};
 const read=(record)=>({
  getResetInfo:()=>reset,
  ps:()=>[{pid:7,filename:'corporation-manager.js'}],
  read:f=>f==='tasks/corporation-status.json'?JSON.stringify(record):'',
 });
 const live=readAutomationPerformance(read({at:now-1000,pid:7,nodeReset:100,augReset:200,state:'optimizing'}),'managers',now);
 assert.equal(live.managers.find(m=>m.script==='corporation-manager.js').state,'optimizing');
 for(const patch of [{nodeReset:99},{augReset:199}]){
  const stale=readAutomationPerformance(read({at:now-1000,pid:7,nodeReset:100,augReset:200,state:'optimizing',...patch}),'managers',now);
  const manager=stale.managers.find(m=>m.script==='corporation-manager.js');
  assert.equal(manager.state,'awaiting-current-status');
  assert.equal(manager.at,null);
 }
});

test('raw corporation status query ignores records from another reset',async()=>{
 const request={id:'corp-status',method:'automation.corpStatus',args:[],expiresAt:Date.now()+60000};
 const worker=await import('data:text/javascript;base64,'+Buffer.from(renderCommandJob(request)).toString('base64')+'#'+Math.random());
 const run=async record=>{
  const writes=[];
  await worker.main({pid:1,args:['[]','out.json',request.id],read:f=>f==='tasks/corporation-status.json'?JSON.stringify(record):'',
   getResetInfo:()=>({lastNodeReset:100,lastAugReset:200}),write:async(_f,data)=>writes.push(JSON.parse(data))});
  return writes.at(-1).result;
 };
 assert.equal(await run({at:100,nodeReset:99,augReset:200,corporation:'Old'}),null);
 assert.equal(await run({at:100,nodeReset:100,augReset:199,corporation:'Old'}),null);
 assert.deepEqual(await run({at:100,nodeReset:100,augReset:200,corporation:'Current'}),{at:100,nodeReset:100,augReset:200,corporation:'Current'});
});

test('autopilot reserves manager RAM for home placement and falls back to cloud when it cannot fit',()=>{
 const source=readFileSync(new URL('../autopilot.js',import.meta.url),'utf8');
 assert.match(source,/corporationRam \+ Math\.max\(64,\s*corporationHeadroom\)/);
 assert.match(source,/reclaimHomeRam\(ns, requiredRam \+ homeRamReserve\(ns\) \+ otherManagersRam\) \|\| cloudEligibleManager/);
 assert.match(source,/const cloudEligibleManager = Object\.hasOwn\(cloudEligible, 'corporation-manager\.js'\)/);
});

test('autopilot logs the temporary corporation dev-mode warning only when dev mode overrides the gate',()=>{
 const source=readFileSync(new URL('../autopilot.js',import.meta.url),'utf8');
 assert.match(source,/options\['corporation-dev-mode'\]===true && corporationWorthCreating\(bitNodeMults, \{devMode:true\}\) && !corporationWorthCreating\(bitNodeMults\)/);
});
