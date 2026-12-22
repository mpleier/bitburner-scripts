import ts from 'typescript';
import {posix} from 'node:path';
import {parseScript} from './audit-core.js';
/** Offline port of the game's RamCalculations.ts. Unlike estimateRam it charges by bare identifier name, follows only
 *  the functions reachable from the entry script, and therefore sees name collisions and imported helpers. */
// Lookup order of the RamCosts tree: a bare name resolves to the first namespace that owns it.
const namespaces=['corporation','hacknet','stock','singularity','format','cloud','gang','go','dnet','bladeburner','infiltration','codingcontract','sleeve','stanek','ui','grafting'];
const objectMembers=new Set(Object.getOwnPropertyNames(Object.prototype));
const GLOBAL='.__GLOBAL__',BASE=1.6,DOM=25;
function costResolver(surface,level){
 const byName=new Map(),rank=path=>{const parts=path.split('.');if(parts.length===1)return -1;const i=namespaces.indexOf(parts[0]);return i<0?namespaces.length:i;};
 for(const path of Object.keys(surface.paths).filter(p=>surface.paths[p]==='function').sort((a,b)=>rank(a)-rank(b))){const name=path.split('.').pop();if(!byName.has(name))byName.set(name,path);}
 return name=>{const path=byName.get(name),cost=path&&surface.costs[path];return cost?{path,cost:cost.base*(cost.singularityScaled?(level>=3?1:level===2?4:16):1)}:null;};
}
/** Identifiers in expression position only: the game ignores binding names, parameters and plain object keys. */
function isReference(node){
 const p=node.parent;
 if((ts.isVariableDeclaration(p)||ts.isParameter(p)||ts.isFunctionLike(p)||ts.isClassLike(p))&&p.name===node)return false;
 if(ts.isBindingElement(p)&&(p.name===node||p.propertyName===node))return false;
 if((ts.isPropertyAssignment(p)||ts.isPropertyDeclaration(p))&&p.name===node)return false;
 if(ts.isLabeledStatement(p)||ts.isBreakOrContinueStatement(p))return false;
 // acorn-walk treats a bare assignment target as a pattern, not a reference.
 if(ts.isBinaryExpression(p)&&p.left===node&&p.operatorToken.kind>=ts.SyntaxKind.FirstAssignment&&p.operatorToken.kind<=ts.SyntaxKind.LastAssignment)return false;
 return true;
}
function dependencies(file,source,map){
 const external=new Map(),modules=[],own=file+GLOBAL;map.set(own,new Set());
 const add=(key,name)=>{if(!map.has(key))map.set(key,new Set());const set=map.get(key);if(external.has(name))set.add(external.get(name));set.add(file+'.'+name);set.add(name);};
 const visit=(node,key)=>{
  if(ts.isImportDeclaration(node)){
   const target=posix.normalize(posix.join(posix.dirname(file),node.moduleSpecifier.text)),named=node.importClause?.namedBindings;
   modules.push(target);map.get(own).add(target+GLOBAL);
   if(node.importClause?.name||named&&ts.isNamespaceImport(named))map.get(own).add(target+'.*');
   if(named&&ts.isNamedImports(named))for(const n of named.elements)external.set(n.name.text,target+'.'+(n.propertyName||n.name).text);
   return;
  }
  if(ts.isExportDeclaration(node)){if(node.moduleSpecifier)throw Error(file+': re-exports are not modelled');return;}
  // Only top-level function declarations get their own entry; everything nested belongs to them.
  if(ts.isFunctionDeclaration(node)&&key===own)key=file+'.'+(node.name?.text||'__SPECIAL_DEFAULT_EXPORT__');
  if(ts.isIdentifier(node)&&!objectMembers.has(node.text)&&isReference(node))add(key,node.text);
  ts.forEachChild(node,child=>visit(child,key));
 };
 visit(source,own);return modules;
}
/** @returns {{cost:number,entries:{name:string,cost:number,via:string[]}[]}} RAM of `file` as calculateRam would report it. */
export function staticRam(file,read,surface,{sourceFile4=3}={}){
 const map=new Map(),queue=[file],parsed=new Set(),costOf=costResolver(surface,sourceFile4);
 while(queue.length){const next=queue.shift();if(parsed.has(next))continue;parsed.add(next);queue.push(...dependencies(next,parseScript(next,read(next)),map));}
 const pending=[...map.keys()].filter(k=>k.startsWith(file)).map(ref=>[ref,[ref]]),seen=new Set(),entries=[];
 while(pending.length){
  const [ref,via]=pending.shift();if(seen.has(ref))continue;seen.add(ref);
  const targets=ref.endsWith('.*')?[...map.keys()].filter(k=>k.startsWith(ref.slice(0,-2))):[ref];
  for(const t of targets)for(const dep of map.get(t)||[])if(!seen.has(dep))pending.push([dep,[...via,dep]]);
  if(ref==='document'||ref==='window'){entries.push({name:ref,cost:DOM,via});continue;}
  const hit=costOf(ref);if(hit?.cost>0)entries.push({name:hit.path,cost:hit.cost,via});
 }
 entries.sort((a,b)=>b.cost-a.cost||a.name.localeCompare(b.name));
 return {cost:Math.round((BASE+entries.reduce((sum,e)=>sum+e.cost,0))*100)/100,entries};
}
