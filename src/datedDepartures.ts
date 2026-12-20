/** Daily PID departure indexes may overlap in civil time (24+ hours).
 * Query the available indexes and compare every event on ONE elapsed axis.
 * Keep its native date/time for detail lookup and LIVE identity.
 */
import type {PidDeparture,PidStaticEngine} from './pidStatic.ts';
import {serviceAnchor,serviceInstant,serviceSeconds,validServiceDate} from './serviceClock.ts';
export type DatedDeparture=PidDeparture&{referenceSeconds:number};
export const datedTripKey=(id:string,date?:string):string=>date?JSON.stringify([date,id]):id;
export function alignServiceSeconds(targetDate:string,sourceDate:string,seconds:number):number|null{
 const instant=serviceInstant(sourceDate,seconds);
 return instant===null?null:serviceSeconds(targetDate,instant);
}
type Source=Pick<PidStaticEngine,'getDepartures'>&Partial<Pick<PidStaticEngine,'getManifest'>>;
export async function departuresInWindow(args:{
 source:Source;stopIds:string[];date:string;seconds:number;before:number;after:number;
}):Promise<DatedDeparture[]>{
 const {source,date,seconds,before,after}=args;
 const end=serviceInstant(date,seconds);
 if(end===null||!validServiceDate(date))throw Error('Chybí ověřený provozní den nebo čas.');
 // Include earlier service days because their GTFS hours may exceed 24.
 // An index whose anchor is after the complete window cannot contain an event.
 const days=source.getManifest?
  Object.entries((await source.getManifest()).days)
   .filter(([day,info])=>validServiceDate(day)&&info.available&&serviceAnchor(day)!<=end+after*1000)
   .map(([day])=>day):[date];
 if(!days.includes(date))throw Error('Vlastní provozní den není v PID indexu dostupný.');
 const ids=[...new Set(args.stopIds.filter(Boolean))];
 const requests=days.flatMap(day=>ids.map(stopId=>({day,stopId})));
 const indexed=await Promise.all(requests.map(async ({day,stopId})=>{
  const rows=await source.getDepartures(stopId,day);
  return rows.filter(d=>d.date===day&&d.stopId===stopId);
 }));
 const unique=new Map<string,DatedDeparture>();
 for(const d of indexed.flat()){
  const aligned=alignServiceSeconds(date,d.date,d.departureSeconds);
  if(aligned===null||aligned<seconds-before||aligned>seconds+after)continue;
  const key=JSON.stringify([d.date,d.tripId,d.routeId,d.stopId,d.stopSequence,d.departureSeconds]);
  unique.set(key,{...d,referenceSeconds:aligned});
 }
 return [...unique.values()];
}
