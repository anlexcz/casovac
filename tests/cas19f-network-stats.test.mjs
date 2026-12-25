import test from 'node:test';
import assert from 'node:assert/strict';
import {httpCadence,exposureStats,transitionCounts} from '../src/cas19NetworkStats.ts';
const event=(atMs,source='ownVehicle',kind='http',visibility='visible')=>({atMs,source,kind,startContext:{visibility}});
test('actual cadence excludes cache and separates sources',()=>{
 const rows=httpCadence([event(32000),event(0),event(16000),event(8000,'ownVehicle','cache'),event(500,'peer')]);
 assert.deepEqual(rows[0],{source:'ownVehicle',http:3,intervalCount:2,meanIntervalMs:16000,minIntervalMs:16000,maxIntervalMs:16000});
 assert.equal(rows[1].meanIntervalMs,null);
});
test('foreground hourly rate excludes background and cache',()=>{
 assert.deepEqual(exposureStats(1800000,600000,[event(0),event(1),event(2,'peer','http','hidden'),event(3,'peer','cache')]),{activeMs:1800000,backgroundMs:600000,foregroundHttp:2,backgroundHttp:1,httpPerActiveHour:4});
 assert.equal(exposureStats(0,0,[]).httpPerActiveHour,null);
});
test('decision counters distinguish trip retention and chain rejection',()=>{
 const e=(type,outcome)=>({kind:'decision',data:{type,outcome}});
 assert.deepEqual(transitionCounts([e('trip-selection','confirmed'),e('trip-selection','retained'),e('chain-handoff','confirmed'),e('chain-handoff','rejected'),e('trip-selection','unchanged')]),{tripConfirmed:1,tripRetained:1,chainConfirmed:1,chainRejected:1});
});
