import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyTelemetryStats,observeTelemetry,advanceTelemetryStats} from '../src/telemetryStats.ts';
test('new, repeated, older and missing observations remain distinct',()=>{
 let s=emptyTelemetryStats(100000);
 for(const t of [100000,100000,99000,null,120000,150000])s=observeTelemetry(s,'9268',t,Math.max(s.at,t??s.at));
 assert.deepEqual([s.unique,s.repeated,s.older,s.missing],[3,1,1,1]);
 assert.equal(s.intervalCount,2);assert.equal(s.intervalSumMs,50000);assert.equal(s.longestIntervalMs,30000);
});
test('quality time crosses thresholds without new HTTP responses',()=>{
 let s=observeTelemetry(emptyTelemetryStats(100000),'9268',100000,100000);
 s=advanceTelemetryStats(s,300000);
 assert.deepEqual(s.durations,{fresh:90000,'last-known':90000,expired:20000,unknown:0});
});
test('vehicle replacement does not create an artificial interval',()=>{
 let s=observeTelemetry(emptyTelemetryStats(100000),'9268',100000,100000);
 s=observeTelemetry(s,'9146',150000,150000);
 assert.equal(s.unique,2);assert.equal(s.intervalCount,0);
});
