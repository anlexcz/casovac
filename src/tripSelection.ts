import {path,normalize,vehicleId,selectedTripId,orderOf,routeOf,stateOfFeature} from './featureUtils.ts';
import {scheduledTripStart} from './tripServiceDate.ts';
import {absoluteTimestamp} from './serviceClock.ts';
import {observationTimestamp,observationQuality,freshFeature} from './telemetry.ts';
// A single vehicle may have an ended trip and the next planned trip in one
// includeNotTracking response. Resolve the vehicle first, then the trip.
export type TripFeature={properties?:Record<string,unknown>;geometry?:{coordinates?:unknown}};
const at=path;
export const tripIdOf=(f:TripFeature)=>{const id=selectedTripId(f);return id==='—'?'':id;};
export const vehicleOf=(f:TripFeature)=>{const id=vehicleId(f);return id==='—'?'':id;};
export const orderOfTrip=(f:TripFeature)=>orderOf(f);
export const stateOf=(f:TripFeature)=>stateOfFeature(f)||'unknown';
const number=normalize;
const stamp=absoluteTimestamp;
export const tripStart=(f:TripFeature):number|null=>stamp(
 at(f,'properties.trip.start_timestamp')??at(f,'properties.last_position.next_stop.departure_time'));
export const isBeforeTrip=(f:TripFeature)=>stateOf(f).startsWith('before_track');
export const isAfterTrip=(f:TripFeature)=>stateOf(f).startsWith('after_track');
export const isActiveTrip=(f:TripFeature)=>stateOf(f)==='at_stop'||stateOf(f)==='on_track';
export const terminalTrip=(f:TripFeature|null,now:number)=>!!f&&isBeforeTrip(f)&&
 (tripStart(f)===null||tripStart(f)!<=now+2*3600000&&tripStart(f)!>=now-30*60000);
