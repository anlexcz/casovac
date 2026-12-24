import {freshObservation} from './telemetry.ts';
import type {Stop} from './tripData';
import {sameTransitionStop} from './terminalMatch.ts';
import {validBlockBoundary} from './blockPair.ts';
import type {BlockPair} from './blockPair.ts';
import type {TripData} from './tripData.ts';
import {validServiceDate,absoluteTimestamp,gtfsSeconds,serviceInstant} from './serviceClock.ts';
import type {ChainSnapshot,ChainTrip} from './chainDiagnostics.ts';
export type ContinuousStop={stop:Stop;index:number;continuation:boolean};
export function continuousStops(current:Stop[],next:Stop[]|null,verified:boolean):ContinuousStop[]{
 const base=current.map((stop,index)=>({stop,index,continuation:false}));
 if(!verified||!next?.length||!current.length)return base;
 // Both trip schedules share the boundary stop; show it only once.
 const last=current[current.length-1],first=next[0];
 if(!sameTransitionStop(last,first))return base;
 return base.concat(next.slice(1).map((stop,i)=>({
  stop,index:current.length+i,continuation:true
 })));
}

export type ChainBoardItem=ContinuousStop&{changeTo?:string;localIndex:number};
export type ChainBoard={stops:ChainBoardItem[];offset:number};
export function chainBoard(
 current:Stop[],
 predecessor:{line:string;stops:Stop[]}|null,
 successor:{line:string;stops:Stop[]}|null,
 activeLine:string
):ChainBoard{
 const previous=predecessor?.stops??[],next=successor?.stops??[];
 // The two joins are independent. Failure on one side must not hide the
 // other, and previous history must never short-circuit the future.
 const hasPrevious=!!predecessor?.line&&predecessor.line!==activeLine&&validBlockBoundary(previous,current,true);
 const hasNext=!!successor?.line&&successor.line!==activeLine&&validBlockBoundary(current,next,true);
 const offset=hasPrevious?previous.length-1:0;
 const past=hasPrevious?previous.slice(0,-1).map((stop,index):ChainBoardItem=>
  ({stop,index,localIndex:-1,continuation:false})):[];
 const actual=current.map((stop,i):ChainBoardItem=>({
  stop,index:i+offset,localIndex:i,continuation:false,
  ...(hasPrevious&&i===0?{changeTo:activeLine}:{})
 }));
 if(hasNext)actual[actual.length-1].changeTo=successor!.line;
 const future=hasNext?next.slice(1).map((stop,i):ChainBoardItem=>({
  stop,index:offset+actual.length+i,localIndex:-1,continuation:true
 })):[];
 return {stops:[...past,...actual,...future],offset};
}

type ChainTripData=Pick<TripData,'tripId'|'route'|'serviceDate'|'stops'|'loading'>;
export type ChainContinuity={ok:boolean;reason:string};
/** Validate the actual data loaded for exactly this side of the block.
 * A valid predecessor is not proof of a successor (or vice versa).
 * A previous-day cached schedule is never accepted merely by stop name.
 */
export function verifyChainSide(
 current:ChainTripData,other:ChainTripData,pair:BlockPair|null,side:'previous'|'next',
 activeLine:string
):ChainContinuity{
 const fail=(reason:string):ChainContinuity=>({ok:false,reason});
 if(!pair)return fail(side==='next'?'Následující změna linky není ověřena.':'Předchozí změna linky není ověřena.');
 const previous=side==='previous';
 if(pair.role!==(previous?'second':'first')||!pair.blockId||
  pair.firstId!==(previous?other.tripId:current.tripId)||
  pair.secondId!==(previous?current.tripId:other.tripId)||
  !current.tripId||!other.tripId||current.tripId===other.tripId||
  pair.partner.tripId!==other.tripId||!pair.partner.line||pair.partner.line===activeLine||
  (current.route&&current.route!==activeLine)||(other.route&&other.route!==pair.partner.line))
  return fail('Identita navazujícího tripu nesouhlasí.');
 if(!validServiceDate(current.serviceDate)||other.serviceDate!==current.serviceDate)
  return fail('Provozní den navazujícího tripu není potvrzen.');
 if(current.loading||other.loading||current.stops.length<2||other.stops.length<2)
  return fail('Jízdní řád návaznosti není úplný.');
 const first=previous?other.stops:current.stops,second=previous?current.stops:other.stops;
 if((pair.firstStartSeconds!==undefined&&gtfsSeconds(first[0].arrival||first[0].departure)!==pair.firstStartSeconds)||
  (pair.secondStartSeconds!==undefined&&gtfsSeconds(second[0].arrival||second[0].departure)!==pair.secondStartSeconds))
  return fail('Začátek jízdního řádu nesouhlasí s aktuálním denním blokem.');
 return validBlockBoundary(first,second,true)?{ok:true,reason:pair.reason}:
  fail('Společná přechodová zastávka nebo čas návaznosti nesouhlasí.');
}

/** Attach LIVE order/state only to the independently dated successor.
 * The snapshot receipt-age gate is not proof of an individual observation's
 * freshness; the telemetry model is addressed separately in CAS-05.
 */
export function selectDatedChainPartner(snapshot:ChainSnapshot|null,pair:BlockPair|null,
 next:ChainTripData,active:[string,string]|null,date:string,now:number):ChainTrip|null{
 if(!snapshot||snapshot.error||!active||!pair||pair.role!=='first'||
  snapshot.target!==active.join('/')||snapshot.relatedLine!==pair.partner.line||
  !Number.isFinite(snapshot.time)||now-snapshot.time>90000||now-snapshot.time< -10000||
  !validServiceDate(date)||next.serviceDate!==date||next.tripId!==pair.partner.tripId)return null;
 const candidates=snapshot.related.filter(candidate=>{
  const start=absoluteTimestamp(candidate.start);
  return freshObservation(candidate.observedAt??null,now)&&candidate.tripId===pair.partner.tripId&&candidate.line===pair.partner.line&&start!==null&&
   [next.stops[0]?.arrival,next.stops[0]?.departure].some(time=>{
    const seconds=gtfsSeconds(time??'');
    const expected=seconds===null?null:serviceInstant(date,seconds);
    return expected!==null&&Math.abs(start-expected)<1000;
   });
 });
 return candidates.length===1?candidates[0]:null;
}
