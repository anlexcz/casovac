import {normalize,orderOf,path,routeOf,selectedTripId,vehicleId} from './featureUtils.ts';
import type {Feature} from './featureUtils.ts';
import {pragueDate,validServiceDate as validDate,gtfsSeconds,serviceInstant} from './serviceClock.ts';
import {scheduledTripStart} from './tripServiceDate.ts';

/** An operating duty is not a physical tram or an individual GTFS trip.
 * Automatic cross-route discovery is deliberately NOT part of this module.
 */
export type TripDateEvidence={tripId:string;route:string;date:string;start:number;firstSeconds:number};
export type TrackedService={
 serviceDate:string;originRoute:string;sequenceId:string;
 currentRoute:string;currentTripId:string|null;vehicleId:string|null;
 verified:boolean;tripDateEvidence?:TripDateEvidence;
};
const numeric=(v:unknown,max:number):string|null=>{
 const value=String(v??'').trim();
 return new RegExp('^[0-9]{1,'+max+'}$').test(value)?normalize(value):null;
};
// The day of selection is a stable session namespace, not trip GTFS evidence.
export const operatingDate=pragueDate;

/** Only live Golemio trip properties may verify the origin route. */
export function serviceFromFeature(feature:Feature,serviceDate:string):TrackedService|null{
 const currentRoute=numeric(routeOf(feature),3);
 const sequenceId=numeric(orderOf(feature),4);
 const originRoute=numeric(path(feature,'properties.trip.origin_route_name'),3);
 if(!currentRoute||!sequenceId||!originRoute||!validDate(serviceDate))return null;
 const tripId=selectedTripId(feature),vehicle=vehicleId(feature);
 return {serviceDate,originRoute,sequenceId,currentRoute,
  currentTripId:tripId==='—'?null:tripId,
  vehicleId:vehicle==='—'?null:vehicle,verified:true};
}
export function unverifiedService(currentRoute:string,sequenceId:string,serviceDate:string):TrackedService|null{
 const line=numeric(currentRoute,3),order=numeric(sequenceId,4);
 if(!line||!order||!validDate(serviceDate))return null;
 // Unknown is distinct from matching-current. Never invent origin_route_name.
 return {serviceDate,originRoute:'',sequenceId:order,currentRoute:line,
  currentTripId:null,vehicleId:null,verified:false};
}
export const serviceKey=(s:TrackedService):string|null=>
 s.verified&&s.originRoute?s.serviceDate+'|'+s.originRoute+'/'+s.sequenceId:null;
export const matchesCurrent=(service:TrackedService,line:string,order:string)=>
 service.currentRoute===normalize(line)&&service.sequenceId===normalize(order);

/** Preserve the original core identity if new telemetry differs.
 * This prevents corrupting the selected duty after a stale/foreign response.
 * Same-core vehicle replacements and trip advances are legitimate updates.
 */
export function observeService(current:TrackedService|null,feature:Feature,
 serviceDate:string,expectedLine:string,expectedOrder:string):TrackedService|null{
 let incoming=serviceFromFeature(feature,serviceDate);
 // Exact current line/order/trip can establish a date without establishing
 // the independent origin-route identity of the complete duty.
 if(!incoming&&path(feature,'properties.trip.origin_route_name')==null){
  const line=numeric(routeOf(feature),3),order=numeric(orderOf(feature),4);
  if(line!==normalize(expectedLine)||order!==normalize(expectedOrder))return current;
  if(current?.verified){
   if(current.serviceDate!==serviceDate)return current;
   return savedTripDate(current,selectedTripId(feature),line!,scheduledTripStart(feature))
    ?current:clearTripDateEvidence(current);
  }
  const tripId=selectedTripId(feature),car=vehicleId(feature);
  const unknown=unverifiedService(line!,order!,serviceDate);
  if(unknown)incoming={...unknown,currentTripId:tripId==='—'?null:tripId,vehicleId:car==='—'?null:car};
 }
 if(!incoming||incoming.currentRoute!==normalize(expectedLine)||
  incoming.sequenceId!==normalize(expectedOrder))return current;
 if(!current)return incoming;
 if(current.serviceDate!==serviceDate)return current;
 if(current.verified&&serviceKey(current)!==serviceKey(incoming))return current;
 const evidence=savedTripDate(current,incoming.currentTripId??'',incoming.currentRoute,scheduledTripStart(feature));
 return evidence?{...incoming,tripDateEvidence:evidence}:incoming;
}
/** Persist the actual evidence, not a calendar guess. Keep it tied to exactly
 * this duty's current trip/route. The absolute start must corroborate its JŘ. */
