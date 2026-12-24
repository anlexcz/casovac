import test from 'node:test';
import assert from 'node:assert/strict';
import {GolemioCoordinator} from '../src/golemioClient.ts';
test('pause cancels active and queued requests, resumes without replay',async()=>{
 let calls=0;
 const c=new GolemioCoordinator({spacingMs:0,fetcher:async()=>{calls++;if(calls===1)return new Promise(()=>{});return new Response('{}');}});
 const url='https://api.golemio.cz/v2/vehiclepositions';
 const a=c.request(url,'token',0);
 const b=c.request(url+'?limit=1','token',0);
 const rejected=Promise.all([assert.rejects(a,{name:'AbortError'}),assert.rejects(b,{name:'AbortError'})]);
 await new Promise(r=>setTimeout(r,5));
 c.setPaused(true);
 await rejected;
 await assert.rejects(c.request(url,'token',0),{name:'AbortError'});
 assert.equal(calls,1);
 c.setPaused(false);
 await c.request(url,'token',0);
 assert.equal(calls,2);
});
