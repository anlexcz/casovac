import {sameTransitionStop} from './terminalMatch.ts';
import {parseStops} from './tripData.ts';
import type {Stop} from './tripData';
import type {ChainTrip} from './chainDiagnostics';
import {gtfsSeconds} from './serviceClock.ts';

// A GTFS block identifies a planned through service, not its operating order.
// Runtime vehicle observations only provide candidate IDs; GTFS confirms the pair.
export type OnlineTripDetail={
 trip_id?:string;block_id?:string|null;stop_times?:unknown;route?:{route_short_name?:string};
};
export type BlockPair={
 partner:ChainTrip;role:'first'|'second';blockId:string;
 firstId:string;secondId:string;reason:string;
 firstStartSeconds?:number;secondStartSeconds?:number;
};
export function validBlockBoundary(first:Stop[],second:Stop[],sameServiceDay=false):boolean{
 if(first.length<2||second.length<2)return false;
 const last=first[first.length-1],start=second[0];
 if(!sameTransitionStop(last,start))return false;
 const arrival=gtfsSeconds(last.arrival||last.departure);
 const departure=gtfsSeconds(start.departure||start.arrival);
 if(arrival===null||departure===null)return false;
 // GTFS times may wrap at midnight and waiting at a terminal is legitimate.
 return (sameServiceDay?[departure-arrival]:[departure-arrival,departure+86400-arrival]).some(diff=>diff>=-180&&diff<=12*3600);
}
export function findVerifiedBlockPair(
 current:{tripId:string;line:string;start:unknown;detail:OnlineTripDetail},
 candidates:Array<{trip:ChainTrip;detail:OnlineTripDetail}>,sameServiceDay=false
):BlockPair|null{
 const block=current.detail.block_id?.trim();
 if(!block||current.detail.trip_id!==current.tripId)return null;
 const oldStops=parseStops(current.detail);
 const options:BlockPair[]=[];
 for(const {trip,detail} of candidates){
  if(!trip.tripId||trip.tripId===current.tripId||detail.trip_id!==trip.tripId||
   !detail.block_id||detail.block_id!==block||trip.line===current.line)continue;
  const nextStops=parseStops(detail);
  const currentFirst=validBlockBoundary(oldStops,nextStops,sameServiceDay);
  const otherFirst=validBlockBoundary(nextStops,oldStops,sameServiceDay);
  if(currentFirst===otherFirst)continue; // neither direction, or ambiguous
  const role=currentFirst?'first':'second';
  const a=currentFirst?current.tripId:trip.tripId;
  const b=currentFirst?trip.tripId:current.tripId;
  options.push({partner:trip,role,blockId:block,firstId:a,secondId:b,
   reason:'Shodné block_id a společná přechodová zastávka v online GTFS.'});
 }
 // Reject more than one distinct and equally verified partner; never guess.
 return options.length===1?options[0]:null;
}

/** Online fallback sees dated trips at both current terminal stops, not a
 * complete daily block shard. Consider nearest known chronological entries,
 * including SAME-line entries as blockers; do not jump over a missing one.
 * The caller must reject truncated lists, missing details or mixed days.
 */
export function findVerifiedOnlineBlockLinks(
 current:{tripId:string;line:string;detail:OnlineTripDetail},
 candidates:OnlineTripDetail[]
):{previous:BlockPair|null;next:BlockPair|null}{
 const empty={previous:null,next:null};
 const block=current.detail.block_id;
 if(!block||!current.tripId||current.detail.trip_id!==current.tripId||
  current.detail.route?.route_short_name!==current.line)return empty;
 const seen=new Set<string>([current.tripId]);
 const entries=[current.detail];
 for(const c of candidates){
  if(c.block_id!==block||!c.trip_id||seen.has(c.trip_id))return empty;
  seen.add(c.trip_id);entries.push(c);
 }
 const rows=entries.map(detail=>{
  const stops=parseStops(detail);
  return {detail,stops,start:gtfsSeconds(stops[0]?.arrival||stops[0]?.departure||'')};
 });
 if(rows.some(r=>r.start===null||r.stops.length<2||!r.detail.route?.route_short_name||
  r.stops.some((s,i)=>!s.id||gtfsSeconds(s.arrival||s.departure)===null||
   i>0&&s.sequence<=r.stops[i-1].sequence)))return empty;
 rows.sort((a,b)=>a.start!-b.start!);
 const i=rows.findIndex(r=>r.detail.trip_id===current.tripId);
 const tied=(n:number)=>n>0&&rows[n-1].start===rows[n].start||
  n<rows.length-1&&rows[n+1].start===rows[n].start;
 if(i<0||tied(i))return empty;
 const side=(n:number,previous:boolean):BlockPair|null=>{
  const candidate=rows[n];
  if(!candidate||tied(n))return null;
  const line=candidate.detail.route!.route_short_name!,id=candidate.detail.trip_id!;
  if(line===current.line||!validBlockBoundary(previous?candidate.stops:rows[i].stops,
   previous?rows[i].stops:candidate.stops,true))return null;
  return {role:previous?'second':'first',blockId:block,
   firstId:previous?id:current.tripId,secondId:previous?current.tripId:id,
   firstStartSeconds:(previous?candidate:rows[i]).start!,secondStartSeconds:(previous?rows[i]:candidate).start!,
   partner:{tripId:id,line,order:'',vehicle:'',state:'',start:null,lastStop:null,nextStop:null,
    rawTrip:null,source:'Online GTFS · oba konce tripu'},
   reason:'Online GTFS: shodný block_id, čas a přechodová zastávka sousedního známého tripu; úplný denní index není dostupný.'};
 };
 return {previous:side(i-1,true),next:side(i+1,false)};
}
