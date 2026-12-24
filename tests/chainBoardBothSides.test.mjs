import test from 'node:test';
import assert from 'node:assert/strict';
import {chainBoard,verifyChainSide,selectDatedChainPartner} from '../src/chainStops.ts';
import {inspectStaticBlockLinks,findStaticBlockLinks,resolveStaticFirstBlockLinks} from '../src/staticBlockPair.ts';
import {findVerifiedOnlineBlockLinks} from '../src/blockPair.ts';
import {serviceInstant} from '../src/serviceClock.ts';

const day='2026-12-20';
const clock=sec=>[Math.floor(sec/3600),Math.floor(sec%3600/60),sec%60].map(v=>String(v).padStart(2,'0')).join(':');
const stop=(id,sec,sequence)=>({id,name:id,sequence,arrival:clock(sec),departure:clock(sec),lat:null,lon:null,platformCode:'A',physicalId:id});
const a=[stop('A',85800,1),stop('B',86160,2),stop('X',86400,3)];
const b=[stop('X',86460,1),stop('C',86700,2),stop('Y',87000,3)];
const c=[stop('Y',87060,1),stop('D',87300,2),stop('E',87600,3)];
const route=(line,stops)=>({line,stops});
const tripData=(id,line,stops,serviceDate=day)=>({tripId:id,route:line,serviceDate,stops,loading:false});
const partner=(id,line)=>({tripId:id,line,order:'',vehicle:'',state:'',start:null,lastStop:null,nextStop:null,rawTrip:null,source:'PID GTFS'});
const prevPair={partner:partner('a','5'),role:'second',blockId:'block',firstId:'a',secondId:'b',firstStartSeconds:85800,secondStartSeconds:86460,reason:'Ověřeno'};
const nextPair={partner:partner('c','5'),role:'first',blockId:'block',firstId:'b',secondId:'c',firstStartSeconds:86460,secondStartSeconds:87060,reason:'Ověřeno'};
const middle=tripData('b','6',b),previous=tripData('a','5',a),next=tripData('c','5',c);

