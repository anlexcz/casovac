import 'fake-indexeddb/auto';
import test from 'node:test';
import assert from 'node:assert/strict';
import {IndexedNetworkAudit} from '../src/networkAuditStore.ts';
import {DETAIL_MS,summarize} from '../src/networkAuditModel.ts';
import {pragueDate} from '../src/serviceClock.ts';
const now=Date.now();
const event=(atMs,kind='http',durationMs=100)=>({atMs,at:new Date(atMs).toISOString(),kind,scenario:'default',source:'golemioClient',endpoint:'golemio/v2/vehiclepositions',outcome:kind==='http'?'success':null,status:kind==='http'?200:null,durationMs,ttlMs:null});
test('details and daily aggregate survive reopening database and concurrent writers without double counting',async()=>{
 const name='audit-reopen-'+now,a=new IndexedNetworkAudit(name),b=new IndexedNetworkAudit(name);
 await Promise.all([a.append(event(now-1)),b.append(event(now-2)),a.append(event(now-3,'cache'))]);
 const read=await new IndexedNetworkAudit(name).read(now);
 assert.equal(read.events.length,3);assert.equal(read.days[0].http,2);assert.equal(read.days[0].cache,1);
 assert.equal(read.days[0].successes,2);
});
test('retention is 24 elapsed hours for detail and 90 Prague calendar days for daily aggregates',async()=>{
 const db=new IndexedNetworkAudit('audit-retention-'+now);
 await db.append(event(now-1000));
 await db.append(event(now-DETAIL_MS-1000));
 await db.append(event(now-91*DETAIL_MS));
 await db.prune(now);
 const read=await db.read(now);
 assert.equal(read.events.length,1);assert.equal(read.days.length,2);
 assert.equal(read.days.find(day=>day.day===pragueDate(now)).http,1);
 assert.ok(!read.days.some(day=>day.day===pragueDate(now-91*DETAIL_MS)));
 assert.equal(await db.clear(),true);
 assert.deepEqual(await db.read(now),{events:[],days:[]});
});
test('percentiles and latency extrema remain exact for recent details',()=>{
 const m=summarize([event(now,'http',10),event(now,'http',20),event(now,'http',100),event(now,'cache',1000)]);
 assert.equal(m.meanDurationMs,43);assert.equal(m.minDurationMs,10);assert.equal(m.maxDurationMs,100);
 assert.equal(m.p50,20);assert.equal(m.p95,100);assert.equal(m.p99,100);
});
