import test from 'node:test';
import assert from 'node:assert/strict';
import {alignServiceSeconds,datedTripKey,departuresInWindow} from '../src/datedDepartures.ts';
import {serviceAnchor,serviceInstant} from '../src/serviceClock.ts';
import {findPlannedHeadways} from '../src/plannedHeadways.ts';
import {staticNeighbourBoard} from '../src/staticNeighbourBoard.ts';
import {boardLiveFeature,boardTripKey,parseNeighbourBoard} from '../src/stopNeighbourBoard.ts';
import {findBoardContinuations} from '../src/boardBlockContinuity.ts';
import {DEFAULT_NEIGHBOUR_SETTINGS} from '../src/stopNeighbours.ts';
import {emptyStableNeighbours,reconcileNeighbours} from '../src/stableNeighbours.ts';
import {selectDutyLive} from '../src/peerLiveResolve.ts';
import {attachTripDate,observeService,savedTripDate,serviceFromFeature,unverifiedService,withCurrentRoute} from '../src/trackedService.ts';
import {decodeStoredService,restoreTrackedService,ACTIVE_KEY,ACTIVE_SERVICE_KEY} from '../src/trackingStorage.ts';

const old='2026-12-19',next='2026-12-20';
const clock=s=>[Math.floor(s/3600),Math.floor(s%3600/60),s%60].map(x=>String(x).padStart(2,'0')).join(':');
const trip=(date,id,time,ids=['A','B','C'],blockId='')=>({
 id,date,routeId:'L',serviceId:'S',directionId:'0',headsign:'Směr',blockId,shapeId:'shape',shortName:'',
 stopTimes:ids.map((stop,i)=>[stop,time+i*120,time+i*120,i+1,'1'])
});
const stops=t=>t.stopTimes.map(([id,a,d,sequence])=>({id,name:id,sequence,arrival:clock(a),departure:clock(d),lat:50,lon:14,platformCode:'A',physicalId:id}));
const feature=(id,date,first,car,now,delay=0,origin='12')=>({properties:{
 trip:{gtfs:{trip_id:id,route_short_name:'12'},origin_route_name:origin,sequence_id:1,vehicle_registration_number:car,start_timestamp:new Date(serviceInstant(date,first)).toISOString()},
 last_position:{origin_timestamp:new Date(now).toISOString(),state_position:'on_track',delay:{actual:delay},next_stop:{id:'A',sequence:1}}
}});
function sourceFor(trips,days=[old,next]){
 const byKey=new Map(trips.map(t=>[datedTripKey(t.id,t.date),t]));
 return {
  async getManifest(){return {days:Object.fromEntries(days.map(day=>[day,{available:true}]))};},
  async getRoutes(){return {L:['12','','0','','','']};},
  async getTripResolved(id,date){return byKey.get(datedTripKey(id,date))??null;},
  async getTripStops(id,date){const t=byKey.get(datedTripKey(id,date));return t?stops(t):null;},
  async getDepartures(stopId,date){return trips.filter(t=>t.date===date).flatMap(t=>t.stopTimes.filter(s=>s[0]===stopId).map(s=>({date,stopId,tripId:t.id,routeId:t.routeId,departureSeconds:s[2],stopSequence:s[3]})));},
  async getBlockTrips(block,date){return trips.filter(t=>t.date===date&&t.blockId===block).map(t=>({id:t.id,routeId:t.routeId,startSeconds:t.stopTimes[0][1]}));}
 };
}
const own=trip(old,'mine',87000);
const earlier=trip(next,'mine',540);
const later=trip(next,'later',660);
const s=sourceFor([own,earlier,later]);

