import test from 'node:test';
import assert from 'node:assert/strict';
import {PeerHistory} from '../src/peerHistory.ts';
const now=Date.UTC(2026,11,25,14);
const feature=(age,car='9268')=>({properties:{trip:{gtfs:{trip_id:'trip'},vehicle_registration_number:car},last_position:{origin_timestamp:new Date(now-age*1000).toISOString()}}});
test('retains original sample independently of freshness and missing responses',()=>{
 const h=new PeerHistory(),f=feature(10);
 assert.equal(h.observe('day|trip',f,now),true);
 assert.equal(h.get('day|trip'),f);
 assert.equal(h.observe('day|trip',feature(300),now),false);
 assert.equal(h.observe('day|trip',feature(10),now+300000),false);
 assert.equal(h.get('day|trip'),f);
 assert.equal(h.get('other|trip'),null);
 assert.equal(h.observe('day|trip',feature(0),now),true);
 h.clear();assert.equal(h.get('day|trip'),null);
});
test('rejects future and missing identity; bounds history',()=>{
 const h=new PeerHistory();
 assert.equal(h.observe('a',feature(-20),now),false);
 assert.equal(h.observe('a',feature(0,'—'),now),false);
 for(let i=0;i<61;i++)h.observe(String(i),feature(0),now);
 assert.equal(h.get('0'),null);assert.ok(h.get('60'));
});
