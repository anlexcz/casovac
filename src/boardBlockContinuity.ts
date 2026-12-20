/** Deduplicate terminal arrival -> departure in one verified GTFS block.
 * Each event must be on the requested physical boarding edge, be immediately
 * adjacent in the block, and hand off at that terminal in <=3 minutes.
 * Never merge merely because two trip IDs share a block ID.
 */
import {pidStatic} from './pidStatic.ts';
import type {PidStaticEngine,PidTripStop,PidTrip} from './pidStatic.ts';
import type {DepartureBoard} from './stopNeighbourBoard.ts';
import {boardTripKey} from './stopNeighbourBoard.ts';
import {alignServiceSeconds,datedTripKey} from './datedDepartures.ts';
import {absoluteTimestamp,gtfsSeconds as seconds,serviceSeconds} from './serviceClock.ts';

type Source=Pick<PidStaticEngine,'getTripResolved'|'getTripStops'|'getBlockTrips'>;
export type BoardContinuation={incomingTripId:string;incomingLine:string;
 incomingArrivalSeconds:number;outgoingTripId:string;outgoingLine:string;
 outgoingDepartureSeconds:number;blockId:string;serviceDate?:string};
type TripData={trip:PidTrip;stops:PidTripStop[];line:string;id:string;key:string;dated:boolean};
const scheduledAt=(row:NonNullable<DepartureBoard['departures']>[number],date:string)=>{
 if(typeof row.scheduledSeconds==='number'&&Number.isFinite(row.scheduledSeconds))
  return row.scheduledSeconds;
 const instant=absoluteTimestamp(row.arrival_timestamp?.scheduled??row.departure_timestamp?.scheduled);
 return instant===null?null:serviceSeconds(date,instant);
};
export async function findBoardContinuations(
 board:DepartureBoard,date:string,ownSeconds:number,source:Source=pidStatic,
 selectedStopId=''
):Promise<Map<string,BoardContinuation>>{
 const output=new Map<string,BoardContinuation>();
 const physical=new Set(board.physicalStopIds?.length?board.physicalStopIds:
  selectedStopId?[selectedStopId]:[]);
 if(!physical.size||!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(date))return output;
 const candidates=[...new Map((board.departures??[])
  .filter(row=>!!row.trip?.id&&!!row.stop?.id&&physical.has(row.stop.id)&&
   scheduledAt(row,date)!==null&&
   Math.abs(scheduledAt(row,date)!-ownSeconds)<=360)
  .map(row=>[boardTripKey(row),row])).values()].slice(0,48);
 if(candidates.length<2)return output;
 const found=await Promise.all(candidates.map(async row=>{
  try{
   const id=row.trip!.id!,day=row.serviceDate??date,trip=await source.getTripResolved(id,day);
   if(!trip||trip.id!==id||trip.date!==day||!trip.blockId)return null;
   const stops=await source.getTripStops(id,day,trip.routeId);
   if(!stops||stops.length<2)return null;
   if(row.serviceDate&&!stops.some(s=>s.id===row.stop?.id&&
    (row.stopSequence===undefined||row.stopSequence===s.sequence)&&
    [seconds(s.arrival),seconds(s.departure)].includes(row.serviceDepartureSeconds??null)))return null;
   // Online absolute events must match the specific day, not the clock alone.
   if(!row.serviceDate&&(row.arrival_timestamp?.scheduled||row.departure_timestamp?.scheduled)&&
    !stops.some(s=>s.id===row.stop?.id&&[seconds(s.arrival),seconds(s.departure)].includes(scheduledAt(row,date))))return null;
   return {trip,stops,line:row.route?.short_name??'',id,key:boardTripKey(row),dated:!!row.serviceDate} as TripData;
  }catch{return null;}
 }));
 const groups=new Map<string,TripData[]>();
 for(const data of found){
  if(!data||!data.line)continue;
  const key=datedTripKey(data.trip.blockId,data.trip.date);
  groups.set(key,[...(groups.get(key)??[]),data]);
 }
 for(const items of groups.values()){
  if(items.length<2)continue;
  const blockId=items[0].trip.blockId,day=items[0].trip.date;
  let indexed:Awaited<ReturnType<Source['getBlockTrips']>>;
  try{indexed=await source.getBlockTrips(blockId,day);}catch{continue;}
  const sorted=[...indexed].sort((a,b)=>a.startSeconds-b.startSeconds||a.id.localeCompare(b.id));
  const byId=new Map(items.map(item=>[item.id,item]));
  for(let i=0;i<sorted.length-1;i++){
   const first=sorted[i],second=sorted[i+1];
   const incoming=byId.get(first.id),outgoing=byId.get(second.id);
   if(!incoming||!outgoing||first.startSeconds>=second.startSeconds)continue;
   if(i>0&&sorted[i-1].startSeconds===first.startSeconds||
      i+2<sorted.length&&sorted[i+2].startSeconds===second.startSeconds)continue;
   const end=incoming.stops.at(-1)!,start=outgoing.stops[0];
   // The two boundary stop IDs must both have been verified as belonging
   // to the exact same physical platform by the PID boarding-edge index.
   if(!physical.has(end.id)||!physical.has(start.id))continue;
   const arrival=seconds(end.arrival||end.departure);
   const departure=seconds(start.departure||start.arrival);
   if(arrival===null||departure===null||departure-arrival<0||
      departure-arrival>180)continue;
   const incomingCount=incoming.stops.filter(s=>s.id===end.id).length;
   const outgoingCount=outgoing.stops.filter(s=>s.id===start.id).length;
   if(incomingCount!==1||outgoingCount!==1)continue;
   if(incoming.dated!==outgoing.dated)continue;
   const serviceDate=incoming.dated?day:undefined;
   if(output.has(outgoing.key)||[...output.values()].some(v=>datedTripKey(v.incomingTripId,v.serviceDate)===incoming.key))continue;
   const alignedArrival=alignServiceSeconds(date,day,arrival),alignedDeparture=alignServiceSeconds(date,day,departure);
   if(alignedArrival===null||alignedDeparture===null)continue;
   output.set(outgoing.key,{incomingTripId:incoming.id,incomingLine:incoming.line,
    incomingArrivalSeconds:alignedArrival,outgoingTripId:outgoing.id,
    outgoingLine:outgoing.line,outgoingDepartureSeconds:alignedDeparture,blockId,serviceDate});
  }
 }
 return output;
}
