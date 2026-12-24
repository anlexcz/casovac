import type {Stop} from './tripData.ts';
import type {NeighbourResult,NeighbourSettings} from './stopNeighbours.ts';
import type {Feature} from './featureUtils.ts';
import {selectedTripId,vehicleId,orderOf,path,routeOf,stateOfFeature} from './featureUtils.ts';
import {observationTimestamp,freshFeature,observationQuality} from './telemetry.ts';
import {relevantWindows} from './stopNeighbours.ts';
import {joiningCorridor} from './neighbourRouteJoining.ts';
import type {BoardContinuation} from './boardBlockContinuity.ts';
import {absoluteTimestamp,gtfsSeconds,serviceSeconds,serviceInstant,datesMatchingStart} from './serviceClock.ts';
import {alignServiceSeconds,datedTripKey} from './datedDepartures.ts';
import {matchesScheduledStart} from './tripServiceDate.ts';

export type BoardDeparture={
 trip?:{id?:string;is_canceled?:boolean};
 route?:{short_name?:string;type?:number};
 stop?:{id?:string;platform_code?:string};
 arrival_timestamp?:{scheduled?:string|null};
 departure_timestamp?:{scheduled?:string|null};
 delay?:{is_available?:boolean;seconds?:number|null};
 scheduledSeconds?:number;stopSequence?:number;serviceDate?:string;serviceDepartureSeconds?:number;
};
export type DepartureBoard={departures?:BoardDeparture[];physicalStopIds?:string[]};
export const boardTripKey=(d:BoardDeparture)=>datedTripKey(d.trip?.id??'',d.serviceDate);
export const boardIsOwnTrip=(d:BoardDeparture,tripId:string,date:string)=>
 d.trip?.id===tripId&&(!d.serviceDate||d.serviceDate===date);
const pragueParts=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Prague',
 hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
