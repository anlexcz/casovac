import test from 'node:test';
import assert from 'node:assert/strict';
import {stableHeadway} from '../src/stableHeadway.ts';
import {headwayIndicator} from '../src/headwayIndicator.ts';
test('outage, one-sided update, delayed response and recovery preserve exact duty gap',()=>{
 const t=1000000,key='own|peer';
 const a=stableHeadway(null,key,{seconds:600,order:'5',ownObservedAt:t,peerObservedAt:t},t,t);
 const stale=stableHeadway(a.snapshot,key,null,null,t+181000);
 assert.equal(stale.seconds,600);
 assert.equal(headwayIndicator(stale.snapshot.observedAt,t+181000,'terminal-wait').quality,'expired');
 const b=stableHeadway(stale.snapshot,key,{seconds:650,order:'5',ownObservedAt:t+182000,peerObservedAt:t},t,t+182000);
 assert.equal(b.seconds,650);
 const delayed=stableHeadway(b.snapshot,key,{seconds:500,order:'5',ownObservedAt:t+1000,peerObservedAt:t+1000},t+1000,t+183000);
 assert.equal(delayed.seconds,650);
 const recovered=stableHeadway(delayed.snapshot,key,{seconds:620,order:'5',ownObservedAt:t+184000,peerObservedAt:t+184000},t+184000,t+184000);
 assert.equal(recovered.quality,'live');
 assert.equal(recovered.seconds,620);
 assert.equal(stableHeadway(recovered.snapshot,'different-duty',null,null,t+184000).seconds,null);
});
