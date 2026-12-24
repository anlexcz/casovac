import test from 'node:test';
import assert from 'node:assert/strict';
import {trackingPresentation} from '../src/trackingPresentation.ts';
const now=Date.parse('2026-12-22T08:00:00Z');
const input={now,sourceTimestamp:now-8000,lastFetch:now-4000,error:'',loading:false,hasVehicle:true,hasStop:true,manual:false,onboard:false,confidence:'confirmed',dateVerified:true};
test('fresh confirmation and transport freshness are not interchangeable',()=>{
 assert.equal(trackingPresentation(input).kind,'live');
 assert.equal(trackingPresentation({...input,sourceTimestamp:now-95000}).kind,'last-known');
 assert.equal(trackingPresentation({...input,error:'offline'}).kind,'estimated');
 assert.equal(trackingPresentation({...input,sourceTimestamp:null}).kind,'schedule');
});
test('one-minute outage preserves context but does not signal confirmed LIVE',()=>{
 const r=trackingPresentation({...input,error:'offline',lastFetch:now-61000,sourceTimestamp:now-65000});
 assert.equal(r.kind,'estimated');assert.equal(r.neutralClock,true);assert.equal(r.connection,'Chyba spojení');
});
test('ten-minute old position becomes explicitly JŘ, not live even with renewed HTTP',()=>{
 const r=trackingPresentation({...input,sourceTimestamp:now-600000,lastFetch:now-1000});
 assert.equal(r.kind,'schedule');assert.equal(r.neutralClock,true);assert.match(r.detail,/není aktuální polohou/);
});
test('estimates, manual correction, GPS and unavailable states are explicit',()=>{
 assert.equal(trackingPresentation({...input,confidence:'predicted'}).kind,'estimated');
 assert.equal(trackingPresentation({...input,manual:true}).kind,'manual');
 assert.equal(trackingPresentation({...input,onboard:true,sourceTimestamp:now-200000}).label,'GPS · odhad');
 assert.equal(trackingPresentation({...input,hasStop:false,hasVehicle:false}).kind,'unavailable');
 assert.equal(trackingPresentation({...input,hasStop:false,hasVehicle:false,loading:true}).kind,'loading');
 assert.equal(trackingPresentation({...input,dateVerified:false}).neutralClock,true);
});

test('neutral countdown descriptions do not promise a displayed countdown',()=>{for(const override of [{manual:true},{sourceTimestamp:now-100000},{sourceTimestamp:now-200000}]){const result=trackingPresentation({...input,...override});assert.equal(result.neutralClock,true);assert.match(result.detail,/odpočet skryt/);}});
