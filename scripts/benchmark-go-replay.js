import {readFileSync,writeFileSync} from 'node:fs';
import bbApi from './bb-api-client.cjs';
import {replaySourceHashes,assertReplaySourcesUnchanged,replayProvenance} from './go-replay-provenance.js';
import {queryGoReplay} from './go-replay-source.js';
try{
 const sources=replaySourceHashes();
 const {validGoReplay}=await import('../go-replay-policy.js');
 const {benchmarkGoReplay,replayArguments}=await import('./go-replay-benchmark-core.js');
 const options=replayArguments(process.argv.slice(2));let corpus;
 if(options.input){const raw=readFileSync(options.input,'utf8');if(raw.length>60000)throw Error('Replay input exceeds 60000 characters');corpus=JSON.parse(raw);}
 else{
  const client=bbApi.createClient();
  await client.assertReady();
  const response=await queryGoReplay(client);
  if(response.state!=='ready')throw Error(response.error||'No current native Go samples yet; retry after normal play records one');
  corpus=response.replay;
 }
 if(!validGoReplay(corpus))throw Error('Invalid native Go replay corpus');
 const result=benchmarkGoReplay(corpus);
 assertReplaySourcesUnchanged(sources,replaySourceHashes());
 const provenance=replayProvenance(corpus,sources);
 if(options.save)writeFileSync(options.save,JSON.stringify(corpus,null,2)+'\n');
 console.log(JSON.stringify({...result,provenance},null,2));
}catch(error){console.error(error.message);process.exitCode=1;}
