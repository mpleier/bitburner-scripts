import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const daemon=readFileSync(new URL('../daemon.js',import.meta.url),'utf8');
const source=JSON.parse(readFileSync(new URL('./fixtures/stock-market-source.json',import.meta.url),'utf8'));

test('stock manipulation map is built from server organizations and stock symbols',()=>{
 const match=daemon.match(/const serverStockSymbols = Object\.fromEntries\(\[([\s\S]*?)\]\);/);
 assert.ok(match,'serverStockSymbols map must be present');
 const actual=Object.fromEntries([...match[1].matchAll(/\["([^"]+)",\s*"([^"]+)"\]/g)].map(([,server,symbol])=>[server,symbol]));
 const expected={};
 for(const [server,organization]of Object.entries(source.servers)){
  const symbol=source.stocks[organization];
  if(!symbol)continue;
  assert.equal(expected[symbol],undefined,'stock symbol '+symbol+' must belong to one server org');
  expected[server]=symbol;
 }
 assert.equal(source.stocks['Watchdog Security'],'WDS');
 assert.equal(Object.values(source.servers).includes('Watchdog Security'),false,'no server maps to Watchdog Security');
 assert.equal(actual['watchdog-security'],undefined);
 assert.equal(actual.fulcrumassets,undefined,'fulcrumassets is Fulcrum Secret Technologies, not the FLCM company server');
 assert.equal(actual.fulcrumtech,'FLCM');
 assert.deepEqual(actual,expected);
 assert.equal(new Set(Object.values(actual)).size,Object.keys(actual).length,'no duplicated symbols');
});
