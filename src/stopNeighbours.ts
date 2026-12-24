import type {Stop} from './tripData.ts';
import type {Feature} from './featureUtils.ts';
import {path,selectedTripId,vehicleId,routeOf,orderOf,stateOfFeature} from './featureUtils.ts';

export type NeighbourMode='off'|'important'|'all';
export type NeighbourSettings={
 enabled:boolean;mode:NeighbourMode;window:'auto'|'manual';
 beforeMinutes:number;afterMinutes:number;lookahead:number;autoOpenSeconds:number;manualCloseSeconds:number;
 colourOrder:boolean;orderToleranceSeconds:number;orderHysteresisSeconds:number;
};
export const DEFAULT_NEIGHBOUR_SETTINGS:NeighbourSettings={
 enabled:false,mode:'important',window:'auto',beforeMinutes:2,afterMinutes:2,lookahead:4,autoOpenSeconds:90,manualCloseSeconds:60,
 colourOrder:true,orderToleranceSeconds:30,orderHysteresisSeconds:10
};
export type NeighbourRow={
 transition?:{fromTripId:string;fromServiceDate?:string;fromLine:string;fromOrder:string;arrivalSeconds:number;
  fromVehicle:string;fromDelay:number|null;blockId:string};
 tripId:string;serviceDate?:string;line:string;order:string;vehicle:string;
 scheduled:string;scheduledSeconds:number;delay:number|null;observedAt?:number|null;
 relative:'before'|'same'|'after';predictedDifference:number;
 previousId:string;nextId:string;previousScheduledSeconds?:number|null;
};
export type NeighbourResult={rows:NeighbourRow[];significant:boolean;sharedOutgoing?:boolean;stopId:string;ownSchedule:string;ownDelay:number|null;ownObservedAt?:number|null;serviceDate?:string};
const serviceSeconds=(text:string):number|null=>{
 const m=/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(text);
 if(!m||Number(m[2])>59||Number(m[3]??0)>59)return null;
 return Number(m[1])*3600+Number(m[2])*60+Number(m[3]??0);
};
const schedule=(stop:Stop)=>stop.arrival||stop.departure;
const delay=(f:Feature):number|null=>{
 for(const key of ['actual','last_stop_departure','last_stop_arrival']){
  const v=path(f,'properties.last_position.delay.'+key);
  if(typeof v==='number'&&Number.isFinite(v)&&Math.abs(v)<=3600)return v;
 }
 return null;
};
export function dwellSeconds(stop:Pick<Stop,'arrival'|'departure'>):number{
 const arrival=serviceSeconds(stop.arrival),departure=serviceSeconds(stop.departure);
 return arrival===null||departure===null?0:Math.max(0,departure-arrival);
}
export function relevantWindows(settings:NeighbourSettings,distance:number,stop?:Pick<Stop,'arrival'|'departure'>):{before:number;after:number}{
 void settings;
 // The broad search is upstream; the displayed conflict window is symmetric.
 void distance;
 return {before:120,after:120+(stop?dwellSeconds(stop):0)};
}
export function calculateStopNeighbours(args:{
 ownTripId:string;ownStops:Stop[];ownIndex:number;ownFeature:Feature|null;
 candidates:Feature[];candidateStops:ReadonlyMap<string,Stop[]>;
 now:number;settings:NeighbourSettings;distance:number;
}):NeighbourResult{
 const {ownTripId,ownStops,ownIndex,ownFeature,candidates,candidateStops,now,settings,distance}=args;
 const own=ownStops[ownIndex];
 const empty={rows:[],significant:false,stopId:own?.id??'',ownSchedule:own?schedule(own):'',ownDelay:null};
 if(!own?.id||!ownFeature)return empty;
 const ownTime=serviceSeconds(schedule(own)),ownDelay=delay(ownFeature);
 if(ownTime===null||ownDelay===null)return empty;
 const win=relevantWindows(settings,distance,own);
 const rows:NeighbourRow[]=[];
 let incomingBranch=false;
 const ownPrevious=ownStops[ownIndex-1]?.id??'';
 const seen=new Set<string>();
 for(const f of candidates){
  const id=selectedTripId(f),car=vehicleId(f),state=stateOfFeature(f);
  if(id==='—'||id===ownTripId||car===vehicleId(ownFeature)||seen.has(id))continue;
  if(!['on_track','at_stop'].includes(state))continue;
  const stamp=path(f,'properties.last_position.origin_timestamp');
  const measured=typeof stamp==='string'?Date.parse(stamp):NaN;
  if(!Number.isFinite(measured)||Math.abs(now-measured)>90000)continue;
  const peerDelay=delay(f),stops=candidateStops.get(id);
  if(peerDelay===null||!stops?.length)continue;
  // An exact platform ID is required. Name or approximate GPS is insufficient.
  const indices=stops.flatMap((s,i)=>s.id===own.id?[i]:[]);
  if(indices.length!==1)continue;
  const index=indices[0],targetTime=serviceSeconds(schedule(stops[index]));
  if(targetTime===null)continue;
  // Require the stop to be ahead of the vehicle, not passed already.
  const liveNext=String(path(f,'properties.last_position.next_stop.id')??'');
  const liveIndices=stops.flatMap((s,i)=>s.id===liveNext?[i]:[]);
  if(liveIndices.length!==1||liveIndices[0]>index)continue;
  const predictedDifference=targetTime+peerDelay-(ownTime+ownDelay);
  if(predictedDifference< -win.before||predictedDifference>win.after)continue;
  const prev=stops[index-1]?.id??'',next=stops[index+1]?.id??'';
  if(prev!==ownPrevious)incomingBranch=true;
  rows.push({
   tripId:id,line:routeOf(f),order:String(orderOf(f)??'?'),vehicle:car==='—'?'':car,
   scheduled:schedule(stops[index]),scheduledSeconds:targetTime,delay:peerDelay,observedAt:measured,
   relative:targetTime<ownTime?'before':targetTime>ownTime?'after':'same',
   predictedDifference,previousId:prev,nextId:next
  });
  seen.add(id);
 }
 rows.sort((a,b)=>a.scheduledSeconds-b.scheduledSeconds||
  a.line.localeCompare(b.line, 'cs')||a.order.localeCompare(b.order,'cs'));
 // Significance is tied to a real, near-time service using a different
 // incoming or outgoing stop, not simply to many lines sharing the platform.
 return {rows,significant:incomingBranch,stopId:own.id,ownSchedule:schedule(own),ownDelay};
}
export function formatNeighbourDelay(value:number|null):string{
 if(value===null||!Number.isFinite(value))return '—';
 const abs=Math.abs(value);
 return (value<0?'−':'+')+String(Math.floor(abs/60))+':'+String(Math.floor(abs%60)).padStart(2,'0');
}
