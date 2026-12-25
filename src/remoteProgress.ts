import {useRef} from 'react';
import {gtfsSeconds,serviceInstant} from './serviceClock.ts';
import {observationQuality} from './telemetry.ts';
import type {RemoteState} from './remoteTracking';
import type {Stop} from './tripData';

export type ProgressConfidence='confirmed'|'predicted'|'estimated'|'retained'|'terminal'|'unknown';
export type RemoteProgress={
 index:number|null;predicted:boolean;reason:string;
 atStopAge:number|null;threshold:number|null;confidence:ProgressConfidence;
 confirmedIndex:number|null;
};
type ConfirmedStop={index:number;timestamp:number;state:string};
type Prediction={index:number;timestamp:number};
type Memory={tripId:string;confirmed:ConfirmedStop|null;prediction:Prediction|null;
 blockedPredictionAt:number|null};
export const emptyRemoteProgressMemory=():Memory=>({
 tripId:'',confirmed:null,prediction:null,blockedPredictionAt:null
});
const parseClock=(value:string,date:string):number|null=>{const seconds=gtfsSeconds(value);return seconds===null?null:serviceInstant(date,seconds);};
function delaySeconds(feature:unknown):number|null{
 const f=feature as {properties?:{last_position?:{delay?:{last_stop_arrival?:unknown;actual?:unknown}}}}|null;
 const d=f?.properties?.last_position?.delay;
 const raw=d?.last_stop_arrival??d?.actual;
 const n=Number(raw);
 return raw!==null&&raw!==undefined&&Number.isFinite(n)&&Math.abs(n)<=3600?n:null;
}
export type ProgressInput={
 tripId:string;stops:Stop[];remote:RemoteState;vehicle:unknown;
 now:number;terminalWaiting:boolean;serviceDate?:string;
};
export function calculateRemoteProgress(input:ProgressInput,memory:Memory):RemoteProgress{
 const {tripId,stops,remote,vehicle,now,terminalWaiting}=input;
 if(memory.tripId!==tripId)Object.assign(memory,emptyRemoteProgressMemory(),{tripId});
 const base=remote.index;
 const result=(index:number|null,confidence:ProgressConfidence,reason:string,
  atStopAge:number|null=null,threshold:number|null=null):RemoteProgress=>({
  index,confidence,predicted:confidence==='predicted',reason,atStopAge,threshold,
  confirmedIndex:memory.confirmed?.index??null
 });
 if(!tripId||!stops.length||base===null||!Number.isInteger(base)||base<0||base>=stops.length){
  return memory.prediction?result(memory.prediction.index,'predicted','Zachovaný odhad při výpadku polohy.'):memory.confirmed?result(memory.confirmed.index,'retained','Zachovaná potvrzená zastávka.'):result(null,'unknown',remote.reason);
 }
 const observedAt=remote.sourceTimestamp;
 const timestampValid=observationQuality(observedAt,now)==='fresh';
 // A stop ID/geometry estimate alone is not proof of arrival/departure.
 // Only the explicit sequence matching the reported vehicle state may change
 // the confirmed timeline or contradict an earlier prediction.
 const held=remote.vehicleState==='at_stop'&&remote.previousIndex===base;
 const moving=remote.vehicleState==='on_track'&&remote.nextIndex===base;
 const verified=remote.status==='confirmed'&&timestampValid&&
  remote.apiAge!==null&&remote.apiAge>=0&&remote.apiAge<=50&&(held||moving);
 const stopIndex=base;
 const age=held&&observedAt!==null?Math.max(0,(now-observedAt)/1000):null;
 const after=stops[stopIndex+1];
 const current=stops[stopIndex];
 const clockReference=input.serviceDate??'';
 const plannedCurrent=current?parseClock(current.departure||current.arrival,clockReference):null;
 const plannedNext=after?parseClock(after.arrival||after.departure,clockReference):null;
 const currentSeconds=gtfsSeconds(current.departure||current.arrival);
 const nextSeconds=after?gtfsSeconds(after.arrival||after.departure):null;
 const interval=currentSeconds!==null&&nextSeconds!==null&&nextSeconds>=currentSeconds?nextSeconds-currentSeconds:null;
 // Keep the existing operational prediction thresholds. Correction is only
 // about the ordering and authority of evidence, not changing timing policy.
 const threshold=interval!==null&&interval<=75?36:interval!==null&&interval<=135?40:45;
 const delay=delaySeconds(vehicle);
 const expected=plannedCurrent!==null&&delay!==null?plannedCurrent+delay*1000+10000:null;
 const likelyLeft=verified&&remote.apiAge!==null&&remote.apiAge<=45&&
  !terminalWaiting&&held&&!!after&&age!==null&&age>=threshold&&
  (expected===null||now>=expected)&&
  (plannedNext===null||plannedCurrent===null||plannedNext>plannedCurrent)&&
  remote.nextIndex===stopIndex+1;

 if(terminalWaiting){
  // Origin layover is an explicit mode, never a speculative departure.
  memory.prediction=null;memory.blockedPredictionAt=null;
  if(verified&&base===0&&observedAt!==null&&
     (!memory.confirmed||observedAt>memory.confirmed.timestamp)){
   memory.confirmed={index:0,timestamp:observedAt,state:remote.vehicleState};
  }
  return result(0,'terminal','Čekání na konečné.',age,threshold);
 }

 const previous=memory.confirmed;
 const newerVerified=verified&&observedAt!==null&&
  (!previous||observedAt>previous.timestamp)&&
  (!previous||base>=previous.index);
 if(newerVerified&&observedAt!==null){
  const corrected=memory.prediction!==null&&base<memory.prediction.index;
  memory.confirmed={index:base,timestamp:observedAt,state:remote.vehicleState};
  memory.prediction=null;
  // A delayed but newer at_stop can already be older than the prediction
  // threshold when received. Never immediately re-predict from that same
  // contradicting sample; wait for another observation in this special case.
  memory.blockedPredictionAt=corrected&&age!==null&&age>=threshold?observedAt:null;
 }

 const confirmed=memory.confirmed;
 const sameObservation=verified&&confirmed!==null&&observedAt===confirmed.timestamp&&
  base===confirmed.index&&remote.vehicleState===confirmed.state;
 // Cached/equal or older data cannot erase an outstanding prediction, nor
 // turn it into a confirmed departure. Only a strictly newer verified sample
 // may resolve it. A stale prediction remains visibly marked as an estimate.
 if(memory.prediction){
  return result(memory.prediction.index,'predicted',sameObservation&&
   memory.prediction.timestamp===observedAt?
   'Předpokládaný odjezd: čekám na nové potvrzení.':
   'Poslední predikovaný odjezd: novější ověřené hlášení není k dispozici.',age,threshold);
 }
 if(likelyLeft&&sameObservation&&observedAt!==null&&memory.blockedPredictionAt!==observedAt){
  memory.prediction={index:stopIndex+1,timestamp:observedAt};
  return result(stopIndex+1,'predicted',
   'Předpokládaný odjezd: čas od posledního hlášení v zastávce, zpoždění a navazující pořadí.',age,threshold);
 }
 if(sameObservation){
  return result(base,'confirmed',remote.reason,age,threshold);
 }
 if(confirmed&&(observedAt===null||observedAt<=confirmed.timestamp||
    !verified||base<confirmed.index||remote.status==='stale'||remote.status==='off-route')){
  return result(confirmed.index,'retained','Poslední potvrzená zastávka: novější ověřená poloha chybí nebo je v rozporu.',age,threshold);
 }
 // An unverified geometry/stop-ID estimate remains useful in the absence of
 // explicit sequence telemetry. It never advances the confirmed timeline.
 return result(base,'estimated',remote.reason,age,threshold);
}

export function useRemoteProgress(input:ProgressInput):RemoteProgress{
 const memory=useRef<Memory>(emptyRemoteProgressMemory());
 return calculateRemoteProgress(input,memory.current);
}
