import type {Feature} from './featureUtils.ts';
import {path,selectedTripId,vehicleId} from './featureUtils.ts';
import {scheduledTripStart} from './tripServiceDate.ts';
import {observationTimestamp,observationQuality} from './telemetry.ts';
type Snapshot={features:Feature[];at:number};
export function readRouteFeatures(raw:unknown):Feature[]{
 const arr=path(raw,'features');
 if(!Array.isArray(arr))throw Error('Neplatná odpověď poloh vozidel');
 return arr as Feature[];
}
export function mergeRouteSnapshot(previous:Snapshot|undefined,fetched:Feature[],now:number,retainMs:number):Snapshot{
 const samples=new Map<string,Feature>();
 for(const f of [...(previous&&now-previous.at<retainMs?previous.features:[]),...fetched]){
  const at=observationTimestamp(f);
  const quality=observationQuality(at,now);
  if(quality!=='fresh'&&quality!=='last-known')continue;
  const key=JSON.stringify([selectedTripId(f),scheduledTripStart(f),vehicleId(f)]);
  const old=samples.get(key);
  if(!old||(at??0)>(observationTimestamp(old)??0))samples.set(key,f);
 }
 return {features:[...samples.values()],at:now};
}
