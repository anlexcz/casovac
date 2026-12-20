import {useRef} from 'react';
import {useChainDiagnostics} from './chainDiagnostics';
import {verifyChainSide,selectDatedChainPartner} from './chainStops.ts';
import {useOnlineBlockPair} from './useOnlineBlockPair';
import type {PlannedHandoff} from './chainHandoff';
import {useTripData} from './tripData';
import {vehicleId} from './featureUtils';
import type {Feature} from './featureUtils';
import type {LastSeen} from './lastSeen';
import type {useRecorder} from './recorder';

type Inputs={
 active:[string,string]|null;
 chosen:Feature|null;
 lastSeen:LastSeen|null;
 features:Feature[];
 token:string;
 tripId:string;
 trip:ReturnType<typeof useTripData>;
 selectedTrip:string;
 recordChain:ReturnType<typeof useRecorder>['chain'];
};
export function useChainTracking({active,chosen,lastSeen,features,token,tripId,trip,selectedTrip,recordChain}:Inputs){
 const chainRecordRef=useRef(recordChain);
 chainRecordRef.current=recordChain;
 const chainTargetRef=useRef<[string,string]|null>(active);
 chainTargetRef.current=active;
 const chainRecord=useRef((value:unknown)=>{
  const target=chainTargetRef.current;
  if(target)chainRecordRef.current(target[0],target[1],value);
 }).current;
 const watchTripId=useRef('');
 const date=trip.serviceDate;
 // Discover the GTFS pair independently of line numbers. Only after it is
 // verified do we poll the companion line for live handoff telemetry.
 const block=useOnlineBlockPair({tripId,line:active?.[0]??'',token:token.trim(),date,
  enabled:!!active&&!!chosen&&!!date&&selectedTrip===''});
 const resolvedPair=block.pair;
 watchTripId.current=resolvedPair?.partner.tripId??'';
 const chainDiagnostic=useChainDiagnostics({
  active,knownVehicle:chosen?vehicleId(chosen):lastSeen?.vehicle??'',
  token:token.trim(),enabled:!!active&&!!resolvedPair,
  companionLine:resolvedPair?.partner.line??'',
  primaryFeatures:features,record:chainRecord,watchTripId:watchTripId.current
 });
 const nextPair=resolvedPair?.role==='first'?resolvedPair:null;
 const previousPair=block.previousPair??(resolvedPair?.role==='second'?resolvedPair:null);
 const previousPartner=previousPair?.partner??null;
 const nextTrip=useTripData(nextPair?.partner.tripId??'',token.trim(),date,nextPair?.partner.line??'');
 const previousTrip=useTripData(previousPartner?.tripId??'',token.trim(),date,previousPartner?.line??'');
 // LIVE information must belong to the exact successor and service day,
 // never just the same trip_id from another day or an old route snapshot.
 const freshPartner=selectDatedChainPartner(chainDiagnostic,nextPair,nextTrip,active,date,Date.now());
 const plannedHandoff:PlannedHandoff|null=nextPair?
  {next:freshPartner??nextPair.partner,reason:nextPair.reason}:null;
 const nextContinuity=verifyChainSide(trip,nextTrip,nextPair,'next',active?.[0]??'');
 const previousContinuity=verifyChainSide(trip,previousTrip,previousPair,'previous',active?.[0]??'');
 // Handoff readiness is FORWARD only; the display gates both independently.
 const continuity=nextPair?nextContinuity:{ok:false,reason:block.reason||nextContinuity.reason};
 return {chainDiagnostic,plannedHandoff,nextTrip,previousTrip,previousPartner,
  continuity,previousContinuity,block};
}
