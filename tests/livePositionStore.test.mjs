import test from 'node:test';
import assert from 'node:assert/strict';
import {LivePositionStore} from '../src/livePositionStore.ts';
const now=Date.parse('2026-12-24T12:00:00Z');
const start=now-3600000;
const f=(at=now,vehicle='9146',s=start)=>({properties:{trip:{gtfs:{trip_id:'t',route_short_name:'10'},vehicle_registration_number:vehicle,start_timestamp:new Date(s).toISOString()},last_position:{origin_timestamp:new Date(at).toISOString()}}});
const q={date:'2026-12-24',tripId:'t',line:'10',startInstants:[start]};
test('empty and older responses preserve original measurement',()=>{
 const store=new LivePositionStore(),g=store.reset('a'),original=f();
 assert.equal(store.ingest(g,[original],now),1);
 store.ingest(g,[],now+8000);store.ingest(g,[f(now-1000)],now+8000);
 assert.deepEqual(store.trip(q,now+100000),[original]);
 assert.deepEqual(store.trip(q,now+181000),[]);
});
test('scope change rejects delayed responses',()=>{
 const store=new LivePositionStore(),g=store.reset('a');
 store.ingest(g,[f()],now);const next=store.reset('b');
 assert.equal(store.ingest(g,[f()],now),0);assert.deepEqual(store.line('10',now),[]);
 assert.equal(store.ingest(next,[f()],now),1);
});
test('trip lookup preserves ambiguous vehicles and checks absolute start',()=>{
 const store=new LivePositionStore(),g=store.reset('a');
 store.ingest(g,[f(),f(now,'9321'),f(now,'9999',start-86400000)],now);
 assert.equal(store.trip(q,now).length,2);
 assert.equal(store.trip({...q,startInstants:[]},now).length,0);
});
test('capacity bounded and invalid observations rejected',()=>{
 const store=new LivePositionStore(1),g=store.reset('a');
 assert.equal(store.ingest(g,[f(now+20000),{}],now),0);
 store.ingest(g,[f(),f(now,'9321')],now);
 assert.equal(store.line('10',now).length,1);
});
