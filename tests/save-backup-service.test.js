import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
import {prepareResetBackup} from '../reset-backup.js';
const {createBackupService,rotateBackups,saveBytes,backupDirectory}=createRequire(import.meta.url)('../scripts/save-backup-service.cjs');

const REQUEST='tasks/save-backup-request.json',RECEIPT='tasks/save-backup-receipt.json';
function fixture(t,{save='\u001f\u008bgame',failPushes=0,failDownloads=0}={}){
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'bb-backup-'));t.after(()=>fs.rmSync(directory,{recursive:true,force:true}));
 const files=new Map();let downloads=0;
 const client={
  getFile:async name=>{if(!files.has(name))throw Error('File does not exist');return files.get(name);},
  rpc:async(method,params)=>{
   if(method==='getSaveFile'){downloads++;if(failDownloads-->0)throw Error('game disconnected');return {identifier:'x',binary:true,save};}
   if(failPushes-->0)throw Error('game not connected');
   files.set(params.filename,params.content);return 'OK';
  }};
 return {directory,files,service:createBackupService({client,directory}),downloads:()=>downloads,request:r=>files.set(REQUEST,JSON.stringify(r))};
}
test('the game receives a saved receipt for its own request, and the bytes are on disk',async t=>{
 const f=fixture(t);
 const ns={pid:7,singularity:{},getResetInfo:()=>({currentNode:10,lastAugReset:1}),read:n=>f.files.get(n)||'',print:()=>{},
  write:async(n,v)=>{f.files.set(n,v);},sleep:async()=>{await f.service.tick();}};
 const result=await prepareResetBackup(ns,'augmentation reset',5000);
 assert.equal(result.backup,'saved');
 assert.deepEqual([...fs.readFileSync(path.join(f.directory,result.receipt.filename))],[0x1f,0x8b,...Buffer.from('game')]);
});
test('one request is served once, and expired or malformed requests never download',async t=>{
 const f=fixture(t),later=()=>Date.now()+30000;
 for(const r of [{id:'old',expiresAt:Date.now()-1},{id:'../x',expiresAt:later()},{id:'far',expiresAt:Date.now()+120000}]){f.request(r);assert.equal(await f.service.tick(),null);}
 assert.equal(f.downloads(),0);
 f.request({id:'a',expiresAt:later()});assert.equal((await f.service.tick()).status,'saved');
 assert.equal(await f.service.tick(),null);assert.equal(f.downloads(),1);
});
test('a receipt lost to a dropped connection is sent again without a second download',async t=>{
 const f=fixture(t,{failPushes:1});f.request({id:'a',expiresAt:Date.now()+30000});
 assert.equal(await f.service.tick(),null);assert.equal((await f.service.tick()).status,'saved');
 assert.equal(f.downloads(),1);assert.equal(JSON.parse(f.files.get(RECEIPT)).id,'a');
});
test('a download cut off by a disconnect is repeated for the same request',async t=>{
 const f=fixture(t,{failDownloads:1});f.request({id:'a',expiresAt:Date.now()+30000});
 assert.equal(await f.service.tick(),null);assert.equal(f.files.has(RECEIPT),false);
 assert.equal((await f.service.tick()).status,'saved');
});
test('an unusable save is reported as failed, not saved',async t=>{
 const f=fixture(t,{save:''});f.request({id:'a',expiresAt:Date.now()+30000});
 assert.equal((await f.service.tick()).status,'failed');assert.throws(()=>saveBytes({binary:true,save:'\u0100'}));
});
test('rotation keeps recent and checkpoint saves and never touches files it did not describe',t=>{
 const {directory}=fixture(t);
 const add=(name,meta)=>{fs.writeFileSync(path.join(directory,name),'x');if(meta)fs.writeFileSync(path.join(directory,name+'.meta.json'),JSON.stringify(meta));};
 for(let i=0;i<5;i++)add(`bitburner-${i}.json.gz`,{at:1e12+i,checkpoint:i===0});
 add('bitburner-mine.json.gz');add('notes.txt');
 assert.deepEqual(rotateBackups(directory,{recent:2,daily:0,weekly:0,checkpoints:1}),{kept:3,removed:2});
 assert.deepEqual(fs.readdirSync(directory).filter(n=>!n.endsWith('.meta.json')).sort(),['bitburner-0.json.gz','bitburner-3.json.gz','bitburner-4.json.gz','bitburner-mine.json.gz','notes.txt']);
});
test('BB_BACKUP_DIR overrides the bb-api folder',()=>{
 assert.equal(backupDirectory({BB_BACKUP_DIR:'some/dir'}),path.resolve('some/dir'));
 assert.equal(backupDirectory({BB_API_DIR:'api'}),path.resolve('api/save-backups'));
});
