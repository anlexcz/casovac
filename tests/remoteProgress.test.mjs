import test from 'node:test';
import assert from 'node:assert/strict';
import {calculateRemoteProgress,emptyRemoteProgressMemory} from '../src/remoteProgress.ts';

const now=Date.parse('2026-11-06T10:00:50Z');
const stops=[
 {id:'A',name:'A',sequence:1,arrival:'10:00:00',departure:'10:00:00',lat:null,lon:null},
 {id:'B',name:'B',sequence:2,arrival:'10:01:00',departure:'10:01:00',lat:null,lon:null},
 {id:'C',name:'C',sequence:3,arrival:'10:02:00',departure:'10:02:00',lat:null,lon:null}
];
const memory=emptyRemoteProgressMemory;
function run(overrides={},saved=memory()){
 const remote={
  mode:'remote',status:'confirmed',index:0,sourceTimestamp:now-42000,sourceAge:42,apiAge:5,
  vehicleState:'at_stop',previousIndex:0,nextIndex:1,reason:'at stop',
  ...overrides.remote
 };
 return calculateRemoteProgress({
  tripId:'test',stops,vehicle:null,now,terminalWaiting:false,...overrides,remote
 },saved);
}
test('predicts departure on a short segment from aged at_stop observation',()=>{
 const result=run();
 assert.equal(result.index,1);
 assert.equal(result.predicted,true);
 assert.equal(result.threshold,36);
});
test('does not leave a stop before sufficient observation age',()=>{
 const result=run({remote:{sourceTimestamp:now-20000,sourceAge:20}});
 assert.equal(result.index,0);
 assert.equal(result.predicted,false);
});
test('does not predict from stale or off-route observations',()=>{
 for(const remote of [{apiAge:60},{sourceAge:120,sourceTimestamp:now-120000},{status:'off-route'},{status:'stale'}]){
  const result=run({remote});
  assert.equal(result.predicted,false);
  assert.equal(result.index,0);
 }
});
test('never advances while waiting at a terminal',()=>{
 const result=run({terminalWaiting:true});
 assert.equal(result.index,0);
 assert.equal(result.predicted,false);
});
test('requires the reported following stop to be the direct successor',()=>{
 const result=run({remote:{nextIndex:2}});
 assert.equal(result.index,0);
 assert.equal(result.predicted,false);
});
test('newer confirmed at_stop immediately corrects a prior prediction',()=>{
 const saved=memory();
 const predicted=run({},saved);
 assert.equal(predicted.index,1);
 assert.equal(predicted.confirmedIndex,0);
 const second=run({remote:{sourceTimestamp:now-20000,sourceAge:20}},saved);
 assert.equal(second.index,0);
 assert.equal(second.confirmedIndex,0);
 assert.equal(second.predicted,false);
 assert.equal(second.confidence,'confirmed');
});
test('same cached at_stop never turns an existing prediction into a confirmed departure',()=>{
 const saved=memory();
 run({},saved);
 const same=run({},saved);
 assert.equal(same.index,1);
 assert.equal(same.confirmedIndex,0);
 assert.equal(same.predicted,true);
 assert.equal(same.confidence,'predicted');
});
test('an older at_stop cannot cancel a prediction from a newer observation',()=>{
 const saved=memory();
 run({},saved);
 const older=run({remote:{sourceTimestamp:now-50000,sourceAge:50}},saved);
 assert.equal(older.index,1);
 assert.equal(older.predicted,true);
 assert.equal(older.confirmedIndex,0);
});
test('an older or equal-timestamp on_track cannot promote a prediction',()=>{
 for(const sourceTimestamp of [now-50000,now-42000]){
  const saved=memory();
  run({},saved);
  const result=run({remote:{sourceTimestamp,sourceAge:(now-sourceTimestamp)/1000,
   vehicleState:'on_track',index:1,previousIndex:0,nextIndex:1}},saved);
  assert.equal(result.index,1);
  assert.equal(result.confirmedIndex,0);
  assert.equal(result.predicted,true);
 }
});
test('newer verified on_track resolves a prediction without advancing twice',()=>{
 const saved=memory();
 run({},saved);
 const successor={sourceTimestamp:now-10000,sourceAge:10,vehicleState:'on_track',
  index:1,previousIndex:0,nextIndex:1};
 const confirmed=run({remote:successor},saved);
 assert.equal(confirmed.index,1);
 assert.equal(confirmed.confirmedIndex,1);
 assert.equal(confirmed.predicted,false);
 assert.equal(confirmed.confidence,'confirmed');
 assert.equal(run({remote:successor},saved).index,1);
});
test('older at_stop after confirmed departure cannot roll back confirmed progress',()=>{
 const saved=memory();
 run({remote:{sourceTimestamp:now-10000,sourceAge:10,vehicleState:'on_track',
  index:1,previousIndex:0,nextIndex:1}},saved);
 const old=run({},saved);
 assert.equal(old.index,1);
 assert.equal(old.confirmedIndex,1);
 assert.equal(old.predicted,false);
 assert.equal(old.confidence,'retained');
});
test('newer but unverified data cannot cancel or confirm a prediction',()=>{
 for(const remote of [{status:'estimated'},{status:'off-route'},{status:'stale'},
   {sourceTimestamp:null,sourceAge:null},{apiAge:60},{previousIndex:null},
   {sourceTimestamp:now+20000,sourceAge:0}]){
  const saved=memory();
  run({},saved);
  const result=run({remote:{sourceTimestamp:now-10000,sourceAge:10,...remote}},saved);
  assert.equal(result.index,1);
  assert.equal(result.predicted,true);
  assert.equal(result.confirmedIndex,0);
 }
});
test('after fresh contradiction the prediction can rearm only as the newer observation ages',()=>{
 const saved=memory();
 run({},saved);
 const timestamp=now-5000;
 assert.equal(run({remote:{sourceTimestamp:timestamp,sourceAge:5}},saved).index,0);
 const later=run({now:timestamp+37000,remote:{sourceTimestamp:timestamp,sourceAge:37}},saved);
 assert.equal(later.index,1);
 assert.equal(later.predicted,true);
});
test('delayed newer contradictory observation cannot immediately re-predict from itself',()=>{
 const saved=memory();
 run({},saved);
 const timestamp=now-38000;
 const corrected=run({remote:{sourceTimestamp:timestamp,sourceAge:38}},saved);
 assert.equal(corrected.index,0);
 assert.equal(corrected.predicted,false);
 const same=run({now:now+1000,remote:{sourceTimestamp:timestamp,sourceAge:39}},saved);
 assert.equal(same.index,0);
 assert.equal(same.predicted,false);
});
test('newer verified at_stop at the predicted stop confirms it, can later predict next stop',()=>{
 const saved=memory();
 run({},saved);
 const timestamp=now-5000;
 const next={index:1,previousIndex:1,nextIndex:2,sourceTimestamp:timestamp,sourceAge:5};
 const corrected=run({remote:next},saved);
 assert.equal(corrected.index,1);
 assert.equal(corrected.confirmedIndex,1);
 assert.equal(corrected.predicted,false);
 const later=run({now:timestamp+37000,remote:{...next,sourceAge:37}},saved);
 assert.equal(later.index,2);
 assert.equal(later.confirmedIndex,1);
 assert.equal(later.predicted,true);
});
test('missing position keeps the prediction in memory without displaying a fake confirmed stop',()=>{
 const saved=memory();
 run({},saved);
 const missing=run({remote:{index:null,status:'unknown',sourceTimestamp:null,sourceAge:null}},saved);
 assert.equal(missing.index,null);
 assert.equal(missing.confidence,'unknown');
 const back=run({},saved);
 assert.equal(back.index,1);
 assert.equal(back.predicted,true);
});
test('a geometry-only estimate does not become a confirmed timeline',()=>{
 const saved=memory();
 const estimate=run({remote:{status:'estimated',index:1,previousIndex:null}},saved);
 assert.equal(estimate.index,1);
 assert.equal(estimate.confirmedIndex,null);
 assert.equal(estimate.confidence,'estimated');
 const trueStop=run({remote:{sourceTimestamp:now-10000,sourceAge:10}},saved);
 assert.equal(trueStop.index,0);
 assert.equal(trueStop.confirmedIndex,0);
});
test('resets monotonic estimate when the trip changes',()=>{
 const saved=memory();
 run({},saved);
 const next=calculateRemoteProgress({
  tripId:'different',stops,vehicle:null,now,terminalWaiting:false,
  remote:{mode:'remote',status:'confirmed',index:0,sourceTimestamp:now-10000,
   sourceAge:10,apiAge:5,vehicleState:'at_stop',previousIndex:0,nextIndex:1,reason:'at stop'}
 },saved);
 assert.equal(next.index,0);
 assert.equal(next.confirmedIndex,0);
 assert.equal(next.predicted,false);
 assert.equal(saved.tripId,'different');
});

