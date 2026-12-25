import test from 'node:test';
import assert from 'node:assert/strict';
import {gpsHeadwayDelay} from '../src/gpsHeadwayDelay.ts';
import {stableHeadway} from '../src/stableHeadway.ts';
test('GPS departure evidence requires paired phone, verified day and newer measurement',()=>{
 const t=Date.parse('2026-12-25T13:02:00Z');
 const args={paired:true,manual:false,date:'2026-12-25',scheduled:'14:00:00',confirmedAt:t,now:t,sourceTimestamp:t-1000};
 assert.equal(gpsHeadwayDelay(args)?.seconds,120);
 assert.equal(gpsHeadwayDelay({...args,paired:false}),null);
 assert.equal(gpsHeadwayDelay({...args,manual:true}),null);
 assert.equal(gpsHeadwayDelay({...args,sourceTimestamp:t}),null);
 assert.equal(gpsHeadwayDelay({...args,date:''}),null);
});
test('new own observation updates gap even when peer timestamp is unchanged',()=>{
 const a=stableHeadway(null,'k',{seconds:600,order:'1',ownObservedAt:1000,peerObservedAt:1000},1000,2000);
 const b=stableHeadway(a.snapshot,'k',{seconds:650,order:'1',ownObservedAt:2000,peerObservedAt:1000},1000,2000);
 assert.equal(b.seconds,650);
 assert.equal(b.snapshot.observedAt,1000);
});