function validTripDateEvidence(value:unknown,service:TrackedService):value is TripDateEvidence{
 if(!value||typeof value!=='object')return false;
 const e=value as Partial<TripDateEvidence>;
 if(!e.tripId||e.tripId!==service.currentTripId||e.route!==service.currentRoute||
  !validDate(e.date)||!Number.isSafeInteger(e.start)||!Number.isSafeInteger(e.firstSeconds))return false;
 const instant=serviceInstant(e.date,e.firstSeconds!);
 return instant!==null&&Math.abs(instant-e.start!)<1000;
}
export function attachTripDate(service:TrackedService,tripId:string,route:string,date:string,
 start:number|null,first:{arrival:string;departure:string}|undefined):TrackedService{
 if(start===null||!first)return service;
 for(const firstSeconds of [gtfsSeconds(first.arrival),gtfsSeconds(first.departure)]){
  if(firstSeconds===null)continue;
  const evidence={tripId,route,date,start,firstSeconds};
  if(validTripDateEvidence(evidence,service)){
   if(JSON.stringify(service.tripDateEvidence)===JSON.stringify(evidence))return service;
   return {...service,tripDateEvidence:evidence};
  }
 }
 return service;
}
export function clearTripDateEvidence(service:TrackedService):TrackedService{
 if(!service.tripDateEvidence)return service;
 const {tripDateEvidence:_,...rest}=service;
 return rest;
}
export function savedTripDate(service:TrackedService|null,tripId:string,route:string,start:number|null=null):TripDateEvidence|null{
 const evidence=service?.tripDateEvidence;
 return service&&validTripDateEvidence(evidence,service)&&evidence.tripId===tripId&&evidence.route===route&&
  (start===null||Math.abs(evidence.start-start)<1000)?evidence:null;
}
/** The core identity survives an already-verified GTFS handoff; otherwise
 * retain it only as an unresolved historic observation (never relabel it).
 */
export function withCurrentRoute(service:TrackedService|null,line:string,order:string):TrackedService|null{
 if(!service||normalize(order)!==service.sequenceId)return null;
 const route=numeric(line,3);
 if(!route)return null;
 const {tripDateEvidence:_,...rest}=service;
 return {...rest,currentRoute:route,currentTripId:null,vehicleId:null};
}
export function parseTrackedService(value:unknown):TrackedService|null{
 if(!value||typeof value!=='object')return null;
 const v=value as Record<string,unknown>;
 const date=v.serviceDate,origin=numeric(v.originRoute,3);
 const order=numeric(v.sequenceId,4),route=numeric(v.currentRoute,3);
 if(!validDate(date)||!order||!route)return null;
 if(v.verified===true&&!origin)return null;
 const trip=v.currentTripId,car=v.vehicleId;
 const service:TrackedService={serviceDate:date,originRoute:origin??'',sequenceId:order,currentRoute:route,
  currentTripId:typeof trip==='string'&&trip.length<=160?trip:null,
  vehicleId:typeof car==='string'&&car.length<=32?car:null,verified:v.verified===true&&!!origin};
 if(validTripDateEvidence(v.tripDateEvidence,service))service.tripDateEvidence=v.tripDateEvidence;
 return service;
}
