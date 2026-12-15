import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {corporationResearchDecision,corporationResearchGoal,corporationUpkeepResearchValues} from '../corporation-policy.js';

const office={numEmployees:30,avgEnergy:70,avgMorale:70,maxEnergy:100,maxMorale:100,avgIntelligence:75,avgCharisma:75,avgCreativity:75,avgEfficiency:75,totalExperience:0,employeeJobs:{Operations:5,Engineer:10,Business:5,Management:5,'Research & Development':5}};
const base={valid:true,products:true,scienceFactor:.1,rate:1,salesReady:true,sellThrough:1,backlog:false,office,storagePressure:.5};

test('research value model prices employee, energy, morale and storage effects in production fractions',()=>{
 for(const [name,cost] of [['CPH4 Injections',25000],['Overclock',15000],['Go-Juice',25000],['Sti.mu',30000],['Drones - Transport',30000]]){
  const decision=corporationResearchDecision({name,points:40000,cost,context:base});
  assert.ok(decision.estimatedBenefit>0,name+' must have a positive benefit');
  assert.equal(decision.early,true,name+' must be bought before the legacy 5x reserve');
  assert.equal(decision.ready,true,name+' must be ready');
 }
 const benefit=name=>corporationResearchDecision({name,points:40000,cost:25000,context:base}).estimatedBenefit;
 assert.ok(Math.abs(benefit('CPH4 Injections')-.1)<1e-9,'CPH4 multiplies all stats by 1.1');
 assert.ok(benefit('Overclock')>0&&benefit('Overclock')<.2,'Overclock scales only intelligence and efficiency');
 assert.ok(Math.abs(benefit('Go-Juice')-.1)<1e-9,'Go-Juice raises max energy from 100 to 110');
 assert.ok(Math.abs(benefit('Sti.mu')-.1)<1e-9,'Sti.mu raises max morale from 100 to 110');
 const transport=corporationResearchDecision({name:'Drones - Transport',points:40000,cost:30000,context:base}).estimatedBenefit;
 assert.ok(Math.abs(transport-.25)<1e-9,'50% storage is valued at 50% warehouse pressure');
 assert.ok(corporationResearchDecision({name:'Drones - Transport',points:40000,cost:30000,context:{...base,storagePressure:1}}).estimatedBenefit>transport);
});

test('AutoBrew and AutoPartyManager value restoring prodBase and removing upkeep spending',()=>{
 for(const [name,cost,deficit] of [['AutoBrew',12000,{avgEnergy:70,avgMorale:100}],['AutoPartyManager',15000,{avgEnergy:100,avgMorale:70}]]){
  const upkeepValues=corporationUpkeepResearchValues([{office:{...office,...deficit},fundedBudget:0}],{revenue:0,expenses:0});
  const decision=corporationResearchDecision({name,points:40000,cost,context:{...base,...deficit,upkeepValues}});
  assert.ok(decision.estimatedBenefit>.2,name+' restores energy/morale through prodBase');
  assert.equal(decision.ready,true,name+' must be ready');
 }
 const saving=corporationResearchDecision({name:'AutoBrew',points:40000,cost:12000,context:{...base,office:{...office,avgEnergy:100,avgMorale:100},upkeepValues:{AutoBrew:{known:true,benefit:.2}}}});
 assert.ok(Math.abs(saving.estimatedBenefit-.2)<1e-9,'observed tea savings are valued when no recovery gap remains');
 const unknown=corporationResearchDecision({name:'AutoBrew',points:40000,cost:12000,context:{valid:true,products:true,scienceFactor:.1,rate:1,salesReady:true,sellThrough:1,backlog:false}});
 assert.equal(unknown.ready,false,'missing spending and office evidence still waits');
});

test('Market-TA and Hi-Tech Lab keep their existing benefit model',()=>{
 assert.equal(corporationResearchDecision({name:'Hi-Tech R&D Laboratory',points:15000,cost:10000,context:base}).estimatedBenefit,.1);
 assert.equal(corporationResearchDecision({name:'Market-TA.II',points:100000,cost:70000,context:{...base,pricingGap:.5}}).estimatedBenefit,.25);
});

test('distant R&D goal is evaluated at the normal weight instead of self-sustaining the 0.08 cut',()=>{
 const costs={laboratory:true,ta1:false,ta1Cost:20000,ta2Cost:50000,points:537};
 const held=corporationResearchGoal(costs,false,{rate:5,weight:.08});
 assert.equal(held.distant,false,'normal weight rate reaches the target within four hours');
 assert.equal(held.researchWeight,.35,'the division must return to normal research staffing');
 const inferred=corporationResearchGoal(costs,false,{rate:5});
 assert.equal(inferred.distant,false,'unknown prior weight assumes the observed rate came from the reduced weight');
 assert.equal(inferred.researchWeight,.35);
 const slow=corporationResearchGoal(costs,false,{rate:.5,weight:.08});
 assert.equal(slow.distant,true,'even the normal-weight rate is too slow');
 assert.equal(slow.researchWeight,.08);
 const atNormal=corporationResearchGoal(costs,false,{rate:5,weight:.35});
 assert.equal(atNormal.distant,true,'a rate already observed at 0.35 is not scaled up again');
 assert.equal(atNormal.researchWeight,.08);
});

test('product science comment reflects completion-time research points',()=>{
 const manager=readFileSync(new URL('../corporation-manager.js',import.meta.url),'utf8');
 assert.ok(manager.includes('Science is applied at completion'));
 assert.ok(!manager.includes('Science is frozen at creation time'));
});
