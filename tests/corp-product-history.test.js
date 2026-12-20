import test from 'node:test';
import assert from 'node:assert/strict';
import { main } from '../corporation-manager.js';

// BN9 2026-12-20: a 61-hour corporation had made only three Tobacco products. Product history (research and staff at
// creation) was dropped at every augmentation install although the corporation persists, and without it the
// stronger-replacement rule could never approve retiring a product.
/** Same harness as corporation-manager.test.js. */
async function cycle({ hashCapacity = 10000, exportCost = 20e9, cash = 3e12, wallet = 100, nodeCost = 3,
    products = [], upgradeCosts = {}, lastProductAt = 0, playerReserve = 0, office = null, expenses = 0, revenue = 0, phases = [], advertCost = Infinity, salePrice = 'MP', extraDivision = null, material = {}, warehouse = {}, warehouseCost = Infinity, smartSupply = true, researchPoints = 40000, researchCost = Infinity, researched = [], researchNames = [],industryCosts = {}, maintaining = false, industryNames = [], savedGrowthBank = null, officeStepCost=Infinity, omitDivisions=[],divisionProfit=0,productData={},scienceFactor=undefined,researchSample=null,marketSample=null,researchCosts={},researchFail=null,upkeepSample=null, publicCompany=false, valuation=0, ownedShares=1e9, offer=null, dividendRate=0, managerOptions={}, hashes=0, hashCosts={}, hashBudget=null, calibrationSample=null, productMetricSample=null, initialUpgradeLevels={}, advertFailure=false, recoverySample=null, divisionAwareness=0, divisionPopularity=0, advertCostAfterWilsonQuote=null, initialAdvertCounts={}, warehouseAvailable=null, productHistorySample=null, resetAugReset=null, extraFiles=null } = {}) {
  const stop = new Error('test cycle complete');
  const files={};
  if (hashBudget) files['tasks/corporation-hash-budget.json'] = JSON.stringify({schemaVersion: 1, nodeReset: 1, entries: hashBudget});
  const calls = { inputs: [], research: [], expanded: [], industries: [], exports: [], cancelExports: [], products: [], retired: [], nodes: 0, upgrades: [], logs: [], unlocks: [], tea: [], parties: [], jobs: [], adverts: [], sales: [], dividends: [], investments: [], hashes: [], sequence: [] };
  const unlocked = new Set(['Warehouse API', 'Smart Supply']);
  if (office) unlocked.add('Office API');
  if (!smartSupply) unlocked.delete('Smart Supply');
  let phaseIndex = 0;
  const cities = ['Sector-12', 'Aevum', 'Volhaven', 'Chongqing', 'New Tokyo', 'Ishima'];
  const divisions = Object.fromEntries(['Agri', 'Chem', 'Dining'].map(name => [name, {
    name, industry: name === 'Agri' ? 'Agriculture' : name === 'Chem' ? 'Chemical' : 'Restaurant', cities, products: name === 'Dining' ? [...products] : [], researchPoints,
    numAdVerts:initialAdvertCounts[name]||0,awareness:divisionAwareness,popularity:divisionPopularity,makesProducts: name === 'Dining', maxProducts: 3,lastCycleRevenue:divisionProfit,lastCycleExpenses:0,
  }]));
  for(const name of omitDivisions)delete divisions[name];
  if (extraDivision) divisions[extraDivision.name] = { cities, products: [], researchPoints, maxProducts: 3, ...extraDivision };
  let funds = cash, money = wallet;const levels={...initialUpgradeLevels};let currentAdvertCost=advertCost;
  const researchByDivision=new Map();
  const researchSet=division=>{if(!researchByDivision.has(division))researchByDivision.set(division,new Set(researched));return researchByDivision.get(division);};
  const c = {
    getConstants: () => ({industryNames, dividendMaxRate: 1, researchNamesBase: researchNames }),
    hasCorporation: () => true,
    getCorporation: () => ({ name: 'Test Corp', funds, divisions: Object.keys(divisions), valuation, public: publicCompany, numShares:ownedShares,totalShares:1e9,dividendRate,revenue, expenses, prevState: phases[phaseIndex] }),
    acceptInvestmentOffer:()=>{calls.investments.push(offer.round);funds+=offer.funds;ownedShares-=offer.shares;return true;},
    issueDividends:rate=>{dividendRate=rate;calls.dividends.push(rate);},
    getDivision: name => ({ ...divisions[name], products: [...divisions[name].products] }),
    expandIndustry: (industry,name)=>{funds-=industryCosts[industry]||0;divisions[name]={name,industry,cities:['Sector-12'],products:[],maxProducts:3,makesProducts:industry==='Tobacco',researchPoints:0};calls.industries.push({industry,name});},
    getIndustryData: industry => ({ scienceFactor,advertisingFactor:.2,startingCost:industryCosts[industry]||0,requiredMaterials: industry === 'Agriculture' ? { Water: 0.5, Chemicals: 0.2 } : industry === 'Chemical' ? { Water: 0.5, Plants: 1 } : industry === 'Restaurant' ? { Food: 1, Water: 0.5 } : { Water: 0.2 }, producedMaterials: industry === 'Water Utilities' ? ['Water'] : industry === 'Chemical' ? ['Chemicals'] : industry === 'Agriculture' ? ['Plants','Food'] : industry === 'Software' ? ['AI Cores'] : [] }),
    hasUnlock: name => unlocked.has(name),
    getUnlockCost: name => name === 'Export' ? exportCost : Infinity,
    purchaseUnlock: name => {
      if (funds < exportCost) throw new Error('unaffordable unlock');
      funds -= exportCost; unlocked.add(name); calls.unlocks.push(name);
    },
    hasWarehouse: (d,city) => warehouseAvailable?warehouseAvailable(d,city):true,
    getWarehouse: () => ({ size: 100, sizeUsed: 0, ...warehouse }),
    getUpgradeWarehouseCost: () => warehouseCost,
    upgradeWarehouse: division => { funds -= warehouseCost; calls.upgrades.push('warehouse:'+division); },
    setSmartSupply: () => {},
    getMaterial: () => ({ stored: 1e9, marketPrice: 1, productionAmount: 1, desiredSellPrice: salePrice, ...material }),
    getMaterialData: () => ({ size: 1, baseMarkup: 3.75 }),
    buyMaterial: (...args) => calls.inputs.push(args), sellMaterial: (...args) => calls.sales.push(args), sellProduct: () => {},
    getOffice: () => office ? {...office} : null, getOfficeSizeUpgradeCost: (_d,_c,add) => add===3?officeStepCost:Infinity,
    upgradeOfficeSize: (division,city,add) => {funds-=officeStepCost;office.size+=add;calls.upgrades.push('office:'+division+'/'+city+':'+add);},
    hireEmployee:()=>{if(office.numEmployees>=office.size)return false;office.numEmployees++;return true;},
    setJobAssignment: (...args) => { calls.jobs.push(args); return true; },
    buyTea: (division,city) => { const cost=office.numEmployees*500000;if(cost>funds)throw new Error('unaffordable tea');funds-=cost;calls.tea.push({division,city,cost});return true; },
    throwParty: (division,city,cost) => {if(cost*office.numEmployees>funds)throw new Error('unaffordable party');funds-=cost*office.numEmployees;calls.parties.push(cost);return 1+cost/1e7;},
    hasResearched: (division, name) => researchSet(division).has(name), getResearchCost: (_d,n) => researchCosts[n]??researchCost,
    research: (division, name) => {if(name===researchFail)throw Error('research rejected');const cost=researchCosts[name]??researchCost;if(divisions[division].researchPoints<cost)throw Error('insufficient points');calls.research.push({ division, name });researchSet(division).add(name);divisions[division].researchPoints-=cost;},
    expandCity: (division, city) => { divisions[division].cities.push(city); calls.expanded.push({division,city}); },
    getHireAdVertCost: () => currentAdvertCost, hireAdVert: division => {if(advertFailure===true||advertFailure===division)throw Error('native advert failure');funds-=currentAdvertCost;divisions[division].numAdVerts++;calls.adverts.push(division);calls.sequence.push('advert:'+division);},
    getInvestmentOffer: () => offer,
    getUpgradeLevel: name => levels[name]||0,
    getUpgradeLevelCost: name => {if(name==='Wilson Analytics'&&advertCostAfterWilsonQuote!==null)currentAdvertCost=advertCostAfterWilsonQuote;return upgradeCosts[name]??Infinity;},
    levelUpgrade: name => {
      funds -= upgradeCosts[name]; levels[name]=(levels[name]||0)+1;calls.upgrades.push(name);calls.sequence.push('upgrade:'+name);
    },
    getProduct: (_division, _city, name) => ({ name, developmentProgress: 100, effectiveRating: Number(name.match(/\d+$/)?.[0]) || 0,...productData }),
    discontinueProduct: (division, name) => {
      calls.retired.push(name); divisions[division].products = divisions[division].products.filter(product => product !== name);
    },
    makeProduct: (division, city, name, design, marketing) => {
      if (divisions[division].products.includes(name)) throw new Error('duplicate product');
      divisions[division].products.push(name); funds -= design + marketing;
      calls.products.push({ city, name, cost: design + marketing });
    },
    exportMaterial: (...args) => {
      if (!unlocked.has('Export')) throw new Error('Export not unlocked');
      calls.exports.push(args);
    },
    cancelExportMaterial: (...args) => calls.cancelExports.push(args),
    nextUpdate: async () => { phaseIndex++; if(phaseIndex>=phases.length)throw stop; },
  };
  const ns = {
    corporation: c, pid: 1, ps: () => [{pid:1,filename:'corporation-manager.js',args:[]}], flags:schema=>({...Object.fromEntries(schema),...managerOptions}),
    getResetInfo: () => ({ currentNode: 3, ownedSF: new Map([[9, 1]]), lastNodeReset: 1, ...(resetAugReset !== null ? { lastAugReset: resetAugReset } : {}) }),
    getScriptName: () => 'corporation-manager.js',
    isRunning: () => true,
    read: file => files[file]??extraFiles?.[file]??(file==='tasks/corporation-product-metrics.json'&&productMetricSample?JSON.stringify({nodeReset:1,corporation:'Test Corp',divisions:productMetricSample,productsByDivision:productHistorySample}):file==='tasks/corporation-upgrade-calibration.json'&&calibrationSample?JSON.stringify(calibrationSample):file==='tasks/corporation-research-state.json'&&(researchSample||upkeepSample)?JSON.stringify({nodeReset:1,corporation:'Test Corp',upkeep:Object.fromEntries(Object.keys(divisions).map(name=>[name,upkeepSample])),divisions:Object.fromEntries(Object.keys(divisions).map(name=>[name,researchSample]))}):file==='tasks/corporation-growth-market.json'&&marketSample?JSON.stringify(marketSample):file==='tasks/corporation-lifecycle.json'&&(savedGrowthBank!==null||recoverySample)?JSON.stringify({nodeReset:1,corporation:'Test Corp',growthBank:savedGrowthBank,advertisingRecovery:recoverySample}):file === 'tasks/automation-maintenance.json' && maintaining ? JSON.stringify({ownerPid:2,expiresAt:Date.now()+10000}) : file === 'reserve.txt' ? String(playerReserve) : JSON.stringify({ at: lastProductAt, nodeReset: 1, corporation: 'Test Corp' })),
    write: async (file,data) => {files[file]=data;},
    getPlayer: () => ({ money }),
    format: { number: String },
    disableLog: () => {}, print: text => calls.logs.push(text), tprint: () => {},
    sleep: async () => { throw stop; },
    hacknet: {
      numNodes: () => calls.nodes, getPurchaseNodeCost: () => nodeCost,
      purchaseNode: () => { money -= nodeCost; return calls.nodes++; },
      getNodeStats: () => ({ level: 1, ram: 1, cores: 1, cache: 4, hashCapacity: 100 }),
      numHashes: () => hashes, hashCost: (a,q=1) => (hashCosts[a]??Infinity)*q, hashCapacity:()=>hashCapacity,
      spendHashes:a=>{const cost=hashCosts[a];if(!(hashes>=cost))return false;hashes-=cost;calls.hashes.push(a);if(a==='Sell for Corporation Funds')funds+=1e9;else if(a==='Exchange for Corporation Research')for(const d of Object.values(divisions))d.researchPoints+=1000;return true;},
      getLevelUpgradeCost: () => nodeCost,
      getRamUpgradeCost: () => nodeCost,
      getCoreUpgradeCost: () => nodeCost,
      upgradeLevel: () => { money -= nodeCost; },
      upgradeRam: () => { money -= nodeCost; },
      upgradeCore: () => { money -= nodeCost; },
    },
  };
  await assert.rejects(main(ns), error => error === stop);
  return { calls, funds, money, files };
}