test('5 → 6 → 5: both ends of a middle trip are joined and each shared stop is retained exactly once',()=>{
 const board=chainBoard(b,route('5',a),route('5',c),'6');
 assert.deepEqual(board.stops.map(r=>r.stop.id),['A','B','X','C','Y','D','E']);
 assert.equal(board.offset,2);
 assert.deepEqual(board.stops.map(r=>r.localIndex),[-1,-1,0,1,2,-1,-1]);
 assert.deepEqual(board.stops.map(r=>r.index),[0,1,2,3,4,5,6]);
 assert.deepEqual(board.stops.filter(r=>r.changeTo).map(r=>[r.stop.id,r.changeTo]),[['X','6'],['Y','5']]);
 assert.equal(board.stops[board.offset].stop,b[0]);
 assert.equal(board.stops[board.offset+b.length-1].stop,b.at(-1));
 assert.equal(board.stops[5].continuation,true);
});
test('failed predecessor must not hide valid successor or disturb local stop index',()=>{
 const wrong=[a[0],a[1],stop('WRONG',86400,3)];
 const result=chainBoard(b,route('5',wrong),route('5',c),'6');
 assert.equal(result.offset,0);assert.deepEqual(result.stops.map(r=>r.stop.id),['X','C','Y','D','E']);
 assert.equal(result.stops[2].changeTo,'5');
});
test('failed successor must not hide valid predecessor or current trip',()=>{
 const wrong=[stop('WRONG',87060,1),c[1],c[2]];
 const result=chainBoard(b,route('5',a),route('5',wrong),'6');
 assert.deepEqual(result.stops.map(r=>r.stop.id),['A','B','X','C','Y']);assert.equal(result.offset,2);
 assert.equal(result.stops.at(-1).changeTo,undefined);
});
test('a same-line turnaround is not a route change; no fake change note',()=>{
 const result=chainBoard(b,route('6',a),route('6',c),'6');
 assert.deepEqual(result.stops.map(r=>r.stop.id),['X','C','Y']);
 assert.equal(result.offset,0);assert.ok(result.stops.every(r=>!r.changeTo));
});
test('a repeated intermediate stop remains, boundary is only deduplicated once',()=>{
 const repeated=[b[0],stop('C',86500,2),stop('C',86800,3),stop('Y',87000,4)];
 const result=chainBoard(repeated,route('5',a),route('14',c),'6');
 assert.deepEqual(result.stops.map(r=>r.stop.id),['A','B','X','C','C','Y','D','E']);
 assert.deepEqual(result.stops.filter(r=>r.changeTo).map(r=>r.changeTo),['6','14']);
});
test('missing current timetable cannot inherit old neighbours',()=>{
 assert.deepEqual(chainBoard([],route('5',a),route('5',c),'6'),{stops:[],offset:0});
});
test('a 00:01 departure is not wrapped into the same service day after a 24:10 arrival',()=>{
 const dayReset=[stop('Y',60,1),stop('Z',300,2)];
 assert.equal(chainBoard(b,route('5',a),route('5',dayReset),'6').stops.at(-1).stop.id,'Y');
});
test('independent loaded-data gates approve both sides of verified dated block',()=>{
 assert.equal(verifyChainSide(middle,previous,prevPair,'previous','6').ok,true);
 assert.equal(verifyChainSide(middle,next,nextPair,'next','6').ok,true);
});
test('failed or still loading next schedule does not affect the previous gate',()=>{
 assert.equal(verifyChainSide(middle,{...next,loading:true},nextPair,'next','6').ok,false);
 assert.equal(verifyChainSide(middle,previous,prevPair,'previous','6').ok,true);
});
test('same ID and stop but wrong service day must not approve link',()=>{
 assert.equal(verifyChainSide(middle,{...next,serviceDate:'2026-12-21'},nextPair,'next','6').ok,false);
});
test('wrong direction, trip ID, line or cached start cannot approve a link',()=>{
 assert.equal(verifyChainSide(middle,previous,prevPair,'next','6').ok,false);
 assert.equal(verifyChainSide(middle,{...next,tripId:'wrong'},nextPair,'next','6').ok,false);
 assert.equal(verifyChainSide(middle,{...next,route:'10'},nextPair,'next','6').ok,false);
 const shifted=[stop('Y',87120,1),c[1],c[2]];
 assert.equal(verifyChainSide(middle,{...next,stops:shifted},nextPair,'next','6').ok,false);
});
function fixture(trips){
 const data=Object.fromEntries(trips.map(([id,line,block,stops])=>[id,{id,date:day,routeId:'L'+line,blockId:block,
  stopTimes:stops.map(s=>[s.id,gtfs(s.arrival),gtfs(s.departure),s.sequence,'1'])}]));
 const allStops=Object.fromEntries(trips.map(([id,,,stops])=>[id,stops]));
 const routes=Object.fromEntries(trips.map(([,line])=>['L'+line,[line,'','0','','','']]));
 const source={getTrip:async id=>data[id]??null,getTripStops:async id=>allStops[id]??null,
  getRoutes:async()=>routes,getBlockTrips:async block=>Object.values(data).filter(t=>t.blockId===block).map(t=>({
   id:t.id,date:day,routeId:t.routeId,startSeconds:t.stopTimes[0][1]
  }))};
 return {source,data,allStops};
}
const gtfs=value=>value.split(':').reduce((n,v)=>n*60+Number(v),0);