const seconds=gtfsSeconds;
function localSeconds(iso:string):number|null{
 const date=new Date(iso);
 if(!Number.isFinite(date.getTime()))return null;
 const parts=pragueParts.formatToParts(date),get=(type:string)=>Number(parts.find(p=>p.type===type)?.value??0);
 return get('hour')*3600+get('minute')*60+get('second');
}
function alignDay(serviceTime:number,localTime:number):number{
 const choices=[localTime-86400,localTime,localTime+86400,localTime+172800];
 return choices.sort((a,b)=>Math.abs(a-serviceTime)-Math.abs(b-serviceTime))[0];
}
export function departureBoardUrl(ids:string[]):string{
 const url=new URL('https://api.golemio.cz/v2/pid/departureboards');
 for(const id of [...new Set(ids.filter(Boolean))])url.searchParams.append('ids[]',id);
 url.searchParams.set('minutesBefore','20');
 url.searchParams.set('minutesAfter','60');
 url.searchParams.set('order','timetable');
 url.searchParams.set('mode','mixed');
 url.searchParams.set('filter','none');
 url.searchParams.set('limit','200');
 return url.toString();
}
function eventSchedule(row:BoardDeparture,stops:Stop[]|undefined):{date:string;index:number;starts:number[]}|null{
 if(!stops?.length)return null;
 const matches=stops.flatMap((s,i)=>s.id===row.stop?.id&&
  (row.stopSequence===undefined||row.stopSequence===s.sequence)?[i]:[]);
 if(matches.length!==1)return null;
 const index=matches[0],stop=stops[index];
 const times=[seconds(stop.arrival),seconds(stop.departure)].filter((t):t is number=>t!==null);
 let date=row.serviceDate??'';
 if(date){
  if(row.serviceDepartureSeconds===undefined||!times.includes(row.serviceDepartureSeconds))return null;
 }else{
  const instant=absoluteTimestamp(row.arrival_timestamp?.scheduled??row.departure_timestamp?.scheduled);
  if(instant===null)return null;
  const dates=datesMatchingStart(instant,times);
  if(dates.length!==1)return null;
  date=dates[0];
 }
 const starts=[seconds(stops[0].arrival),seconds(stops[0].departure)]
  .filter((t):t is number=>t!==null).map(t=>serviceInstant(date,t)).filter((t):t is number=>t!==null);
 return {date,index,starts};
}
export function boardLiveFeature(row:BoardDeparture,stops:Stop[]|undefined,features:Feature[],now:number,requireDated=false,allowRetained=false):Feature|null{
 const expected=eventSchedule(row,stops);
 // An exact dated departure must never use a same-ID feature from another day.
 if((row.serviceDate||requireDated)&&!expected)return null;
 const matches=features.filter(f=>selectedTripId(f)===row.trip?.id&&routeOf(f)===row.route?.short_name&&
  matchesScheduledStart(f,row.serviceDate||requireDated?expected?.starts:undefined)&&['at_stop','on_track'].includes(stateOfFeature(f))&&
  (freshFeature(f,now)||(allowRetained&&observationQuality(observationTimestamp(f),now)==='last-known')));
 if(!matches.length)return null;
 const latest=Math.max(...matches.map(f=>observationTimestamp(f)!));
 const current=matches.filter(f=>observationTimestamp(f)===latest);
 return new Set(current.map(vehicleId)).size===1?current[0]:null;
}
export function parseNeighbourBoard(args:{
 board:DepartureBoard;stop:Stop;ownTripId:string;ownStops:Stop[];
 ownIndex:number;ownDelay:number|null;ownObservedAt?:number|null;settings:NeighbourSettings;
 distance:number;features:Feature[];candidateStops?:ReadonlyMap<string,Stop[]>;
 continuations?:ReadonlyMap<string,BoardContinuation>;
 now?:number;serviceDate?:string;
}):NeighbourResult{
 const {board,stop,ownTripId,ownStops,ownIndex,ownDelay:rawOwnDelay,ownObservedAt,settings,distance,features,candidateStops,continuations,now=Date.now(),serviceDate=''}=args;
 const ownQuality=observationQuality(ownObservedAt??null,now);
 const ownDelay=ownObservedAt===undefined||ownQuality==='fresh'||ownQuality==='last-known'?rawOwnDelay:null;
 const ownSchedule=stop.arrival||stop.departure,ownTime=seconds(ownSchedule);
 const result:NeighbourResult={rows:[],significant:false,sharedOutgoing:false,stopId:stop.id,ownSchedule,ownDelay,ownObservedAt,serviceDate};
 if(ownTime===null||!stop.id)return result;
 const window=relevantWindows(settings,distance,stop);
 const seen=new Set<string>();
 const ownBlockIds=new Set<string>();
 for(const transition of continuations?.values()??[]){
  if((transition.incomingTripId===ownTripId||transition.outgoingTripId===ownTripId)&&
   (!transition.serviceDate||transition.serviceDate===serviceDate)){
   ownBlockIds.add(datedTripKey(transition.incomingTripId,transition.serviceDate));
   ownBlockIds.add(datedTripKey(transition.outgoingTripId,transition.serviceDate));
  }
 }
 const accepted=new Set(board.physicalStopIds?.includes(stop.id)?board.physicalStopIds:[stop.id]);

 for(const departure of board.departures??[]){
  const id=departure.trip?.id??'';
  const identity=boardTripKey(departure);
  if(!id||boardIsOwnTrip(departure,ownTripId,serviceDate)||ownBlockIds.has(identity)||seen.has(identity)||departure.trip?.is_canceled)continue;
  // Physical boarding edge is authoritative: never blend other directions,
  // other platforms or nearby stops just because their names match.
  if(!departure.stop?.id||!accepted.has(departure.stop.id))continue;
  if(![0,3,11].includes(departure.route?.type??-1))continue;
  const shortName=departure.route?.short_name;
  if(!shortName)continue;
  const plannedISO=departure.arrival_timestamp?.scheduled??departure.departure_timestamp?.scheduled;
  const local=plannedISO?localSeconds(plannedISO):null;
  const planned=typeof departure.scheduledSeconds==='number'&&
   Number.isFinite(departure.scheduledSeconds)?departure.scheduledSeconds:
   serviceDate?(absoluteTimestamp(plannedISO)===null?null:serviceSeconds(serviceDate,absoluteTimestamp(plannedISO)!)):
   local===null?null:alignDay(ownTime,local);
  if(planned===null)continue;
  const stops=candidateStops?.get(identity);
  const event=eventSchedule(departure,stops);
  const feature=boardLiveFeature(departure,stops,features,now,!!serviceDate&&!!plannedISO,true);
  const rawDelay=feature?path(feature,'properties.last_position.delay.actual'):null;
  const liveDelay=typeof rawDelay==='number'&&Number.isFinite(rawDelay)&&Math.abs(rawDelay)<=7200?
   rawDelay:null;
  // Unknown LIVE is a planned approximation, NOT a claim that delay is zero.
  const diff=planned+(liveDelay??0)-(ownTime+(ownDelay??0));
  if(diff < -window.before||diff > window.after)continue;
  if(feature&&freshFeature(feature,now)&&typeof departure.stopSequence==='number'){
   const nextSeq=path(feature,'properties.last_position.next_stop.sequence');
   const next=typeof nextSeq==='number'?nextSeq:typeof nextSeq==='string'&&/^\d+$/.test(nextSeq)?
    Number(nextSeq):null;
   // Do not show an already-passed platform as an approaching conflict.
   if(next!==null&&next>departure.stopSequence)continue;
  }
  const car=feature?vehicleId(feature):'';
  const matches=stops?.map((s,i)=>s.id===departure.stop?.id?i:-1).filter(i=>i>=0)??[];
  const position=event?.index??(matches.length===1?matches[0]:-1);
  const prev=position>=0?stops![position-1]?.id??'':'';
  const peerPrior=position>=0?stops![position-1]:undefined;
  const nativePrior=peerPrior?seconds(peerPrior.arrival||peerPrior.departure):null;
  const priorTime=nativePrior===null?null:serviceDate&&event?alignServiceSeconds(serviceDate,event.date,nativePrior):
   departure.serviceDate?null:nativePrior;
  const next=position>=0?stops![position+1]?.id??'':'';
  // Auto-open only where a DIFFERENT incoming branch joins our corridor
  // and continues on our next segment. A divergence does not qualify.
  if(departure.route?.type===3||departure.route?.type===11){
   // Same verified physical edge: road vehicles can be relevant independently.
   result.significant=true;
   result.sharedOutgoing=true;
  }else if(stops?.length&&departure.stop?.id===stop.id){
   const nativeTime=departure.serviceDepartureSeconds??(event&&stops[event.index]?seconds(stops[event.index].arrival||stops[event.index].departure):planned);
   const direction=joiningCorridor(ownStops,ownIndex,stops,nativeTime??planned,stop.id);
   if(direction.joining)result.significant=true;
   if(direction.joining||direction.reason==='same-incoming')result.sharedOutgoing=true;
  }
  result.rows.push({
   tripId:id,serviceDate:departure.serviceDate,line:shortName,order:feature?String(orderOf(feature)??'?'):'?',
   vehicle:car==='—'?'':car,scheduled:plannedISO?new Date(plannedISO).toLocaleTimeString('cs-CZ',
    {timeZone:'Europe/Prague',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}):
    [Math.floor(planned/3600)%24,Math.floor(planned%3600/60),planned%60].map(v=>String(v).padStart(2,'0')).join(':'),
   scheduledSeconds:planned,delay:liveDelay,observedAt:feature?observationTimestamp(feature):null,
   relative:planned<ownTime?'before':planned>ownTime?'after':'same',
   predictedDifference:diff,previousId:prev,nextId:next,
   previousScheduledSeconds:priorTime
  });
  seen.add(identity);
 }
 // Collapse only when BOTH boundary trip events made it through the actual
 // time/physical-edge filter. A planned block is not by itself a live car ID.
 const present=new Map(result.rows.map(row=>[datedTripKey(row.tripId,row.serviceDate),row]));
 const removed=new Set<string>();
 for(const [outgoingId,link] of continuations??[]){
  const incoming=present.get(datedTripKey(link.incomingTripId,link.serviceDate)),outgoing=present.get(outgoingId);
  if(!incoming||!outgoing)continue;
  removed.add(datedTripKey(link.incomingTripId,link.serviceDate));
  outgoing.transition={fromTripId:incoming.tripId,fromServiceDate:link.serviceDate,fromLine:incoming.line,
   fromOrder:incoming.order,arrivalSeconds:link.incomingArrivalSeconds,
   fromVehicle:incoming.vehicle,fromDelay:incoming.delay,blockId:link.blockId};
  // The vehicle seen arriving may be useful for identification, but it is
  // NOT verified LIVE on the outgoing trip. Do not transfer its delay.
 }
 result.rows=result.rows.filter(row=>!removed.has(datedTripKey(row.tripId,row.serviceDate)));
 result.rows.sort((a,b)=>a.scheduledSeconds-b.scheduledSeconds||
  a.line.localeCompare(b.line,'cs')||a.order.localeCompare(b.order,'cs'));
 return result;
}
