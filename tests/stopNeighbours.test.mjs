import test from 'node:test';
import assert from 'node:assert/strict';
import {calculateStopNeighbours,relevantWindows,formatNeighbourDelay,DEFAULT_NEIGHBOUR_SETTINGS} from '../src/stopNeighbours.ts';
const now=Date.parse('2026-11-07T07:05:00+01:00');
const st=(id,clock)=>({id,name:id,sequence:1,arrival:clock,departure:clock,lat:null,lon:null});
const own=[st('A','07:58:00'),st('B','08:03:00'),st('C','08:07:00')];
const feature=(trip,line,order,car,next,delay=0)=>({
 properties:{trip:{gtfs:{trip_id:trip,route_short_name:line},sequence_id:order,vehicle_registration_number:car},
  last_position:{state_position:'on_track',origin_timestamp:new Date(now).toISOString(),
   next_stop:{id:next},delay:{actual:delay}}}
});
const selected=feature('me','17',5,9098,'A',240);
const before=feature('before','3',12,9154,'B',360);
const after=feature('after','7',8,9223,'B',120);
const equal=feature('equal','16',11,9141,'B',240);
const incorrectPlatform=feature('other-platform','21',4,9201,'B2',240);
const schedules=new Map([
 ['before',[st('X','07:55:00'),st('B','08:01:00'),st('Y','08:05:00')]],
 ['after',[st('X','08:01:00'),st('B','08:04:00'),st('Y','08:08:00')]],
 ['equal',[st('X','08:00:00'),st('B','08:03:00'),st('Y','08:08:00')]],
 ['other-platform',[st('X','08:00:00'),st('B2','08:03:00'),st('Y','08:08:00')]]
]);
const run=(peers=[after,equal,before,incorrectPlatform],opts={})=>calculateStopNeighbours({
 ownTripId:'me',ownStops:own,ownIndex:1,ownFeature:selected,candidates:peers,
 candidateStops:schedules,now,settings:{...DEFAULT_NEIGHBOUR_SETTINGS,enabled:true},distance:0,...opts
});
test('schedule determines ordering even when live arrival order differs',()=>{
 const rows=run().rows;
 assert.deepEqual(rows.map(x=>x.tripId),['before','equal','after']);
 assert.deepEqual(rows.map(x=>x.relative),['before','same','after']);
 assert.equal(rows[0].delay,360);
 assert.equal(rows[0].predictedDifference,0);
});
test('one exact stop ID suffices; other platform is excluded',()=>{
 assert.equal(run().rows.some(x=>x.tripId==='other-platform'),false);
});
test('joining or splitting route marks an important platform',()=>{
 assert.equal(run().significant,true);
 const sameStops=[st('A','08:00:00'),st('B','08:02:00'),st('C','08:08:00')];
 assert.equal(run([before],{candidateStops:new Map([['before',sameStops]])}).significant,false);
});
test('legacy custom window cannot include a peer outside 120 seconds',()=>{
 const late=feature('before','3',12,9154,'B',600);
 assert.equal(run([late],{settings:{...DEFAULT_NEIGHBOUR_SETTINGS,window:'manual',beforeMinutes:20,afterMinutes:20}}).rows.length,0);
});
test('fixed expected arrival window includes both boundaries',()=>{
 for(const delay of [240,480])assert.equal(run([feature('before','3',12,9154,'B',delay)]).rows.length,1);
 for(const delay of [239,481])assert.equal(run([feature('before','3',12,9154,'B',delay)]).rows.length,0);
 assert.deepEqual(relevantWindows(DEFAULT_NEIGHBOUR_SETTINGS,5),{before:120,after:120});
});
test('relative time uses unpadded minutes',()=>{
 assert.equal(formatNeighbourDelay(-80),'−1:20');
 assert.equal(formatNeighbourDelay(5),'+0:05');
});
test('vehicle that already passed the platform must be excluded',()=>{
 const passed=feature('before','3',12,9154,'Y',100);
 assert.equal(run([passed]).rows.length,0);
});

test('diverging line after the same incoming stop does not trigger automatic opening',()=>{
 const diverging=[st('A','08:00:00'),st('B','08:02:00'),st('Z','08:08:00')];
 const result=run([before],{candidateStops:new Map([['before',diverging]])});
 assert.equal(result.rows.length,1);
 assert.equal(result.significant,false);
});
test('different incoming branch at one shared platform triggers automatic opening',()=>{
 const arriving=[st('X','07:58:00'),st('B','08:01:00'),st('C','08:07:00')];
 const result=run([before],{candidateStops:new Map([['before',arriving]])});
 assert.equal(result.rows.length,1);
 assert.equal(result.significant,true);
});
