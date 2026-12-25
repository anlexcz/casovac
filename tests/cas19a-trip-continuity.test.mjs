import test from 'node:test';
import assert from 'node:assert/strict';
import {selectTrip,retainActiveTrip} from '../src/tripSelection.ts';
const now=Date.UTC(2026,11,25,11,42);
const f=(id,state,age,car='9268')=>({properties:{trip:{gtfs:{trip_id:id,route_short_name:'25'},sequence_id:2,vehicle_registration_number:car,start_timestamp:new Date(now+(id==='next'?3600000:-600000)).toISOString()},last_position:{state_position:state,origin_timestamp:new Date(now-age*1000).toISOString()}}});
const pick=xs=>selectTrip(xs,'25','2',now,'9268').feature;
test('stale active trip wins over prepared trip at any age',()=>{
 for(const age of [89,91,181,600]){const old=f('old','on_track',age);assert.equal(pick([old,f('next','before_track',5)]),old);}
});
test('missing active trip retained without refreshing timestamp',()=>{
 const old=f('old','on_track',240),next=f('next','before_track',5);
 const xs=retainActiveTrip([next],old,'25','2',now);
 assert.equal(pick(xs),old);assert.ok(xs.includes(next));
});
test('new active trip and explicit fresh completion release retention',()=>{
 const old=f('old','on_track',240),next=f('next','on_track',5);
 assert.equal(pick(retainActiveTrip([next],old,'25','2',now)),next);
 const ended=f('old','after_track',5),prepared=f('next','before_track',5);
 assert.equal(pick(retainActiveTrip([ended,prepared],old,'25','2',now)),prepared);
});
test('older snapshot cannot replace retained active observation',()=>{
 const old=f('old','at_stop',100),older=f('old','on_track',200);
 assert.equal(pick(retainActiveTrip([older],old,'25','2',now)),old);
});