test('24:10 own trip: nearest peers come from following GTFS day, including reused trip_id',async()=>{
 const plan=await findPlannedHeadways({tripId:'mine',date:old,referenceStopId:'A',source:s});
 assert.equal(plan.status,'ready');
 assert.deepEqual([plan.ahead.tripId,plan.ahead.serviceDate,plan.ahead.scheduledGap,plan.ahead.departureSeconds],['mine',next,60,540]);
 assert.deepEqual([plan.behind.tripId,plan.behind.serviceDate,plan.behind.scheduledGap],['later',next,60]);
 assert.equal(plan.ahead.startInstants[0],serviceInstant(next,540));
});
test('00:10 own trip: previous GTFS day remains visible',async()=>{
 const src=sourceFor([trip(next,'mine',600),trip(old,'before',86940),trip(old,'after',87060)]);
 const plan=await findPlannedHeadways({tripId:'mine',date:next,referenceStopId:'A',source:src});
 assert.equal(plan.ahead.serviceDate,old);assert.equal(plan.ahead.scheduledGap,60);
 assert.equal(plan.behind.serviceDate,old);assert.equal(plan.behind.scheduledGap,60);
});
test('two equal candidates across day boundary are ambiguous',async()=>{
 const src=sourceFor([own,earlier,trip(old,'tie',86940),later]);
 const plan=await findPlannedHeadways({tripId:'mine',date:old,referenceStopId:'A',source:src});
 assert.equal(plan.ahead,null);assert.match(plan.reason,/nejednoznačná/);
});
test('DST: day anchors are 23 and 25 hours apart, no fixed 86400 shift',async()=>{
 for(const [a,b,hours] of [['2026-03-28','2026-03-29',23],['2026-10-24','2026-10-25',25]]){
  assert.equal(serviceAnchor(b)-serviceAnchor(a),hours*3600000);
  assert.equal(alignServiceSeconds(a,b,600),hours*3600+600);
  const ownTime=hours*3600+600;
  const src=sourceFor([trip(a,'own',ownTime),trip(b,'before',540),trip(b,'after',660)],[a,b]);
  const plan=await findPlannedHeadways({tripId:'own',date:a,referenceStopId:'A',source:src});
  assert.equal(plan.ahead.scheduledGap,60);assert.equal(plan.behind.scheduledGap,60);
  const board=await staticNeighbourBoard('A',a,ownTime,src);
  const peer=board.departures.find(r=>r.trip.id==='after');
  assert.equal(peer.scheduledSeconds,ownTime+60);
  assert.equal(peer.departure_timestamp.scheduled,new Date(serviceInstant(b,660)).toISOString());
 }
});
test('incomplete available daily shard must not imply no departures',async()=>{
 const src={...s,async getDepartures(id,date){if(date===next)throw Error('offline');return s.getDepartures(id,date);}};
 await assert.rejects(departuresInWindow({source:src,date:old,stopIds:['A'],seconds:87000,before:120,after:120}),/offline/);
});
test('static board preserves both native day and aligned absolute reference',async()=>{
 const board=await staticNeighbourBoard('A',old,87000,s);
 const row=board.departures.find(r=>r.trip.id==='mine'&&r.serviceDate===next);
 assert.equal(row.scheduledSeconds,86940);
 assert.equal(row.serviceDepartureSeconds,540);
 assert.equal(boardTripKey(row),datedTripKey('mine',next));
 const now=serviceInstant(old,87000);
 const a=feature('mine',old,87000,'1111',now,0);
 const b=feature('mine',next,540,'2222',now,15);
 assert.equal(boardLiveFeature(row,stops(earlier),[a,b],now),b);
 assert.equal(boardLiveFeature(row,stops(earlier),[a],now),null);
 assert.equal(boardLiveFeature(row,undefined,[b],now),null);
 const result=parseNeighbourBoard({board,stop:stops(own)[0],ownTripId:'mine',ownStops:stops(own),ownIndex:0,ownDelay:0,settings:DEFAULT_NEIGHBOUR_SETTINGS,distance:0,features:[a,b],candidateStops:new Map([[boardTripKey(row),stops(earlier)]]),now,serviceDate:old});
 const peer=result.rows.find(r=>r.tripId==='mine');
 assert.equal(peer.serviceDate,next);assert.equal(peer.delay,15);assert.equal(peer.vehicle,'2222');
 assert.equal(peer.predictedDifference,-45);
});
test('dated block continuation cannot join reused block ID from different days',async()=>{
 const incoming=trip(old,'in',86700,['P','A'],'block');
 const outgoing=trip(next,'out',600,['A','N'],'block');
 const src=sourceFor([incoming,outgoing]);
 const board=await staticNeighbourBoard('A',old,87000,src);
 assert.equal((await findBoardContinuations(board,old,87000,src,'A')).size,0);
});
test('dated block on another day aligns both native events for display',async()=>{
 const incoming=trip(next,'in',420,['P','A'],'block');
 const outgoing=trip(next,'out',600,['A','N'],'block');
 const src=sourceFor([incoming,outgoing]);
 const board=await staticNeighbourBoard('A',old,87000,src);
 const result=await findBoardContinuations(board,old,87000,src,'A');
 const transition=result.get(datedTripKey('out',next));
 assert.equal(transition.serviceDate,next);
 assert.equal(transition.incomingArrivalSeconds,86940);
 assert.equal(transition.outgoingDepartureSeconds,87000);
});
test('dated peer LIVE cannot select same ID from another day',()=>{
 const now=serviceInstant(old,87000);
 const wrong=feature('mine',old,87000,'1111',now);
 const right=feature('mine',next,540,'2222',now);
 const candidates=[{tripId:'mine',line:'12',startInstants:[serviceInstant(next,540)]}];
 assert.equal(selectDutyLive({originalTripId:'mine',candidates,features:[wrong],now}).feature,null);
 assert.equal(selectDutyLive({originalTripId:'mine',candidates,features:[wrong,right],now}).feature,right);
});
test('retained neighbour delay stays scoped to service date',()=>{
 const row={tripId:'same',serviceDate:old,line:'12',order:'1',vehicle:'1111',scheduled:'24:10',scheduledSeconds:87000,delay:35,relative:'before',predictedDifference:-30,previousId:'P',nextId:'N'};
 const previous=reconcileNeighbours(emptyStableNeighbours(),[row],1,true,1000);
 const result=reconcileNeighbours(previous,[{...row,serviceDate:next,order:'?',vehicle:'',delay:null}],2,true,2000);
 const fresh=result.entries.find(e=>e.row.serviceDate===next).row;
 assert.equal(fresh.delay,null);assert.equal(fresh.vehicle,'');assert.equal(fresh.order,'?');
});
test('offline restart preserves only exact corroborated trip date until original expiry',()=>{
 const now=serviceInstant(old,87000);
 const f=feature('mine',old,87000,'1111',now);
 const base=serviceFromFeature(f,next);
 const saved=attachTripDate(base,'mine','12',old,now,stops(own)[0]);
 assert.equal(saved.serviceDate,next);assert.equal(savedTripDate(saved,'mine','12').date,old);
 const raw=JSON.stringify({version:2,expires:now+60000,service:saved});
 const map=new Map([[ACTIVE_KEY,JSON.stringify({line:'12',order:'1',expires:now+60000})],[ACTIVE_SERVICE_KEY,raw]]);
 globalThis.localStorage={getItem:k=>map.get(k)??null,removeItem:k=>map.delete(k)};
 try{
  assert.deepEqual(restoreTrackedService(now+1000),saved);
  assert.equal(restoreTrackedService(now+60000),null);
  assert.equal(decodeStoredService(raw,now+60000),null);
 }finally{delete globalThis.localStorage;}
 assert.equal(savedTripDate(saved,'mine','12',now+86400000),null);
 assert.equal(savedTripDate(observeService(saved,feature('mine',next,540,'1111',now),next,'12','1'),'mine','12'),null);
 assert.equal(savedTripDate(observeService(saved,feature('new',old,87120,'1111',now),next,'12','1'),'new','12'),null);
 assert.equal(withCurrentRoute(saved,'13','1').tripDateEvidence,undefined);
 assert.equal(attachTripDate(base,'mine','12',next,now,stops(own)[0]).tripDateEvidence,undefined);
 const damaged=JSON.stringify({version:2,expires:now+60000,service:{...saved,tripDateEvidence:{...saved.tripDateEvidence,start:now+1e6}}});
 assert.equal(decodeStoredService(damaged,now).tripDateEvidence,undefined);
});
test('exact trip date can be proven without inventing unknown origin route',()=>{
 const now=serviceInstant(old,87000);
 const base=unverifiedService('12','1',next);
 const observed=observeService(base,feature('mine',old,87000,'1111',now,0,null),next,'12','1');
 assert.equal(observed.verified,false);assert.equal(observed.originRoute,'');
 const saved=attachTripDate(observed,'mine','12',old,now,stops(own)[0]);
 assert.equal(savedTripDate(saved,'mine','12').date,old);
});
