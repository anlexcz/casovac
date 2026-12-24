/** Exact trip lookup: identity and freshness checks independent of React/API. */
import {freshFeature} from './telemetry.ts';
import {routeOf,selectedTripId,stateOfFeature} from './featureUtils.ts';
import type {Feature} from './featureUtils.ts';
import type {PlannedPeer} from './plannedHeadways.ts';
import {matchesScheduledStart} from './tripServiceDate.ts';

export const tripPositionUrl=(id:string)=>
 'https://api.golemio.cz/v2/vehiclepositions/'+encodeURIComponent(id)+'?includeNotTracking=true';

export function exactTripPosition(payload:unknown,peer:PlannedPeer):Feature|null{
 if(!payload||typeof payload!=='object')return null;
 const object=payload as {features?:unknown;properties?:unknown};
 const candidates=Array.isArray(object.features)?object.features:[payload];
 if(candidates.length!==1)return null;
 const candidate=candidates[0];
 if(!candidate||typeof candidate!=='object'||!('properties' in candidate))return null;
 const feature=candidate as Feature;
 return selectedTripId(feature)===peer.tripId&&routeOf(feature)===peer.line&&matchesScheduledStart(feature,peer.startInstants)?feature:null;
}
export function freshTripPosition(feature:Feature,now:number):boolean{
 return freshFeature(feature,now)&&
  (stateOfFeature(feature)==='on_track'||stateOfFeature(feature)==='at_stop');
}
