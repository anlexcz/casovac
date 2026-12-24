import test from 'node:test';
import assert from 'node:assert/strict';
import {GolemioCoordinator} from '../src/golemioClient.ts';
test('cached caller joins pending forced refresh',async()=>{
 let calls=0;
 const c=new GolemioCoordinator({spacingMs:0,fetcher:async()=>new Response(JSON.stringify({n:++calls}))});
 const url='https://api.golemio.cz/v2/vehiclepositions';
 assert.deepEqual(await c.request(url,'token',8000),{n:1});
 const a=c.request(url,'token',0);
 const b=c.request(url,'token',8000);
 assert.deepEqual(await Promise.all([a,b]),[{n:2},{n:2}]);
 assert.equal(calls,2);
});
