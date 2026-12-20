/** Phase 3B: discover a GTFS block handoff from the local PID service day.
 * Static block identity is used only with an exact trip and a valid terminal
 * transition; never invent order/vehicle numbers from block_id or route.
 */
import {validBlockBoundary} from './blockPair.ts';
import {pidStatic} from './pidStatic.ts';
import type {PidStaticEngine,PidTripStop} from './pidStatic.ts';
import type {BlockPair} from './blockPair.ts';
import type {ChainTrip} from './chainDiagnostics.ts';
import type {Stop} from './tripData.ts';
import {gtfsSeconds,validServiceDate} from './serviceClock.ts';

type StaticBlockSource=Pick<PidStaticEngine,'getTrip'|'getBlockTrips'|'getTripStops'|'getRoutes'>;

const validStops=(items:PidTripStop[]|null):items is PidTripStop[]=>
 !!items&&items.length>=2&&items.every(s=>
  !!s.id&&!!s.name&&Number.isSafeInteger(s.sequence)&&
  /^\d{2,}:\d{2}:\d{2}$/.test(s.arrival)&&
  /^\d{2,}:\d{2}:\d{2}$/.test(s.departure));

const stopsForBoundary=(items:PidTripStop[]):Stop[]=>
 items.map(s=>({id:s.id,name:s.name,sequence:s.sequence,arrival:s.arrival,
  departure:s.departure,lat:s.lat,lon:s.lon,platformCode:s.platformCode}));

const partner=(tripId:string,line:string,source:string):ChainTrip=>({
 line,order:'',tripId,vehicle:'',state:'before_track',start:null,
 lastStop:null,nextStop:null,rawTrip:null,source
});

/**
 * The full operating block can contain arbitrarily many route changes.
 * Only neighbouring trips in chronological order may form a handoff.
 * Never jump over an intermediate trip just because it shares a terminal.
 */
export type StaticBlockLinks={previous:BlockPair|null;next:BlockPair|null};
const EMPTY:StaticBlockLinks={previous:null,next:null};
export type StaticBlockInspection=StaticBlockLinks&{
 status:'resolved'|'unavailable'|'inconsistent';reason:string
};
const inspect=(status:StaticBlockInspection['status'],reason:string,
 links:StaticBlockLinks=EMPTY):StaticBlockInspection=>({...links,status,reason});

// The day-indexed builder stores first ARRIVAL seconds as the block key.
// Check the stop-time row itself instead of trusting an inconsistent index.
const matchesIndex=(trip:Awaited<ReturnType<StaticBlockSource['getTrip']>>,start:number)=>
 !!trip?.stopTimes.length&&Number.isSafeInteger(start)&&trip.stopTimes[0][1]===start;
const completeStops=(trip:NonNullable<Awaited<ReturnType<StaticBlockSource['getTrip']>>>,items:PidTripStop[]|null):
 items is PidTripStop[]=>validStops(items)&&items.length===trip.stopTimes.length&&
 items.every((s,i)=>s.id===trip.stopTimes[i][0]&&s.sequence===trip.stopTimes[i][3]&&
  gtfsSeconds(s.arrival)===trip.stopTimes[i][1]&&gtfsSeconds(s.departure)===trip.stopTimes[i][2]);

/** Distinguish a definitive absence of links from a failed/missing source.
 * Never ask a less complete online fallback to override an available daily
 * block index. An inconsistent index cannot authorize a different partner.
 */
