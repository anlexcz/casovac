/** Planned departures on a confirmed physical boarding edge, or exact GTFS stop.
 * Search widely for delayed services; only the presentation applies ±120 s.
 * PID physical registry is the sole authority for GTFS stop-id equivalence.
 */
import {pidStatic} from './pidStatic.ts';
import type {PidStaticEngine} from './pidStatic.ts';
import {physicalBoardingIds} from './physicalBoardingIds.ts';
import type {DepartureBoard} from './stopNeighbourBoard.ts';
import {departuresInWindow} from './datedDepartures.ts';
import {serviceInstant} from './serviceClock.ts';
type Source=Pick<PidStaticEngine,'getDepartures'|'getRoutes'> &
 Partial<Pick<PidStaticEngine,'getStopMap'|'getPlatforms'|'getManifest'>>;
export const STATIC_LOOKBACK_SECONDS=45*60;
export const STATIC_LOOKAHEAD_SECONDS=20*60;
export const ROAD_MODES=new Set(['0','3','11']);
export async function staticNeighbourBoard(stopId:string,date:string,ownSeconds:number,
 source:Source=pidStatic,dwell=0):Promise<DepartureBoard>{
 if(!stopId||!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(date)||
  !Number.isFinite(ownSeconds))throw Error('Chybí ověřená GTFS zastávka, den nebo čas.');
 const confirmed=source.getStopMap&&source.getPlatforms
  ?await physicalBoardingIds(stopId,source as Pick<PidStaticEngine,'getStopMap'|'getPlatforms'>)
  :[stopId];
 const [lists,routes]=await Promise.all([
  departuresInWindow({source,stopIds:confirmed,date,seconds:ownSeconds,before:STATIC_LOOKBACK_SECONDS,after:STATIC_LOOKAHEAD_SECONDS+Math.max(0,dwell)}),source.getRoutes()
 ]);
 const allowed=new Set(confirmed);
 const departures=lists.filter(d=>
  allowed.has(d.stopId)&&
  ROAD_MODES.has(routes[d.routeId]?.[2]??'')&&!!routes[d.routeId]?.[0]
 ).map(d=>({
  trip:{id:d.tripId},
  route:{short_name:routes[d.routeId][0],type:Number(routes[d.routeId][2])},
  stop:{id:d.stopId},
  serviceDate:d.date,serviceDepartureSeconds:d.departureSeconds,
  scheduledSeconds:d.referenceSeconds,stopSequence:d.stopSequence,
  // ISO is only for the display; the native day/time remains authoritative.
  departure_timestamp:{scheduled:new Date(serviceInstant(d.date,d.departureSeconds)!).toISOString()}
 }));
 return {departures,physicalStopIds:confirmed};
}
