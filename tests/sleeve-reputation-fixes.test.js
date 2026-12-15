import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {sleeveRepAssignments} from '../sleeve-policy.js';

const loadModule = async url => { try { return await import(url); } catch { return null; } };

const sleeve=(skills={},mult=1)=>({shock:0,sync:100,skills:{hacking:100,strength:100,defense:100,dexterity:100,agility:100,charisma:100,intelligence:0,...skills},mults:{faction_rep:mult}});
const factionTarget=(name,deficit=100000,extra={})=>({type:'FACTION',name,workTypes:['hacking'],deficit,priority:1,...extra});

test('fix1 planned augmentation targets replace the most expensive unowned aug fallback',async()=>{
  const policy=await loadModule('../sleeve-policy.js');
  assert.equal(typeof policy?.augmentationPlanRepTargets,'function','planned augmentation target helper missing');
  assert.equal(typeof policy?.readAugmentationRepTargets,'function','planned augmentation target reader missing');
  const {augmentationPlanRepTargets,readAugmentationRepTargets}=policy;
  const plan={hasPlan:true,targets:{'OmniTek Incorporated':360127}};
  const record={targets:[{name:'PC Direct-Neural Interface',rep:360127,factions:['OmniTek Incorporated']}]};
  assert.deepEqual(augmentationPlanRepTargets(record),plan);
  const workTarget={workTarget:{'OmniTek Incorporated':360127}};
  assert.deepEqual(augmentationPlanRepTargets(workTarget),plan);
  const files={'tasks/progression-speed.json':JSON.stringify({at:1000,augReset:7,nodeReset:5,reputationPlanningContext:{targets:[{name:'X',rep:1234,factions:['Faction A'],requirements:[{rep:1234,providers:[{faction:'Faction B'}]}]}]}}),'/Temp/affordable-augs.txt':JSON.stringify({at:1000,augReset:7,nodeReset:5,speedSnapshot:{targets:[{name:'Y',rep:500,factions:['Faction C']}]}})};
  const read=readAugmentationRepTargets({read:file=>files[file]||''},{lastAugReset:7,lastNodeReset:5},1500);
  assert.equal(read.hasPlan,true);
  assert.equal(read.targets['Faction A'],1234);assert.equal(read.targets['Faction B'],1234);assert.equal(read.targets['Faction C'],500);
  const stale=readAugmentationRepTargets({read:file=>files[file]||''},{lastAugReset:8,lastNodeReset:5},1500);
  assert.deepEqual(stale,{hasPlan:false,targets:{}});
  const source=readFileSync(new URL('../sleeve.js',import.meta.url),'utf8');
  assert.match(source,/readAugmentationRepTargets\(ns, reset\)/);
  assert.match(source,/plan\.hasPlan\?\(Number\.isFinite\(plan\.targets\[name\]\)\?plan\.targets\[name\]:null\)/);
  assert.match(source,/requiredRep:needed/);
});

test('fix2 rebalances sticky owners toward materially faster unassigned targets with cooldown hysteresis',()=>{
  const high=[factionTarget('Tetrads',1000000),factionTarget('The Dark Army',1000000),factionTarget('The Syndicate',1000000)];
  const low=[factionTarget('Low A',50000),factionTarget('Low B',50000),factionTarget('Low C',50000)];
  const sleeves=Array.from({length:3},()=>sleeve());
  const tasks=high.map(t=>({type:'FACTION',factionName:t.name}));
  const result=sleeveRepAssignments(sleeves,[...high,...low],{},-1,false,tasks,null,false,{now:1000});
  assert.deepEqual(Object.values(result).map(r=>r.name).sort(),['Low A','Low B','Low C']);
  assert.ok(Object.values(result).every(r=>r.selection==='rebalanced-eta'));
  const slight=sleeveRepAssignments(sleeves,[factionTarget('Current',100000),factionTarget('Slight',60000)],{},-1,false,[{type:'FACTION',factionName:'Current'},null],null,false,{now:1000});
  assert.equal(slight[0].name,'Current');assert.equal(slight[1].name,'Slight');
  const context={now:1000};
  const targets=[factionTarget('A',1000000),factionTarget('B',1000000),factionTarget('C',1000000),factionTarget('D',100)];
  const first=sleeveRepAssignments(sleeves,targets,{},-1,false,[{type:'FACTION',factionName:'A'},{type:'FACTION',factionName:'B'},{type:'FACTION',factionName:'C'}],null,false,context);
  assert.equal(first[0].name,'D');
  const swappedTasks=[{type:'FACTION',factionName:'D'},{type:'FACTION',factionName:'B'},{type:'FACTION',factionName:'C'}];
  const reversed=[factionTarget('A',10),factionTarget('B',1000000),factionTarget('C',1000000),factionTarget('D',1000000)];
  const blocked=sleeveRepAssignments(sleeves,reversed,{},-1,false,swappedTasks,null,false,{...context,now:1001});
  assert.equal(blocked[0].name,'D');
  context.now=1001+10*60*1000;
  const after=sleeveRepAssignments(sleeves,reversed,{},-1,false,swappedTasks,null,false,context);
  assert.equal(after[0].name,'A');
});