const office={size:30,numEmployees:30,avgEnergy:100,avgMorale:100,employeeJobs:{}};
const products=['Apex Dining 1','Apex Dining 2','Apex Dining 3'];
test('product history saved before an augmentation install still drives replacement',async()=>{
 const startedAt=Date.now()-600000,entry=n=>({name:'Apex Dining '+n,city:'Aevum',startedAt,finishedAt:startedAt+1000,developmentMs:1000,research:100,employees:9});
 const file={nodeReset:1,augReset:1,corporation:'Test Corp',divisions:{Dining:entry(3)},productsByDivision:{Dining:{'Apex Dining 1':entry(1),'Apex Dining 2':entry(2),'Apex Dining 3':entry(3)}}};
 const {calls}=await cycle({products,productData:{designInvestment:10e6},researchPoints:40000,office,resetAugReset:2,extraFiles:{'tasks/corporation-product-metrics.json':JSON.stringify(file)}});
 assert.equal(calls.retired.length,1,JSON.stringify(calls.retired));assert.equal(calls.products.length,1);
});
test('a finished product without history gets today\'s research and staff as its baseline, not a retirement',async()=>{
 const {calls,files}=await cycle({products,productData:{designInvestment:10e6},researchPoints:40000,office});
 assert.deepEqual(calls.retired,[]);
 const saved=JSON.parse(files['tasks/corporation-product-metrics.json']).productsByDivision.Dining;
 for(const name of products){assert.equal(saved[name]?.research,40000,name);assert.equal(saved[name]?.employees,30,name);}
});
