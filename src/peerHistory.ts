import {observationTimestamp,FUTURE_TOLERANCE_MS} from './telemetry.ts';
import {vehicleId,selectedTripId} from './featureUtils.ts';
import type {Feature} from './featureUtils.ts';

/** Only resolved peer observations enter this history. Age never changes the
 * original measurement timestamp; consumers must classify quality separately. */
export class PeerHistory {
 private readonly values=new Map<string,{feature:Feature;timestamp:number}>();
 observe(key:string,feature:Feature,now:number):boolean{
  const timestamp=observationTimestamp(feature);
  if(!key||timestamp===null||timestamp>now+FUTURE_TOLERANCE_MS||
   vehicleId(feature)==='—'||selectedTripId(feature)==='—')return false;
  const previous=this.values.get(key);
  if(previous&&timestamp<=previous.timestamp)return false;
  this.values.delete(key);
  this.values.set(key,{feature,timestamp});
  while(this.values.size>60)this.values.delete(this.values.keys().next().value!);
  return true;
 }
 get(key:string):Feature|null{return this.values.get(key)?.feature??null;}
 clear():void{this.values.clear();}
}
