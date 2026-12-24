import type {DepartureBoard} from './stopNeighbourBoard.ts';
import {departureBoardUrl} from './stopNeighbourBoard.ts';
import {absoluteTimestamp,gtfsSeconds,serviceInstant} from './serviceClock.ts';

/** Do not infer a boarding edge from a shared stop name.
 * Use a same-trip, same-scheduled-visit departure from the operator to
 * recover the authoritative GTFS stop_id omitted by trip lookup.
 */
const pragueTime=new Intl.DateTimeFormat('en-GB',{
 timeZone:'Europe/Prague',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'
});
const seconds=gtfsSeconds;
function secondsFromISO(value:string):number|null{
 const date=new Date(value);
 if(!Number.isFinite(date.getTime()))return null;
 const parts=pragueTime.formatToParts(date);
 const get=(type:string)=>Number(parts.find(x=>x.type===type)?.value??0);
 return get('hour')*3600+get('minute')*60+get('second');
}
function sameTime(a:number,b:number){
 return [-86400,0,86400,172800].some(offset=>Math.abs(a-(b+offset))<=90);
}
/** Convert the absolute GTFS instant back to Prague wall-clock for the
 * Golemio timeFrom query, which accepts a local calendar timestamp. */
const pragueDateTime=new Intl.DateTimeFormat('sv-SE',{
 timeZone:'Europe/Prague',year:'numeric',month:'2-digit',day:'2-digit',
 hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'
});
export function serviceBoardTimeFrom(serviceDate:string,scheduled:string,leadMinutes=10):string|null{
 const planned=seconds(scheduled);
 const instant=planned===null?null:serviceInstant(serviceDate,planned);
 return instant===null?null:pragueDateTime.format(new Date(instant-leadMinutes*60000)).replace(' ','T');
}
export function departureBoardNameUrl(name:string,scheduled?:string,serviceDate?:string):string{
 const url=new URL(departureBoardUrl([]));
 url.searchParams.set('names',name);
 const from=scheduled&&serviceDate?serviceBoardTimeFrom(serviceDate,scheduled):null;
 if(from){
  // Target a small interval around the vehicle's OWN scheduled arrival.
  // Previously a broad station name search hit the API's first-100 result
  // cap before our own trip appeared.
  url.searchParams.set('timeFrom',from);
  url.searchParams.set('minutesBefore','0');
  url.searchParams.set('minutesAfter','40');
 }else{
  url.searchParams.set('minutesBefore','30');
  url.searchParams.set('minutesAfter','120');
 }
 return url.toString();
}
export type PlatformResolution={
 id:string;
 platformCode:string;
 matches:number;
 reason:string;
};
export function resolveOwnPlatform(
 board:DepartureBoard,tripId:string,scheduled:string,serviceDate=''
):PlatformResolution{
 const target=seconds(scheduled);
 if(target===null)return {id:'',platformCode:'',matches:0,reason:'Neplatný GTFS čas vlastního spoje'};
 const expected=serviceDate?serviceInstant(serviceDate,target):null;
 const matches=(board.departures??[]).filter(dep=>{
  const iso=dep.arrival_timestamp?.scheduled??dep.departure_timestamp?.scheduled;
  const fromBoard=typeof iso==='string'?secondsFromISO(iso):null;
  const instant=absoluteTimestamp(iso);
  return dep.trip?.id===tripId&&!!dep.stop?.id&&
   (serviceDate?expected!==null&&instant!==null&&Math.abs(instant-expected)<=90000:
    fromBoard!==null&&sameTime(target,fromBoard));
 });
 const ids=[...new Set(matches.map(dep=>dep.stop!.id!))];
 if(ids.length!==1)return {
  id:'',platformCode:'',matches:matches.length,
  reason:ids.length>1?'Nesouhlasí nástupní hrana na více záznamech':
   'Odjezdník neobsahuje vlastní trip ve správném čase'
 };
 const codes=[...new Set(matches.filter(dep=>dep.stop?.id===ids[0]).map(dep=>dep.stop?.platform_code).filter((x):x is string=>!!x))];
 return {id:ids[0],platformCode:codes.length===1?codes[0]:'',matches:matches.length,
  reason:'Přesné ID ověřeno podle vlastního GTFS tripu a času JŘ'};
}
