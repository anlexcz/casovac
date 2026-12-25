/** Follow the physical GTFS block, never just the originally scheduled trip_id.
 * Only chronologically adjacent trips with verified terminal continuity qualify.
 * The return value proves a scheduled duty, NOT a live vehicle identity.
 */
import {pidStatic} from './pidStatic.ts';
import type {PidStaticEngine,PidTripStop} from './pidStatic.ts';
import {validBlockBoundary} from './blockPair.ts';
import {serviceSeconds,serviceInstant} from './serviceClock.ts';
import type {PlannedPeer} from './plannedHeadways.ts';
import type {Stop} from './tripData.ts';

type Source=Pick<PidStaticEngine,'getTripResolved'|'getBlockTrips'|'getTripStops'|'getRoutes'>;
export type DutyTrip={tripId:string;line:string;startSeconds:number;
 endSeconds?:number;terminalStopId?:string;originStopId?:string;blockId?:string;startInstants?:number[]};
const mapped=(stops:PidTripStop[]):Stop[]=>
 stops.map(s=>({id:s.id,name:s.name,sequence:s.sequence,
  arrival:s.arrival,departure:s.departure,lat:s.lat,lon:s.lon,
  platformCode:s.platformCode}));
/** Bounded LIVE candidates; traversal verifies every intervening scheduled trip. */
export async function peerDutyCandidates(peer:PlannedPeer,date:string,now:number,
 source:Source=pidStatic):Promise<DutyTrip[]>{
 date=peer.serviceDate??date;
 if(!peer.tripId||!date)return [];
 const first=await source.getTripResolved(peer.tripId,date);
 if(!first||first.id!==peer.tripId||first.date!==date||!first.blockId)return [
  {tripId:peer.tripId,line:peer.line,startSeconds:peer.departureSeconds,startInstants:peer.startInstants}];
 const [rows,routes]=await Promise.all([
  source.getBlockTrips(first.blockId,date),source.getRoutes()
 ]);
 const sorted=[...rows].sort((a,b)=>a.startSeconds-b.startSeconds||a.id.localeCompare(b.id));
 const indices=sorted.flatMap((r,i)=>r.id===first.id&&r.routeId===first.routeId?[i]:[]);
 if(indices.length!==1||routes[first.routeId]?.[0]!==peer.line)return [
  {tripId:peer.tripId,line:peer.line,startSeconds:peer.departureSeconds,startInstants:peer.startInstants}];
 const idx=indices[0],seconds=serviceSeconds(date,now);
 let previousStops=await source.getTripStops(first.id,date,first.routeId);
 const endTime=(stops:PidTripStop[])=>{
  const raw=stops.at(-1)?.departure||stops.at(-1)?.arrival||'';
  const m=/^(\d{1,3}):(\d{2}):(\d{2})$/.exec(raw);
  return m?Number(m[1])*3600+Number(m[2])*60+Number(m[3]):undefined;
 };
 const starts=(trip:{stopTimes: Array<[string,number,number,number,string]>})=>
  (trip.stopTimes[0]?.slice(1,3)??[]).map(t=>serviceInstant(date,Number(t))).filter((t):t is number=>t!==null);
 const verified:DutyTrip[]=[{tripId:first.id,line:peer.line,
  startSeconds:sorted[idx].startSeconds,startInstants:peer.startInstants??(peer.serviceDate?starts(first):undefined),
  endSeconds:previousStops?.length?endTime(previousStops):undefined,
  originStopId:previousStops?.[0]?.id,terminalStopId:previousStops?.at(-1)?.id,blockId:first.blockId}];
 if(!previousStops?.length||seconds===null)return verified;
 // Include the immediate predecessor, even before the planned trip starts.
 const prior=sorted[idx-1];
 if(prior&&prior.startSeconds<sorted[idx].startSeconds&&
    (idx<2||sorted[idx-2].startSeconds!==prior.startSeconds)){
  const prev=await source.getTripResolved(prior.id,date,prior.routeId);
  if(prev&&prev.id===prior.id&&prev.date===date&&prev.blockId===first.blockId&&prev.routeId===prior.routeId){
   const stops=await source.getTripStops(prev.id,date,prev.routeId);
   const line=routes[prior.routeId]?.[0];
   if(line&&stops?.length&&validBlockBoundary(mapped(stops),mapped(previousStops),true)){
    verified.unshift({tripId:prev.id,line,startSeconds:prior.startSeconds,
     startInstants:peer.serviceDate?starts(prev):undefined,endSeconds:endTime(stops),
     originStopId:stops[0]?.id,terminalStopId:stops.at(-1)?.id,blockId:first.blockId});
   }
  }
 }
 // Do not take a later trip past a missing/ambiguous intermediate handoff.
 for(let i=idx+1;i<sorted.length;i++){
  const entry=sorted[i],prior=sorted[i-1];
  if(entry.startSeconds<=prior.startSeconds||entry.startSeconds>seconds+1200)break;
  if(i+1<sorted.length&&sorted[i+1].startSeconds===entry.startSeconds)break;
  const next=await source.getTripResolved(entry.id,date,entry.routeId);
  if(!next||next.id!==entry.id||next.routeId!==entry.routeId||
   next.blockId!==first.blockId||next.date!==date)break;
  const nextStops=await source.getTripStops(next.id,date,next.routeId);
  if(!nextStops?.length||!validBlockBoundary(mapped(previousStops),mapped(nextStops),true))break;
  const line=routes[entry.routeId]?.[0]??'';
  if(!line)break;
  verified.push({tripId:entry.id,line,startSeconds:entry.startSeconds,
   startInstants:peer.serviceDate?starts(next):undefined,
   endSeconds:endTime(nextStops),originStopId:nextStops[0]?.id,terminalStopId:nextStops.at(-1)?.id,
   blockId:first.blockId});
  previousStops=nextStops;
 }
 // Current trip and the immediately adjacent one: never scan an entire all-day block.
 const started=verified.filter(v=>v.startSeconds<=seconds+120);
 const edge=verified.find(v=>v.startSeconds>seconds+120);
 return [...started.slice(-2),...(edge?[edge]:[])];
}
