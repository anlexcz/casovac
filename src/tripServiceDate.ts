import {absoluteTimestamp,datesMatchingStart,gtfsSeconds,validServiceDate,serviceAnchor} from './serviceClock.ts';
import {path} from './featureUtils.ts';
import type {Feature} from './featureUtils.ts';
import {pidStatic} from './pidStatic.ts';
import type {PidStaticEngine} from './pidStatic.ts';

export const scheduledTripStart=(feature:Feature|null):number|null=>
 absoluteTimestamp(path(feature,'properties.trip.start_timestamp'));
/** Only an absolute live start plus the exact GTFS trip/route and first
 * scheduled time proves a service day. A date printed in trip_id is not proof.
 */
export type TripDateResolution={date:string;reason:'matched'|'unavailable'|'ambiguous'|'no-match'};
export async function inspectStaticTripDate(tripId:string,line:string,start:number|null,
 engine:Pick<PidStaticEngine,'getManifest'|'getTripResolved'|'getRoutes'>=pidStatic
):Promise<TripDateResolution>{
 if(!tripId||!line||start===null)return {date:'',reason:'unavailable'};
 const [manifest,routes]=await Promise.all([engine.getManifest(),engine.getRoutes()]);
 const days=Object.entries(manifest.days).filter(([date,info])=>validServiceDate(date)&&info.available&&
  serviceAnchor(date)!<=start);
 const matches=await Promise.all(days.map(async ([date])=>{
  try{
   const trip=await engine.getTripResolved(tripId,date);
   if(!trip||trip.id!==tripId||trip.date!==date||routes[trip.routeId]?.[0]!==line)return '';
   const first=trip.stopTimes[0];
   return first&&first[1]<=first[2]&&datesMatchingStart(start,[first[1],first[2]]).includes(date)?date:'';
  }catch{return null;}
 }));
 const found=matches.filter((date):date is string=>!!date);
 if(found.length>1)return {date:'',reason:'ambiguous'};
 if(matches.includes(null))return {date:'',reason:'unavailable'};
 return found.length===1?{date:found[0],reason:'matched'}:{date:'',reason:'no-match'};
}
export function resolveOnlineTripDate(start:number|null,first:{arrival:string;departure:string}|undefined):string{
 if(start===null||!first)return '';
 const times=[gtfsSeconds(first.arrival),gtfsSeconds(first.departure)].filter((x):x is number=>x!==null);
 const matches=datesMatchingStart(start,times);
 return matches.length===1?matches[0]:'';
}
/** A dated identity cannot inherit LIVE telemetry from a reused trip ID.
 * Require the absolute start to match one of its first scheduled instants. */
export function matchesScheduledStart(feature:Feature,instants?:number[]):boolean{
 if(instants===undefined)return true; // legacy undated callers
 const start=scheduledTripStart(feature);
 return start!==null&&instants.some(instant=>Math.abs(instant-start)<1000);
}
