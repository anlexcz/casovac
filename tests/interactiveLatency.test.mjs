import test from 'node:test';
import assert from 'node:assert/strict';
import {interactiveLatency,summarize} from '../src/networkAuditModel.ts';
const event=(durationMs,kind='http')=>({at:'2026-12-24T12:00:00Z',atMs:1798113600000,scenario:'test',source:'test',endpoint:'/test',kind,status:200,outcome:'success',durationMs,ttlMs:null});
test('extreme duration is excluded only from interactive latency',()=>{
 const rows=[event(100),event(300),event(2054869),event(null),event(10,'cache')];
 const result=interactiveLatency(rows);
 assert.equal(result.meanDurationMs,200);
 assert.equal(result.p95,300);
 assert.equal(result.excluded,1);
 assert.equal(result.missing,1);
 assert.equal(summarize(rows).http,4);
 assert.equal(summarize(rows).maxDurationMs,2054869);
});
test('threshold and empty sample set',()=>{
 assert.equal(interactiveLatency([event(60000)]).timed,1);
 assert.equal(interactiveLatency([event(60001)]).meanDurationMs,null);
 assert.equal(interactiveLatency([]).p95,null);
});
