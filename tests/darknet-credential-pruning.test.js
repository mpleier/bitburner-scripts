import test from 'node:test';
import assert from 'node:assert/strict';
import {createDarknetCredentials,decodeCredentials,credentialBundle} from '../darknet-credentials.js';

function network(){
 const hosts=new Map();
 const files=h=>{if(!hosts.has(h))hosts.set(h,new Map());return hosts.get(h);};
 const api=h=>({pid:1,getHostname:()=>h,getResetInfo:()=>({lastNodeReset:10,lastAugReset:500}),
  read:f=>files(h).get(f)||'',
  ls:(host,prefix)=>[...files(host).keys()].filter(f=>f.includes(prefix)).sort(),
  write:async(f,t)=>{files(h).set(f,t);},
  scp:async(f,to,from)=>{if(!files(from).has(f))return false;files(to).set(f,files(from).get(f));return true;},
  rm:f=>files(h).delete(f),sleep:async()=>{},print:()=>{}});
 return {files,api};
}

test('store commit and home merge drop old-reset and blank credentials and keep the newest',async()=>{
 const n=network();
 n.files('home').set(credentialBundle,JSON.stringify({schema:1,version:'v1',entries:[
  ['old','stale',100],['edge','ok-edge',500],['blank','',900],['space','   ',901],['keep','ok',700],
 ]}));
 n.files('home').set('tasks/credentials-report-remote.json',JSON.stringify({schema:1,version:'r1',entries:[
  ['older','from-report',200],['newer','from-report',800],['blank2','',950],
 ]}));
 const store=createDarknetCredentials(n.api('home'));
 const map=await store.refresh();
 assert.deepEqual([...map.keys()].sort(),['edge','keep','newer']);
 const saved=decodeCredentials(n.files('home').get(credentialBundle));
 assert.deepEqual([...saved.keys()].sort(),['edge','keep','newer']);
 assert.equal(saved.get('newer').password,'from-report');
});

test('prefer newest timestamps when merging reports and save drops blank passwords',async()=>{
 const n=network(),store=createDarknetCredentials(n.api('home'));
 await store.save('target','');
 await store.save('target','   ');
 await store.refresh();
 assert.equal(decodeCredentials(n.files('home').get(credentialBundle)).has('target'),false);
 await store.save('target','old');
 // A newer report for the same host wins over the older local timestamp.
 const parsed=JSON.parse(n.files('home').get(credentialBundle));
 parsed.entries=[['target','old',1000]];
 n.files('home').set(credentialBundle,JSON.stringify(parsed));
 n.files('home').set('tasks/credentials-report-newer.json',JSON.stringify({schema:1,version:'r2',entries:[['target','newer',2000]]}));
 const map=await createDarknetCredentials(n.api('home')).refresh();
 assert.equal(map.get('target'),'newer');
 assert.equal(decodeCredentials(n.files('home').get(credentialBundle)).get('target').password,'newer');
});
