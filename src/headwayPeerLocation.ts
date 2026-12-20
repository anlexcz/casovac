/** Timetable and verified LIVE position of one exact PID GTFS trip.
 * Planned location is intentionally independent of the selected driver's delay.
 */
import {path,stateOfFeature} from './featureUtils.ts';
import type {Feature} from './featureUtils.ts';
import type {PidTripStop} from './pidStatic.ts';

export type PeerLocation={title:string;detail:string};
const timeSeconds=(time:string):number|null=>{
 const match=/^(\d{1,3}):(\d{2})(?::(\d{2}))?$/.exec(time);
 if(!match||Number(match[2])>59||Number(match[3]??0)>59)return null;
 return Number(match[1])*3600+Number(match[2])*60+Number(match[3]??0);
};
import {serviceSeconds} from './serviceClock.ts';
export {serviceSeconds} from './serviceClock.ts';
export function plannedPeerLocation(stops:PidTripStop[]|null,date:string,
 now:number):PeerLocation|null{
 if(!stops?.length)return null;
 const current=serviceSeconds(date,now);
 if(current===null)return null;
 const times=stops.map(stop=>({
  stop,arrival:timeSeconds(stop.arrival),departure:timeSeconds(stop.departure)
 }));
 if(times.some(v=>v.arrival===null||v.departure===null))return null;
 const first=times[0],last=times[times.length-1];
 if(current<first.arrival!)return {title:'Ještě před začátkem jízdy',
  detail:'Podle JŘ začíná v zastávce '+first.stop.name};
 if(current>last.departure!)return {title:'Plánovaná jízda již skončila',
  detail:'Podle JŘ ukončil jízdu v zastávce '+last.stop.name};
 for(let i=0;i<times.length;i++){
  const here=times[i],next=times[i+1];
  if(current>=here.arrival!&&current<=here.departure!)
   return {title:'Podle JŘ: '+here.stop.name,detail:'Plánovaný pobyt v zastávce'};
  if(next&&current>here.departure!&&current<next.arrival!)
   return {title:'Podle JŘ mezi zastávkami',
    detail:here.stop.name+' → '+next.stop.name};
 }
 return {title:'Poloha podle JŘ není jednoznačná',
  detail:'Nedostatečné časové údaje nebo neobvyklé návaznosti'};
}
/** Compact timetable location: show only one named platform, never a corridor.
 * During a journey segment, it is the last scheduled departure platform.
 * Time is evaluated against the peer's service day, not our own delay.
 */
export function plannedPeerStopName(stops:PidTripStop[]|null,date:string,now:number):string|null{
 if(!stops?.length)return null;
 const current=serviceSeconds(date,now);
 if(current===null)return null;
 const times=stops.map(stop=>({
  name:stop.name,arrival:timeSeconds(stop.arrival),
  departure:timeSeconds(stop.departure)
 }));
 if(times.some(stop=>stop.arrival===null||stop.departure===null||
  stop.arrival>stop.departure)||times.some((stop,index)=>index>0&&
   stop.arrival!<times[index-1].departure!))return null;
 if(current<times[0].arrival!)return times[0].name;
 let last=times[0].name;
 for(const stop of times){
  if(current<stop.arrival!)return last;
  if(current<=stop.departure!)return stop.name;
  last=stop.name;
 }
 return last;
}
/** A LIVE location needs an independently confirmed stop from the exact trip.
 * A vehicle on track reports the last passed stop, not the next destination.
 */
export function livePeerStopName(feature:Feature,stops:PidTripStop[]|null):string|null{
 if(!stops?.length)return null;
 const state=stateOfFeature(feature);
 if(state!=='at_stop'&&state!=='on_track')return null;
 const rawSeq=path(feature,'properties.last_position.last_stop.sequence');
 const rawId=path(feature,'properties.last_position.last_stop.id');
 const last=bySequence(stops,rawSeq)??byId(stops,rawId);
 if(last)return last.name;
 // At a stop, Golemio may only identify the current stop as next_stop.
 if(state==='at_stop'){
  const next=bySequence(stops,path(feature,'properties.last_position.next_stop.sequence'))??
   byId(stops,path(feature,'properties.last_position.next_stop.id'));
  return next?.name??null;
 }
 return null;
}
const bySequence=(stops:PidTripStop[],raw:unknown):PidTripStop|null=>{
 const sequence=typeof raw==='number'?raw:typeof raw==='string'&&/^\d+$/.test(raw)?Number(raw):NaN;
 if(!Number.isFinite(sequence))return null;
 return stops.find(stop=>stop.sequence===sequence)??null;
};
const byId=(stops:PidTripStop[],raw:unknown):PidTripStop|null=>{
 if(typeof raw!=='string'||!raw)return null;
 const match=stops.filter(stop=>stop.id===raw);
 return match.length===1?match[0]:null;
};
export function livePeerLocation(feature:Feature,stops:PidTripStop[]|null):PeerLocation|null{
 if(!stops?.length)return null;
 const state=stateOfFeature(feature);
 const last=bySequence(stops,path(feature,'properties.last_position.last_stop.sequence'))??
  byId(stops,path(feature,'properties.last_position.last_stop.id'));
 const next=bySequence(stops,path(feature,'properties.last_position.next_stop.sequence'))??
  byId(stops,path(feature,'properties.last_position.next_stop.id'));
 if(state==='at_stop'){
  const current=last??next;
  return current?{title:'Stojí v zastávce '+current.name,
   detail:next&&next.id!==current.id?'Následuje '+next.name:'Živá poloha podle Golemia'}:null;
 }
 if(state==='on_track'&&next)return {title:'Jede k zastávce '+next.name,
  detail:last?'Poslední zastávka '+last.name:'Živá poloha podle Golemia'};
 return null;
}
