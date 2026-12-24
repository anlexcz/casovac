import {routeOf,selectedTripId,vehicleId} from './featureUtils.ts';
import type {Feature} from './featureUtils.ts';
import {observationTimestamp,observationQuality} from './telemetry.ts';
import {scheduledTripStart,matchesScheduledStart} from './tripServiceDate.ts';
import {validServiceDate} from './serviceClock.ts';
export type LivePositionQuery={date:string;tripId:string;line:string;startInstants:number[]};
type Sample={feature:Feature;at:number};
export class LivePositionStore{
 private scope='';
 private generation=0;
 private samples=new Map<string,Sample>();
 private readonly capacity:number;
 constructor(capacity=3000){
  if(!Number.isInteger(capacity)||capacity<1)throw Error('Invalid capacity');
  this.capacity=capacity;
 }
 reset(scope:string):number{
  if(scope!==this.scope){this.scope=scope;this.generation++;this.samples.clear();}
  return this.generation;
 }
 captureGeneration(){return this.generation;}
 clear(){this.scope='';this.generation++;this.samples.clear();}
 ingest(generation:number,features:readonly Feature[],now=Date.now()):number{
  if(generation!==this.generation||!this.scope)return 0;
  let accepted=0;
  for(const feature of features){
   const at=observationTimestamp(feature),start=scheduledTripStart(feature);
   const trip=selectedTripId(feature),line=routeOf(feature),vehicle=vehicleId(feature);
   if(at===null||start===null||trip==='—'||!trip||!line||vehicle==='—'||!vehicle)continue;
   const quality=observationQuality(at,now);
   if(quality!=='fresh'&&quality!=='last-known')continue;
   const key=JSON.stringify([trip,line,start,vehicle]);
   const old=this.samples.get(key);
   if(old&&old.at>=at)continue;
   this.samples.delete(key);this.samples.set(key,{feature,at});accepted++;
  }
  for(const [key,item] of this.samples)if(observationQuality(item.at,now)==='expired')this.samples.delete(key);
  while(this.samples.size>this.capacity)this.samples.delete(this.samples.keys().next().value!);
  return accepted;
 }
 line(line:string,now=Date.now()):Feature[]{
  return [...this.samples.values()].filter(x=>routeOf(x.feature)===line&&
   ['fresh','last-known'].includes(observationQuality(x.at,now))).map(x=>x.feature);
 }
 trip(query:LivePositionQuery,now=Date.now()):Feature[]{
  if(!validServiceDate(query.date)||!query.startInstants.length)return [];
  return this.line(query.line,now).filter(f=>selectedTripId(f)===query.tripId&&matchesScheduledStart(f,query.startInstants));
 }
}
