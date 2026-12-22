import {path} from './featureUtils.ts';
import type {Feature} from './featureUtils.ts';
import {absoluteTimestamp} from './serviceClock.ts';

export const FRESH_OBSERVATION_MS=90_000;
export const RETAIN_OBSERVATION_MS=180_000;
export const FUTURE_TOLERANCE_MS=10_000;
export type ObservationQuality='fresh'|'last-known'|'expired'|'unknown';
const fields=['properties.last_position.origin_timestamp','properties.last_position.timestamp',
 'properties.last_position.last_updated','properties.last_position.recorded_at',
 'properties.last_position.updated_at','properties.origin_timestamp','properties.timestamp'];

/** Use the original measurement clock, never HTTP receipt time. An explicit
 * malformed primary timestamp is not replaced by a potentially newer alias. */
export function observationTimestamp(feature:Feature|null):number|null{
 for(const field of fields){
  const raw=path(feature,field);
  if(raw===null||raw===undefined||raw==='')continue;
  const value=absoluteTimestamp(raw);
  return value!==null&&value>=Date.UTC(2020,0,1)?value:null;
 }
 return null;
}
export function observationQuality(timestamp:number|null,now:number):ObservationQuality{
 if(timestamp===null||!Number.isFinite(timestamp)||!Number.isFinite(now))return 'unknown';
 const age=now-timestamp;
 if(age< -FUTURE_TOLERANCE_MS||age>RETAIN_OBSERVATION_MS)return 'expired';
 return age<=FRESH_OBSERVATION_MS?'fresh':'last-known';
}
export function freshObservation(timestamp:number|null,now:number):boolean{
 return observationQuality(timestamp,now)==='fresh';
}
export function freshFeature(feature:Feature|null,now:number):boolean{
 return freshObservation(observationTimestamp(feature),now);
}