test('current data can keep 5/6 and remove a former 9/10 connection even with shared terminal',async()=>{
 const f=fixture([['a','5','B56',a],['b','6','B56',b],['c','5','B56',c],
  ['nine','9','B9',a],['ten','10','B10',b]]);
 const middleLinks=await inspectStaticBlockLinks('b','6',day,f.source);
 assert.equal(middleLinks.status,'resolved');
 assert.deepEqual([middleLinks.previous.partner.line,middleLinks.next.partner.line],['5','5']);
 const nine=await inspectStaticBlockLinks('nine','9',day,f.source);
 const ten=await inspectStaticBlockLinks('ten','10',day,f.source);
 assert.equal(nine.status,'resolved');assert.equal(ten.status,'resolved');
 assert.equal(nine.next,null);assert.equal(ten.previous,null);
});
test('authoritative negative must not resurrect stale online 9/10 pair',async()=>{
 const f=fixture([['nine','9','B9',a],['ten','10','B10',b]]);let calls=0;
 const result=await resolveStaticFirstBlockLinks(()=>inspectStaticBlockLinks('nine','9',day,f.source),async()=>{
  calls++;return {status:'resolved',previous:null,next:nextPair,reason:'old online'};
 });
 assert.equal(calls,0);assert.equal(result.next,null);
});
test('an available trip without block_id is a confirmed absence, not missing data',async()=>{
 const f=fixture([['nine','9','',a]]);let calls=0;
 const result=await resolveStaticFirstBlockLinks(()=>inspectStaticBlockLinks('nine','9',day,f.source),async()=>{
  calls++;return {status:'resolved',previous:null,next:nextPair,reason:'old'};
 });
 assert.equal(result.status,'resolved');assert.equal(result.next,null);assert.equal(calls,0);
});
test('online fallback is allowed only when daily index is genuinely unavailable',async()=>{
 const f=fixture([]);let calls=0;
 const result=await resolveStaticFirstBlockLinks(()=>inspectStaticBlockLinks('nine','9',day,f.source),async()=>{
  calls++;return {status:'resolved',previous:null,next:nextPair,reason:'online'};
 });
 assert.equal(calls,1);assert.equal(result.next,nextPair);
});
test('a corrupted block index cannot fall through to a less complete online candidate',async()=>{
 const f=fixture([['a','5','B',a],['b','6','B',b]]);
 const original=f.source.getBlockTrips;
 f.source.getBlockTrips=async block=>(await original(block)).map(e=>e.id==='a'?{...e,startSeconds:e.startSeconds+10}:e);
 let calls=0;
 const result=await resolveStaticFirstBlockLinks(()=>inspectStaticBlockLinks('a','5',day,f.source),async()=>{
  calls++;return {status:'resolved',previous:null,next:nextPair,reason:'online'};
 });
 assert.equal(calls,0);assert.equal(result.status,'inconsistent');assert.equal(result.next,null);
});
test('failure while loading one adjacent GTFS trip leaves other side intact',async()=>{
 const f=fixture([['a','5','B',a],['b','6','B',b],['c','5','B',c]]);
 const old=f.source.getTripStops;
 f.source.getTripStops=async id=>{if(id==='a')throw Error('offline shard');return old(id);};
 const result=await findStaticBlockLinks('b','6',day,f.source);
 assert.equal(result.previous,null);assert.equal(result.next.partner.tripId,'c');
});
test('daily block entries may not belong to another service day',async()=>{
 const f=fixture([['a','5','B',a],['b','6','B',b]]);
 const old=f.source.getBlockTrips;
 f.source.getBlockTrips=async block=>(await old(block)).map(e=>e.id==='b'?{...e,date:'2026-12-21'}:e);
 assert.equal((await inspectStaticBlockLinks('a','5',day,f.source)).status,'inconsistent');
});
const detail=(id,line,block,stops)=>({trip_id:id,block_id:block,route:{route_short_name:line},
 stop_times:stops.map(s=>({stop_id:s.id,stop_sequence:s.sequence,arrival_time:s.arrival,departure_time:s.departure,stop:{properties:{stop_name:s.name}}}))});
test('online terminal fallback independently finds both known adjacent sides',()=>{
 const A=detail('a','5','B',a),B=detail('b','6','B',b),C=detail('c','24','B',c);
 const r=findVerifiedOnlineBlockLinks({tripId:'b',line:'6',detail:B},[C,A]);
 assert.equal(r.previous.partner.line,'5');assert.equal(r.next.partner.line,'24');
});
test('online same-line candidate blocks a later cross-route trip instead of skipping it',()=>{
 const A=detail('a','5','B',a),B=detail('b','5','B',b),C=detail('c','24','B',c);
 const r=findVerifiedOnlineBlockLinks({tripId:'a',line:'5',detail:A},[C,B]);
 assert.equal(r.next,null);
});
test('online multiple same-start candidates are refused on that side',()=>{
 const A=detail('a','5','B',a),B=detail('b','6','B',b),C=detail('c','24','B',b);
 assert.equal(findVerifiedOnlineBlockLinks({tripId:'a',line:'5',detail:A},[B,C]).next,null);
});
test('LIVE successor needs exact dated absolute start, line and unambiguous snapshot',()=>{
 const now=serviceInstant(day,86900);
 const candidate={...partner('c','5'),order:'7',state:'before_track',observedAt:now-1000,start:new Date(serviceInstant(day,87060)).toISOString()};
 const snapshot={target:'6/7',relatedLine:'5',error:'',time:now,related:[candidate]};
 assert.equal(selectDatedChainPartner(snapshot,nextPair,next,['6','7'],day,now),candidate);
 assert.equal(selectDatedChainPartner({...snapshot,related:[{...candidate,observedAt:now-91000}]},nextPair,next,['6','7'],day,now),null);
 assert.equal(selectDatedChainPartner({...snapshot,related:[{...candidate,observedAt:undefined}]},nextPair,next,['6','7'],day,now),null);
 assert.equal(selectDatedChainPartner({...snapshot,related:[{...candidate,start:new Date(serviceInstant('2026-12-21',87060)).toISOString()}]},nextPair,next,['6','7'],day,now),null);
 assert.equal(selectDatedChainPartner({...snapshot,time:now-91000},nextPair,next,['6','7'],day,now),null);
 assert.equal(selectDatedChainPartner({...snapshot,related:[candidate,{...candidate,vehicle:'1234'}]},nextPair,next,['6','7'],day,now),null);
 assert.equal(selectDatedChainPartner({...snapshot,target:'6/8'},nextPair,next,['6','7'],day,now),null);
});
