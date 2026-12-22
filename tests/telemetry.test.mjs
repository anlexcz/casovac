import test from 'node:test';
import assert from 'node:assert/strict';
import {observationTimestamp,observationQuality,freshFeature} from '../src/telemetry.ts';
import {decideCoreDuty} from '../src/coreDutySelection.ts';
import {selectTrip} from '../src/tripSelection.ts';
import {serviceFromFeature} from '../src/trackedService.ts';
import {VehicleObservationStore} from '../src/vehicleObservationStore.ts';
const now=Date.parse('2026-12-22T07:00:00Z');
const feature=(stamp,car=9172,line='17',trip='a')=>({properties:{
 trip:{gtfs:{route_short_name:line,trip_id:trip},origin_route_name:'17',sequence_id:32,vehicle_registration_number:car,start_timestamp:'2026-12-22T06:45:00Z'},
 last_position:{state_position:'on_track',origin_timestamp:stamp}
}});
test('normalizes ISO, Unix seconds and Unix milliseconds, including numeric strings',()=>{
 for(const stamp of [new Date(now).toISOString(),now,now/1000,String(now),String(now/1000)])
  assert.equal(observationTimestamp(feature(stamp)),now);
});
test('explicit invalid or timezone-less original timestamp is not replaced by a later alias',()=>{
 const f=feature('2026-12-22T07:00:00');
 f.properties.last_position.timestamp=new Date(now).toISOString();
 assert.equal(observationTimestamp(f),null);
 f.properties.last_position.origin_timestamp=undefined;
 assert.equal(observationTimestamp(f),now);
});
test('fresh/last-known/expired boundaries are consistent and missing timestamps are unknown',()=>{
 for(const [stamp,quality] of [[now-90000,'fresh'],[now-90001,'last-known'],
 [now-180000,'last-known'],[now-180001,'expired'],[now+10000,'fresh'],
 [now+10001,'expired'],[null,'unknown']])assert.equal(observationQuality(stamp,now),quality);
});
test('core handoff accepts Unix telemetry and filters future reports before ranking',()=>{
 const service=serviceFromFeature(feature(now),'2026-12-22');
 const candidate=feature((now-1000)/1000,9172,'24','next');
 const invalid=feature(now+30000,9200,'24','future');
 const result=decideCoreDuty([candidate,invalid],service,now);
 assert.equal(result.candidate?.tripId,'next');
 assert.equal(decideCoreDuty([invalid],service,now).candidate,null);
});
test('single stale selected vehicle remains only last-known, not confirmed active',()=>{
 const f=feature(now-120000);
 const result=selectTrip([f],'17','32',now);
 assert.equal(result.feature,f);
 assert.match(result.reason,/není čerstvě potvrzena/);
 assert.equal(freshFeature(f,now),false);
});
test('fresh report supersedes stale or future active contenders',()=>{
 const fresh=feature(String((now-2000)/1000),9172,'17','current');
 const stale=feature(now-120000,9200,'17','old');
 const future=feature(now+100000,9300,'17','future');
 assert.equal(selectTrip([fresh,stale,future],'17','32',now).feature,fresh);
});
test('retained observations keep original source time despite duplicate response',()=>{
 const store=new VehicleObservationStore(),f=feature(String(now/1000));
 assert.equal(store.observe('2026-12-22',f,now),true);
 assert.equal(store.observe('2026-12-22',f,now+60000),false);
 assert.equal(store.quality('2026-12-22','a',now+90001),'last-known');
 assert.equal(store.get('2026-12-22','a').observedAt,now);
});

test('same car with two conflicting trip IDs at identical measurement time cannot trigger handoff',()=>{
 const service=serviceFromFeature(feature(now),'2026-12-22');
 assert.equal(decideCoreDuty([feature(now,9172,'24','a'),feature(now,9172,'17','b')],service,now).reason,'ambiguous');
});