export type Selection={feature:TripFeature|null;matches:TripFeature[];reason:string;vehicle:string|null;ambiguous:boolean};
export function selectTrip(features:TripFeature[],line:string,order:string,now:number,knownVehicle?:string|null):Selection{
 const matches=features.filter(f=>number(orderOfTrip(f))===number(order)&&(!routeOf(f)||routeOf(f)===line));
 if(!matches.length)return {feature:null,matches,reason:'Pořadí momentálně není v odpovědi Golemia.',vehicle:null,ambiguous:false};
 const vehicles=new Map<string,TripFeature[]>();
 for(const f of matches){const v=vehicleOf(f);if(!v||v==='—')continue;vehicles.set(v,[...(vehicles.get(v)??[]),f]);}
 if(vehicles.size===0)return {feature:null,matches,reason:'Pořadí nemá identifikovatelné vozidlo.',vehicle:null,ambiguous:true};
 let vehicle:string|null=null;
 // The selected operating order takes precedence over a remembered vehicle.
 // A replacement can appear while the old car still has an ended/prepared record.
 const activeVehicles=[...vehicles].filter(([,trips])=>trips.some(f=>isActiveTrip(f)&&freshFeature(f,now)));
 if(activeVehicles.length===1)vehicle=activeVehicles[0][0];
 else if(activeVehicles.length>1){
  // During a vehicle replacement the old and new car can briefly both
  // carry an active state. Resolve only if one has clearly fresher telemetry.
  const observation=(f:TripFeature)=>freshFeature(f,now)?observationTimestamp(f)??0:0;
  const ranked=activeVehicles.map(([id,trips])=>({
   id,time:Math.max(...trips.filter(isActiveTrip).map(observation))
  })).sort((a,b)=>b.time-a.time);
  if(ranked[0].time>now-90000&&ranked[0].time-ranked[1].time>=30000)
   vehicle=ranked[0].id;
  else return {feature:null,matches,reason:'Dva vozy současně hlásí stejné pořadí bez jednoznačně novější polohy.',vehicle:null,ambiguous:true};
 }else if(vehicles.size===1)vehicle=[...vehicles.keys()][0];
 else {
  const lastActive=[...vehicles].filter(([,trips])=>trips.some(isActiveTrip));
  const prepared=[...vehicles].filter(([,trips])=>trips.some(f=>isBeforeTrip(f)&&
   (tripStart(f)===null||tripStart(f)!>=now-30*60000)));
  if(knownVehicle&&lastActive.some(([id])=>id===knownVehicle))vehicle=knownVehicle;
  else if(lastActive.length===1)vehicle=lastActive[0][0];
  else if(prepared.length===1)vehicle=prepared[0][0];
  else if(knownVehicle&&vehicles.has(knownVehicle))vehicle=knownVehicle;
 }
 if(!vehicle)return {feature:null,matches,reason:'Stejné pořadí je přiřazeno více vozům bez jednoznačného aktivního tripu.',vehicle:null,ambiguous:true};
 const owned=vehicles.get(vehicle)!;
 // Prefer an active trip, but never let its ended record hide the prepared trip.
 const active=owned.filter(isActiveTrip);
 const freshActive=active.filter(f=>freshFeature(f,now));
 const future=owned.filter(isBeforeTrip).sort((a,b)=>{
  const ta=tripStart(a),tb=tripStart(b);
  const pa=ta===null?Infinity:ta>=now-30*60000?Math.abs(ta-now):Infinity;
  const pb=tb===null?Infinity:tb>=now-30*60000?Math.abs(tb-now):Infinity;
  return pa-pb;
 });
 const newest=(a:TripFeature,b:TripFeature)=>(observationTimestamp(b)??0)-(observationTimestamp(a)??0)||(tripStart(b)??0)-(tripStart(a)??0);
 const selected=freshActive.sort(newest)[0]??
  active.sort(newest)[0]??
  future.find(f=>tripStart(f)===null||tripStart(f)!>=now-30*60000)??
  owned.filter(isAfterTrip).sort((a,b)=>(tripStart(b)??0)-(tripStart(a)??0))[0]??null;
 return {feature:selected,matches,vehicle,ambiguous:false,reason:selected?
  isBeforeTrip(selected)?'Připravovaný trip stejného vozu.':isActiveTrip(selected)?(observationQuality(observationTimestamp(selected),now)==='fresh'?'Aktivní trip stejného vozu.':'Poslední známý aktivní trip; poloha není čerstvě potvrzena.'):'Poslední ukončený trip stejného vozu.':
  'Nebyl nalezen časově relevantní trip.'};
}

 // Retain a confirmed active identity across missing/older snapshots. A
 // prepared record alone is not evidence that the previous trip has ended.
 export function retainActiveTrip(features:TripFeature[],previous:TripFeature|null,line:string,order:string,now:number):TripFeature[]{
  if(!previous||!isActiveTrip(previous)||routeOf(previous)!==line||number(orderOfTrip(previous))!==number(order))return features;
  const priorTime=observationTimestamp(previous);
  if(priorTime===null)return features;
  const start=scheduledTripStart(previous);
  const same=(f:TripFeature)=>tripIdOf(f)===tripIdOf(previous)&&vehicleOf(f)===vehicleOf(previous)&&routeOf(f)===line&&number(orderOfTrip(f))===number(order)&&scheduledTripStart(f)===start;
  const newer=features.filter(f=>same(f)&&(observationTimestamp(f)??-Infinity)>priorTime);
  if(newer.some(f=>isAfterTrip(f)&&freshFeature(f,now)))return features;
  const proposed=selectTrip(features,line,order,now,vehicleOf(previous));
  if(!proposed.ambiguous&&proposed.feature&&isActiveTrip(proposed.feature)&&freshFeature(proposed.feature,now)&&
   (observationTimestamp(proposed.feature)??-Infinity)>priorTime)return features;
  // Keep unrelated orders, but do not allow ambiguous or stale competing
  // records for this order to displace the retained confirmed identity.
  return [...features.filter(f=>!same(f)&&(!isActiveTrip(f)||number(orderOfTrip(f))!==number(order)||routeOf(f)!==line)),previous];
 }
