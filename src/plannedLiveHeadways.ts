/** Phase 4D: attach LIVE delay only to the exact GTFS trip selected by PLAN.
 * The planned side/identity is authoritative. A live snapshot must never
 * replace the chosen peer merely because another vehicle is closer.
 */
import {freshFeature,observationQuality,observationTimestamp} from './telemetry.ts';
import {orderOf,path,routeOf,selectedTripId,stateOfFeature,vehicleId} from './featureUtils.ts';
import type {Feature} from './featureUtils.ts';
import type {PlannedHeadways,PlannedPeer} from './plannedHeadways.ts';
import {matchesScheduledStart} from './tripServiceDate.ts';

export type PlannedLivePeer={seconds:number;order:string;ownObservedAt?:number;peerObservedAt?:number};
export type PlannedLiveHeadways={ahead:PlannedLivePeer|null;behind:PlannedLivePeer|null};
const EMPTY:PlannedLiveHeadways={ahead:null,behind:null};

function fresh(feature:Feature,now:number):boolean{
 return freshFeature(feature,now)&&
  ['on_track','at_stop'].includes(stateOfFeature(feature));
}
function usableOwn(feature:Feature,now:number):boolean{
 return ['fresh','last-known'].includes(observationQuality(observationTimestamp(feature),now))&&['on_track','at_stop'].includes(stateOfFeature(feature));
}
function delay(feature:Feature):number|null{
 for(const field of ['actual','last_stop_departure','last_stop_arrival']){
  const value=path(feature,'properties.last_position.delay.'+field);
  if(typeof value==='number'&&Number.isFinite(value)&&Math.abs(value)<=3600)return value;
 }
 return null;
}
/** If the peer has no verifiable LIVE delay, only our confirmed current delay
 * adjusts the timetable gap. This remains an estimate, never a LIVE value.
 */
export function estimatedPeerGap(args:{
 planned:PlannedPeer|null;side:'ahead'|'behind';selected:Feature|null;now:number;
}):number|null{
 const {planned,side,selected,now}=args;
 if(!planned)return null;
 const own=selected&&usableOwn(selected,now)?delay(selected):null;
 return Math.max(0,Math.round(planned.scheduledGap+
  (own===null?0:side==='ahead'?own:-own)));
}
export function verifiedPeerDelay(feature:Feature|null,now:number):number|null{
 return feature&&fresh(feature,now)?delay(feature):null;
}
export function resolvePlannedLiveHeadways(args:{
 planned:PlannedHeadways;selected:Feature|null;features:Feature[];now:number;
 tripIds?:{ahead:string;behind:string};sideFeatures?:Record<'ahead'|'behind',Feature|null>;
 historical?:Record<'ahead'|'behind',Feature|null>;
 ownGpsDelay?:{seconds:number;observedAt:number}|null;
}):PlannedLiveHeadways{
 const {planned,selected,features,now,tripIds,sideFeatures,historical}=args;
 if(planned.status!=='ready'||!selected||!(historical?observationTimestamp(selected)!==null&&['on_track','at_stop'].includes(stateOfFeature(selected)):usableOwn(selected,now)))return EMPTY;
 const ownDelay=args.ownGpsDelay?.seconds??delay(selected);
 if(ownDelay===null)return EMPTY;
 const resolve=(peer:PlannedPeer|null,side:'ahead'|'behind'):PlannedLivePeer|null=>{
  if(!peer)return null;
  const retained=historical?.[side];
  const observedTrip=tripIds?.[side]||(retained?selectedTripId(retained):peer.tripId);
  const candidates=sideFeatures?(sideFeatures[side]?[sideFeatures[side]!]:retained?[retained]:[]):features;
  const matches=candidates.filter(feature=>
   selectedTripId(feature)===observedTrip&&
   (observedTrip!==peer.tripId||routeOf(feature)===peer.line&&matchesScheduledStart(feature,peer.startInstants)));
  if(matches.length!==1)return null;
  const feature=matches[0];
  if(!(historical?observationTimestamp(feature)!==null&&['on_track','at_stop'].includes(stateOfFeature(feature)):fresh(feature,now))||vehicleId(feature)==='—'||
   vehicleId(feature)===vehicleId(selected))return null;
  const otherDelay=delay(feature);
  if(otherDelay===null)return null;
  const seconds=side==='ahead'?
   peer.scheduledGap+ownDelay-otherDelay:
   peer.scheduledGap+otherDelay-ownDelay;
  return {seconds:Math.max(0,Math.round(seconds)),order:String(orderOf(feature)??''),ownObservedAt:args.ownGpsDelay?.observedAt??observationTimestamp(selected)??undefined,peerObservedAt:observationTimestamp(feature)??undefined};
 };
 return {ahead:resolve(planned.ahead,'ahead'),behind:resolve(planned.behind,'behind')};
}