test('preserves the 36/40/45-second prediction thresholds across segment durations',()=>{
 for(const [departure,threshold] of [['10:01:00',36],['10:01:45',40],['10:03:00',45]]){
  const segment=[stops[0],{...stops[1],arrival:departure,departure},stops[2]];
  for(const [elapsed,predicted] of [[threshold-1,false],[threshold,true]]){
   const result=run({stops:segment,remote:{sourceAge:elapsed,sourceTimestamp:now-elapsed*1000}});
   assert.equal(result.threshold,threshold);
   assert.equal(result.predicted,predicted);
  }
 }
});
test('a retained prediction stays marked as such when telemetry later becomes stale',()=>{
 const saved=memory();
 run({},saved);
 const stale=run({now:now+120000,remote:{status:'stale',sourceAge:162}},saved);
 assert.equal(stale.index,1);
 assert.equal(stale.predicted,true);
 assert.equal(stale.confirmedIndex,0);
});

test('overnight GTFS departure respects verified Prague service day and delay',()=>{
 const night=[{...stops[0],arrival:'24:00:00',departure:'24:00:00'},{...stops[1],arrival:'24:01:00',departure:'24:01:00'}];
 const t=Date.parse('2026-11-06T23:00:50Z');
 const vehicle={properties:{last_position:{delay:{actual:60}}}};
 const result=run({stops:night,now:t,serviceDate:'2026-11-06',vehicle,remote:{sourceTimestamp:t-42000,sourceAge:42}});
 assert.equal(result.predicted,false);assert.equal(result.threshold,36);
});
