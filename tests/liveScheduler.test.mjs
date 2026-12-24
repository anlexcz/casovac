import test from 'node:test';
import assert from 'node:assert/strict';
import {LiveScheduler} from '../src/liveScheduler.ts';
test('merges demand and respects shortest cadence',async()=>{
 const batches=[];const s=new LiveScheduler(async b=>{batches.push(b.keys)});
 s.setDemand('own',[{key:'10',period:8,priority:0}]);
 s.setDemand('panel',[{key:'10',period:32,priority:1},{key:'22',period:32,priority:1}]);
 for(let i=0;i<=4;i++)await s.tick(i*8000);
 assert.deepEqual(batches,[['10','22'],['10'],['10'],['10'],['10','22']]);
});
test('bounded priority and deferred work',async()=>{
 const batches=[];const s=new LiveScheduler(async b=>{batches.push(b.keys)},1);
 s.setDemand('a',[{key:'low',period:64,priority:2},{key:'high',period:16,priority:0}]);
 await s.tick(0);await s.tick(8000);
 assert.deepEqual(batches,[['high'],['low']]);
});
test('no overlap or catch-up burst',async()=>{
 let release;let count=0;const s=new LiveScheduler(async()=>{count++;await new Promise(r=>release=r)});
 s.setDemand('a',[{key:'10',period:8,priority:0}]);
 const first=s.tick(0);assert.equal(await s.tick(8000),false);release();await first;
 const next=s.tick(64000);release();await next;
 assert.equal(await s.tick(64001),false);assert.equal(count,2);
});
test('dispose aborts active batch and blocks further work',async()=>{
 let signal,release;const s=new LiveScheduler(async(b,x)=>{signal=x;await new Promise(r=>release=r)});
 s.setDemand('a',[{key:'10',period:8,priority:0}]);
 const p=s.tick(0);s.dispose();assert.equal(signal.aborted,true);release();
 assert.equal(await p,false);assert.equal(await s.tick(8000),false);
});
test('removed demands do not poll',async()=>{
 const s=new LiveScheduler(async()=>{});s.setDemand('a',[{key:'10',period:8,priority:0}]);
 await s.tick(0);s.removeDemand('a');assert.equal(await s.tick(8000),false);
});