test('fix3 player faction work vacates a physical sleeve holder and company follow stays one worker per target',()=>{
  const targets=[factionTarget('A'),factionTarget('B')];
  const tasks=[null,{type:'FACTION',factionName:'A'}];
  const result=sleeveRepAssignments([sleeve(),sleeve()],targets,{type:'FACTION',factionName:'A'},0,false,tasks);
  assert.equal(result[0].name,'A');assert.equal(result[1].name,'B');
  const blocked=sleeveRepAssignments([{...sleeve(),shock:1},sleeve(),sleeve()],targets,{type:'FACTION',factionName:'A'},1,false,[{type:'FACTION',factionName:'A'},null,null]);
  assert.equal(blocked[1]?.name,'B');assert.notEqual(blocked[2]?.name,'A');
  const companies=[{type:'COMPANY',name:'ECorp'},{type:'COMPANY',name:'MegaCorp'}];
  const companyResult=sleeveRepAssignments([sleeve(),sleeve()],companies,{type:'COMPANY',companyName:'ECorp'},0,false,[null,{type:'COMPANY',companyName:'ECorp'}]);
  assert.equal(companyResult[0].name,'ECorp');assert.equal(companyResult[1].name,'MegaCorp');
});

test('fix4 company targets use faction invites, backdoor discounts and skip joined/invited or factionless companies',async()=>{
  const company=await loadModule('../company-faction-policy.js');
  assert.ok(company,'company faction policy helper missing');
  const {companyFactionConfigs,companyFactionTargets,companyFactionRepRequirement,companyFactionConfig}=company;
  const configs=companyFactionConfigs();
  assert.deepEqual(companyFactionConfig('Fulcrum Technologies'),{faction:'Fulcrum Secret Technologies',server:'fulcrumtech'});
  assert.equal(companyFactionRepRequirement(false),400000);
  assert.equal(companyFactionRepRequirement(true),300000);
  assert.equal(companyFactionRepRequirement(true,10000000),9900000);
  const jobs={ECorp:true,MegaCorp:true,'Fulcrum Technologies':true,'Noodle Bar':true};
  const companyReps={ECorp:299999,MegaCorp:399999,'Fulcrum Technologies':300000};
  const targets=companyFactionTargets({jobs,companyReps,backdoors:{ecorp:true},joined:[],invited:['MegaCorp'],companyConfigs:configs});
  assert.deepEqual(targets.map(t=>[t.name,t.requiredRep,t.faction]),[['ECorp',300000,'ECorp'],['Fulcrum Technologies',400000,'Fulcrum Secret Technologies']]);
  const backdoored=companyFactionTargets({jobs:{'Fulcrum Technologies':true},companyReps:{'Fulcrum Technologies':300000},backdoors:{fulcrumtech:true},companyConfigs:configs});
  assert.deepEqual(backdoored,[]);
  const joined=companyFactionTargets({jobs:{ECorp:true},companyReps:{ECorp:0},joined:['ECorp'],companyConfigs:configs});
  assert.deepEqual(joined,[]);
  const source=readFileSync(new URL('../sleeve.js',import.meta.url),'utf8');
  assert.match(source,/companyFactionTargets\(/);
  assert.match(source,/ns\.getServer\(config\.server\)\.backdoorInstalled/);
  assert.match(source,/factionInvitations/);
  const wff=readFileSync(new URL('../work-for-factions.js',import.meta.url),'utf8');
  assert.match(wff,/companyFactionRepRequirement\(backdoored/);
});