export async function inspectStaticBlockLinks(
 tripId:string,line:string,date:string,
 source:StaticBlockSource=pidStatic
):Promise<StaticBlockInspection>{
 if(!tripId||!line||!validServiceDate(date))return inspect('inconsistent','Chybí ověřená identita spoje.');
 try{
  const current=await source.getTrip(tripId,date);
  if(!current)return inspect('unavailable','Trip není v dostupném denním PID indexu.');
  if(current.id!==tripId||current.date!==date)return inspect('inconsistent','Identita nebo provozní den tripu nesouhlasí.');
  const routes=await source.getRoutes();
  if(routes[current.routeId]?.[0]!==line)return inspect('inconsistent','Linka tripu nesouhlasí s denním PID indexem.');
  if(!current.blockId)return inspect('resolved','Aktuální GTFS trip nemá block_id ani doloženou změnu linky.');
  const block=await source.getBlockTrips(current.blockId,date);
  if(block.some(e=>!e.id||!e.routeId||!Number.isSafeInteger(e.startSeconds)||e.startSeconds<0||
   (e.date!==undefined&&e.date!==date))||new Set(block.map(e=>e.id)).size!==block.length)
   return inspect('inconsistent','Nekonzistentní nebo duplicitní záznam v denním bloku.');
  const ordered=[...block].sort((a,b)=>a.startSeconds-b.startSeconds||a.id.localeCompare(b.id));
  const index=ordered.findIndex(entry=>entry.id===tripId&&entry.routeId===current.routeId);
  if(index<0||!matchesIndex(current,ordered[index].startSeconds))
   return inspect('inconsistent','Aktuální trip nesouhlasí s pořadím denního bloku.');
  if(block.length===1)return inspect('resolved','Aktuální denní blok nemá žádný sousední trip.');
  const currentItem=ordered[index];
  if((index>0&&ordered[index-1].startSeconds===currentItem.startSeconds)||
     (index<ordered.length-1&&ordered[index+1].startSeconds===currentItem.startSeconds))
   return inspect('inconsistent','Nejednoznačné pořadí tripů v denním bloku.');
  const currentStops=await source.getTripStops(tripId,date,current.routeId).catch(()=>null);
  if(!completeStops(current,currentStops))return inspect('inconsistent','Jízdní řád aktuálního tripu nesouhlasí s denním indexem.');
  const original=stopsForBoundary(currentStops);
  const check=async(entryIndex:number,role:'first'|'second'):Promise<BlockPair|null>=>{
   try{
    const entry=ordered[entryIndex];
    if(!entry||entry.startSeconds===currentItem.startSeconds)return null;
    if((entryIndex>0&&ordered[entryIndex-1].startSeconds===entry.startSeconds)||
       (entryIndex<ordered.length-1&&ordered[entryIndex+1].startSeconds===entry.startSeconds))return null;
    const otherLine=routes[entry.routeId]?.[0]??'';
    // Same line is an ordinary next run, not a cross-route handoff.
    // Never skip it (or an incomplete trip) to a later different route.
    if(!otherLine||otherLine===line)return null;
    const other=await source.getTrip(entry.id,date,entry.routeId);
    if(!other||other.id!==entry.id||other.date!==date||other.blockId!==current.blockId||
       other.routeId!==entry.routeId||!matchesIndex(other,entry.startSeconds))return null;
    const otherStops=await source.getTripStops(entry.id,date,entry.routeId);
    if(!completeStops(other,otherStops))return null;
    const compared=stopsForBoundary(otherStops);
    if(!validBlockBoundary(role==='first'?original:compared,role==='first'?compared:original,true))return null;
    return {
     partner:partner(other.id,otherLine,'PID GTFS block_id'),
     role,blockId:current.blockId,
     firstId:role==='first'?tripId:other.id,
     secondId:role==='first'?other.id:tripId,
     firstStartSeconds:role==='first'?currentItem.startSeconds:entry.startSeconds,
     secondStartSeconds:role==='first'?entry.startSeconds:currentItem.startSeconds,
     reason:'Sousední tripy se shodným block_id a ověřená přechodová zastávka z lokálního PID GTFS.'
    };
   }catch{return null;} // missing data on one side never invalidates the other
  };
  const [previous,next]=await Promise.all([check(index-1,'second'),check(index+1,'first')]);
  return inspect('resolved',next?.reason??previous?.reason??'V denním bloku není ověřena žádná sousední změna linky.',{previous,next});
 }catch{return inspect('unavailable','Statický denní index PID není dostupný.');}
}
/** Existing consumers only need the links; authoritative absence is
 * available through inspectStaticBlockLinks for the tracking controller.
 */
export async function findStaticBlockLinks(
 tripId:string,line:string,date:string,source:StaticBlockSource=pidStatic
):Promise<StaticBlockLinks>{
 const {previous,next}=await inspectStaticBlockLinks(tripId,line,date,source);
 return {previous,next};
}
/** Backward-compatible two-trip API: prefer upcoming link, otherwise previous.
 * Call findStaticBlockLinks() when both sides are needed.
 */
export async function findStaticBlockPair(
 tripId:string,line:string,date:string,
 source:StaticBlockSource=pidStatic
):Promise<BlockPair|null>{
 const links=await findStaticBlockLinks(tripId,line,date,source);
 return links.next??links.previous;
}

/** Only missing/unavailable static data can permit the narrower online
 * fallback. A successful empty block or contradictory index wins. */
export async function resolveStaticFirstBlockLinks(
 loadStatic:()=>Promise<StaticBlockInspection>,
 loadOnline:()=>Promise<StaticBlockInspection>
):Promise<StaticBlockInspection>{
 const result=await loadStatic();
 return result.status==='unavailable'?loadOnline():result;
}
