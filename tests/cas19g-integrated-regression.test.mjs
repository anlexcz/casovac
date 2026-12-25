import test from 'node:test';
import assert from 'node:assert/strict';
import {selectTrip,retainActiveTrip} from '../src/tripSelection.ts';
import {observationQuality,observationTimestamp} from '../src/telemetry.ts';
import {emptyTelemetryStats,observeTelemetry,advanceTelemetryStats} from '../src/telemetryStats.ts';
import {PeerNotFoundCache} from '../src/peerNotFoundCache.ts';
import {httpCadence} from '../src/cas19NetworkStats.ts';
const start=Date.UTC(2026,11,25,12);
const feature=(id,state,t,car='9268')=>({properties:{trip:{gtfs:{trip_id:id,route_short_name:'25'},sequence_id:2,vehicle_registration_number:car,start_timestamp:new Date(start+(id==='next'?600000:-600000)).toISOString()},last_position:{state_position:state,origin_timestamp:new Date(t).toISOString()}}});
test('long interstop and outage preserve identity, age and recover on actual next trip',()=>{
 const old=feature('old','on_track',start);
 let stats=observeTelemetry(emptyTelemetryStats(start),'9268',start,start);
 for(const offset of [8000,96000,184000,600000]){
  const now=start+offset;
  const prepared=feature('next','before_track',now);
  const selected=selectTrip(retainActiveTrip([prepared],old,'25','2',now),'25','2',now,'9268').feature;
  assert.equal(selected,old);
  assert.equal(observationTimestamp(selected),start);
  stats=observeTelemetry(stats,'9268',null,now);
 }
 assert.equal(observationQuality(start,start+600000),'expired');
 assert.equal(stats.durations.expired,420000);
 const next=feature('next','on_track',start+608000);
 assert.equal(selectTrip(retainActiveTrip([next],old,'25','2',start+608000),'25','2',start+608000,'9268').feature,next);
 stats=observeTelemetry(stats,'9268',start+608000,start+608000);
 assert.equal(stats.unique,2);
});
test('ambiguous vehicle replacement cannot displace confirmed trip',()=>{
 const now=start+100000,old=feature('old','on_track',start);
 const a=feature('next','on_track',now-1000,'9146'),b=feature('next','on_track',now-2000,'9171');
 assert.equal(selectTrip([a,b],'25','2',now).ambiguous,true);
 assert.equal(selectTrip(retainActiveTrip([a,b],old,'25','2',now),'25','2',now,'9268').feature,old);
});
test('peer 404 suppression does not alter own HTTP cadence and expires after background gap',()=>{
 const cache=new PeerNotFoundCache();cache.record('peer',404,start);
 assert.equal(cache.blocked('peer',start+8000),true);
 assert.equal(cache.blocked('own',start+8000),false);
 const rows=httpCadence([0,16000,32000].map(t=>({kind:'http',source:'ownVehicle',atMs:start+t})));
 assert.equal(rows[0].meanIntervalMs,16000);
 assert.equal(cache.blocked('peer',start+120000),false);
});
