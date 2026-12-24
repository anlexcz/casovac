import test from 'node:test';
import assert from 'node:assert/strict';
import {countdownSeconds,serviceInstant,serviceSeconds,pragueDate,validServiceDate,gtfsSeconds,absoluteTimestamp,datesMatchingStart} from '../src/serviceClock.ts';
import {resolveOnlineTripDate,inspectStaticTripDate,scheduledTripStart} from '../src/tripServiceDate.ts';
import {serviceBoardTimeFrom,resolveOwnPlatform} from '../src/resolveNeighbourPlatform.ts';
import {validBlockBoundary} from '../src/blockPair.ts';
const at=Date.parse;
const resolveStaticTripDate=async (...args)=>(await inspectStaticTripDate(...args)).date;
const day='2026-12-19',next='2026-12-20';
test('Prague countdown works even when the device is not in Prague',()=>{
 const now=at('2026-12-20T12:00:00+01:00');
 for(const zone of ['UTC','America/Los_Angeles','Asia/Tokyo','Europe/Prague']){
  const previous=process.env.TZ;
  try{
   process.env.TZ=zone;
   assert.equal(pragueDate(now),next);
   assert.equal(countdownSeconds('12:01:00',now,next),60);
   assert.equal(countdownSeconds('12:01:00',now),60);
  }finally{if(previous===undefined)delete process.env.TZ;else process.env.TZ=previous;}
 }
});
test('countdown ticks across midnight without changing its service date',()=>{
 const now=at('2026-12-19T23:59:50+01:00');
 assert.equal(countdownSeconds('24:01:00',now,day),70);
 assert.equal(countdownSeconds('24:01:00',now+20_000,day),50);
 assert.equal(countdownSeconds('24:01:00',now+80_000,day),-10);
 assert.equal(serviceSeconds(day,now+20_000),86410);
});
test('previous 24:10 and current 00:10 represent the same instant, but distinct dates',()=>{
 const start=at('2026-12-20T00:10:00+01:00');
 assert.deepEqual(datesMatchingStart(start,[87000]),[day]);
 assert.deepEqual(datesMatchingStart(start,[600]),[next]);
 assert.equal(countdownSeconds('24:10:00',start,day),0);
 assert.equal(countdownSeconds('00:10:00',start,next),0);
 assert.equal(countdownSeconds('00:10:00',start,day),null);
 assert.equal(countdownSeconds('24:10:00',start,next),null);
});
test('old trip cannot silently become todays countdown',()=>{
 const now=at('2026-12-20T12:00:00+01:00');
 assert.equal(countdownSeconds('12:01:00',now,day),null);
 assert.equal(countdownSeconds('12:01:00',now,'',false),null);
 assert.equal(countdownSeconds('12:01:00',now,'2026-02-31'),null);
});
test('GTFS spring DST: the elapsed axis remains continuous across skipped wall hour',()=>{
 const d='2026-03-29';
 const before=at('2026-03-29T01:59:59+01:00'),after=at('2026-03-29T03:00:00+02:00');
 assert.equal(serviceSeconds(d,after)-serviceSeconds(d,before),1);
 assert.equal(serviceInstant(d,3*3600),after);
 assert.equal(countdownSeconds('03:00:00',before,d),1);
});
test('GTFS autumn DST: the two repeated 02:30 times remain distinct',()=>{
 const d='2026-10-25';
 const first=at('2026-10-25T02:30:00+02:00'),second=at('2026-10-25T02:30:00+01:00');
 assert.equal(serviceInstant(d,5400),first);
 assert.equal(serviceInstant(d,9000),second);
 assert.equal(serviceSeconds(d,second)-serviceSeconds(d,first),3600);
 assert.equal(countdownSeconds('02:30:00',first,d),3600);
});
test('previous service day is continuous through DST change the following morning',()=>{
 const d='2026-10-24',before=at('2026-10-25T02:59:59+02:00'),after=at('2026-10-25T02:00:00+01:00');
 assert.equal(serviceSeconds(d,after)-serviceSeconds(d,before),1);
 assert.equal(countdownSeconds('27:00:00',before,d),1);
});
test('invalid input and timezone-less timestamp are not date evidence',()=>{
 assert.equal(validServiceDate('2026-02-29'),false);
 assert.equal(gtfsSeconds('25:60:00'),null);
 assert.equal(gtfsSeconds('25:00:60'),null);
 assert.equal(gtfsSeconds('25:10:00'),90600);
 assert.equal(absoluteTimestamp('2026-12-20T00:10:00'),null);
 assert.equal(absoluteTimestamp('2026-02-31T12:00:00Z'),null);
 assert.equal(absoluteTimestamp('2026-12-20T00:10:00+01:00'),at('2026-12-20T00:10:00+01:00'));
 const ms=at('2026-12-20T00:10:00+01:00');
 assert.equal(absoluteTimestamp(String(ms/1000)),ms);
 assert.equal(absoluteTimestamp(ms),ms);
 assert.equal(scheduledTripStart({properties:{last_position:{next_stop:{departure_time:'2026-12-20T00:10:00+01:00'}}}}),null);
});
const fixture=(entries)=>({
 getManifest:async()=>({days:{[day]:{available:true},[next]:{available:true}}}),
 getRoutes:async()=>({L93:['93'],L10:['10']}),
 getTripResolved:async(id,date)=>entries[date]?{id,date,routeId:entries[date].route??'L93',stopTimes:[['A',entries[date].seconds,entries[date].seconds,1,'']]}:null
});
test('static day verified by live absolute start, exact route and exact trip time',async()=>{
 const start=at('2026-12-20T00:10:00+01:00');
 assert.equal(await resolveStaticTripDate('night', '93',start,fixture({[day]:{seconds:87000},[next]:{seconds:87000}})),day);
 assert.equal(await resolveStaticTripDate('night','93',start,fixture({[day]:{seconds:600},[next]:{seconds:600}})),next);
 assert.equal(await resolveStaticTripDate('night','10',start,fixture({[day]:{seconds:87000}})),'');
 assert.equal(await resolveStaticTripDate('night','93',null,fixture({[day]:{seconds:87000}})),'');
});
test('two competing matching dated trips, or no match, do not prove a day',async()=>{
 const start=at('2026-12-20T00:10:00+01:00');
 assert.deepEqual(await inspectStaticTripDate('night','93',start,fixture({[day]:{seconds:87000},[next]:{seconds:600}})),{date:'',reason:'ambiguous'});
 assert.equal(await resolveStaticTripDate('night','93',start,fixture({[day]:{seconds:87060}})),'');
});
test('online fallback corroborates start without a date guessed from trip ID',()=>{
 const start=at('2026-12-20T00:10:00+01:00');
 assert.equal(resolveOnlineTripDate(start,{arrival:'24:10:00',departure:'24:10:00'}),day);
 assert.equal(resolveOnlineTripDate(start,{arrival:'00:10:00',departure:'00:10:00'}),next);
 assert.equal(resolveOnlineTripDate(start,{arrival:'24:11:00',departure:'24:11:00'}),'');
 assert.equal(resolveOnlineTripDate(start,{arrival:'24:10:00',departure:'00:10:00'}),'');
});
test('night line handoff resolves successor day independently, not selection day',async()=>{
 const before=at('2026-12-19T23:55:00+01:00'),after=at('2026-12-20T00:10:00+01:00');
 assert.equal(await resolveStaticTripDate('10-before','10',before,fixture({[day]:{seconds:86100,route:'L10'}})),day);
 assert.equal(await resolveStaticTripDate('93-after','93',after,fixture({[day]:{seconds:87000}})),day);
});
test('dated block boundary does not wrap a 00:xx trip to a second calendar day',()=>{
 const stop=(id,time)=>({id,name:id,arrival:time,departure:time,lat:null,lon:null});
 const a=[stop('A','23:55'),stop('X','24:01')],nextValid=[stop('X','24:03'),stop('B','24:05')],invalid=[stop('X','00:03'),stop('B','00:05')];
 assert.equal(validBlockBoundary(a,nextValid,true),true);
 assert.equal(validBlockBoundary(a,invalid,true),false);
});
test('boarding edge cannot match same trip and clock time from wrong day',()=>{
 const row={trip:{id:'own'},stop:{id:'A'},arrival_timestamp:{scheduled:'2026-12-20T00:10:00+01:00'}};
 assert.equal(resolveOwnPlatform({departures:[row]},'own','24:10',day).id,'A');
 assert.equal(resolveOwnPlatform({departures:[row]},'own','24:10',next).id,'');
});
test('Golemio query uses Prague local time calculated from GTFS DST instant',()=>{
 assert.equal(serviceBoardTimeFrom('2026-03-29','03:30',0),'2026-03-29T03:30:00');
 assert.equal(serviceBoardTimeFrom('2026-10-25','01:30',0),'2026-10-25T02:30:00');
});
test('a failed eligible daily shard does not silently prove a unique static date',async()=>{
 const start=at('2026-12-20T00:10:00+01:00');
 const engine=fixture({[day]:{seconds:87000}});
 const get=engine.getTripResolved;
 engine.getTripResolved=async(id,date)=>{if(date===next)throw Error('offline');return get(id,date);};
 assert.deepEqual(await inspectStaticTripDate('night','93',start,engine),{date:'',reason:'unavailable'});
});
