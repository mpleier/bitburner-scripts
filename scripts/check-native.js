import {readFileSync} from 'node:fs';
import bbApi from './bb-api-client.cjs';
import {checkNativeRamBudgets,schedulingMinima} from './ram-budget-core.js';
import {ramBudgetGroups} from './ram-budget-groups.js';
import {diagnosticScripts} from '../remote-api-command-policy.js';

function entries(value){
 if(value instanceof Map)return [...value];
 if(Array.isArray(value))return value;
 if(value&&typeof value==='object'&&value.$type==='Map'&&Array.isArray(value.$value))return value.$value;
 return Object.entries(value||{});
}

function activeSourceFiles(resetInfo){
 const dict={};
 if(resetInfo?.ownedSF!=null)for(const [n,raw] of entries(resetInfo.ownedSF)){const level=Number(raw);if(level>0&&Number.isFinite(level))dict[Number(n)]=level;}
 if(resetInfo?.currentNode!=null&&Number(resetInfo.currentNode)!==0){const node=Number(resetInfo.currentNode),effective=[4,8].includes(node)?3:1;dict[node]=Math.max(effective,dict[node]||0);}
 for(const [bn,raw] of entries(resetInfo?.bitNodeOptions?.sourceFileOverrides)){const level=Number(raw),key=Number(bn);if(level>0&&Number.isFinite(level))dict[key]=level;else delete dict[key];}
 return dict;
}

function selectedScripts(args){
 if(args.length>48||args.some(s=>!diagnosticScripts.includes(s)))throw Error('Choose managed entrypoints for native preflight');
 return [...new Set(args.length?args:diagnosticScripts)];
}

async function readResetInfo(client){
 try{
  const raw=await client.getFile('/Temp/ns-getResetInfo.txt','home');
  const resetInfo=JSON.parse(raw);
  if(!resetInfo||typeof resetInfo!=='object'||Array.isArray(resetInfo))throw Error('not a ResetInfo object');
  return resetInfo;
 }catch(error){
  throw Error('Cannot verify active Source File levels: /Temp/ns-getResetInfo.txt is missing or unparsable through bb-api ('+String(error.message||error).slice(0,160)+'); worker RAM budgets cannot be verified.');
 }
}

async function runPreflight(client,args){
 const names=selectedScripts(args);
 await client.assertReady();
 const listed=await client.getFileNames('home');
 const existing=new Set(Array.isArray(listed)?listed.map(file=>String(file).replace(/^\/+/,'')):[]);
 const scripts=await Promise.all(names.map(async script=>{
  try{
   if(!existing.has(script.replace(/^\/+/,'')))return {script,status:'missing',ram:0};
   const ram=await client.rpc('calculateRam',{filename:script,server:'home'});
   return {script,ram:Number.isFinite(ram)?ram:null,status:Number.isFinite(ram)&&ram>0?'ready':'invalid',reason:ram>0?undefined:'Native RAM calculation failed'};
  }catch(error){return {script,status:'unavailable',ram:null,reason:String(error.message||error).slice(0,256)};}
 }));
 return {schemaVersion:1,sourceFile4:null,at:Date.now(),check:'native-ram',ok:scripts.length>0&&scripts.every(s=>s.status==='ready'),scripts,limitations:'Read-only script presence and RAM check through bb-api; scripts are not run. Active Source File levels are read from /Temp/ns-getResetInfo.txt.'};
}

try{
 const client=bbApi.createClient();
 const checked=await runPreflight(client,process.argv.slice(2));
 if(!checked.ok){
  console.error(checked.scripts.length?'Native preflight failed':'Native preflight returned no checks');
  for(const row of checked.scripts.filter(s=>s.status!=='ready'||!Number.isFinite(s.ram)||s.ram<=0))console.error(row.script+': '+row.status+' '+(row.reason||''));
  process.exitCode=1;
 }else{
  console.log('Native RAM preflight passed for '+checked.scripts.length+' managed entrypoints. Scripts were not executed.');
  const relevant=ramBudgetGroups.filter(g=>checked.scripts.some(s=>s.script===g.parent));
  if(relevant.length){
   const resetInfo=await readResetInfo(client);
   checked.sourceFile4=Number(activeSourceFiles(resetInfo)[4]??0)||0;
   const budgets=checkNativeRamBudgets(checked,JSON.parse(readFileSync(new URL('./api-surface.json',import.meta.url),'utf8')),relevant,schedulingMinima(readFileSync(new URL('../daemon.js',import.meta.url),'utf8')));
   for(const row of budgets.groups)console.log(row.script+': parent + worker '+row.required+' GB / scheduler budget '+row.schedulerBudget+' GB ('+row.status+')');
   if(!budgets.ok){console.error(budgets.reason);process.exitCode=1;}
  }
 }
}catch(error){console.error(error.message);process.exitCode=1;}
