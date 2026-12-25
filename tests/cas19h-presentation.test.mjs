import test from 'node:test';
import assert from 'node:assert/strict';
import {trackingPresentation} from '../src/trackingPresentation.ts';
const now=Date.UTC(2026,11,25,14);
const args={now,lastFetch:now,error:'',loading:false,hasVehicle:true,hasStop:true,manual:false,onboard:false,confidence:'retained',dateVerified:true};
test('countdown survives telemetry thresholds with known stop',()=>{
 for(const age of [89,90,91,179,180,181,600]){
  for(const onboard of [true,false]){
   assert.equal(trackingPresentation({...args,onboard,sourceTimestamp:now-age*1000}).neutralClock,false);
  }
 }
});
test('unknown stop or unverified service date does not invent countdown',()=>{
 assert.equal(trackingPresentation({...args,sourceTimestamp:now-91000,hasStop:false}).neutralClock,true);
 assert.equal(trackingPresentation({...args,sourceTimestamp:now-91000,dateVerified:false}).neutralClock,true);
});
