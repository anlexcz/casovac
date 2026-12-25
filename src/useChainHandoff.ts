import {freshFeature,freshObservation} from './telemetry.ts';
import {useEffect,useRef} from 'react';
import type {Dispatch,MutableRefObject,SetStateAction} from 'react';
import {readLastSeen,saveLastSeen} from './lastSeen';
import type {LastSeen} from './lastSeen';
import {vehicleId} from './featureUtils';
import type {Feature,Obj} from './featureUtils';
import {hasConfirmedHandoffBoundary} from './chainHandoff';
import type {PlannedHandoff} from './chainHandoff';
import type {Stop} from './tripData';
import type {HandoffFallback} from './useVehicleTracking';
import type {useRecorder} from './recorder';
import {ACTIVE_KEY,ACTIVE_TTL,save} from './trackingStorage';

type Setter<T>=Dispatch<SetStateAction<T>>;
type HandoffRecord={from:string;to:string;vehicle:string;tripId:string;reason:string;time:number};
type Inputs={
 enabled?:boolean;
 active:[string,string]|null;
 chosen:Feature|null;
 plannedHandoff:PlannedHandoff|null;
 continuity:{ok:boolean;reason:string};
 nextTrip:{tripId:string;loading:boolean};
 trip:{tripId:string;stops:Stop[]};
 tripId:string;
 manual:number|null;
 confirmedIndex:number|null;
 currentTripState:string;
  handoffFallbackRef:MutableRefObject<HandoffFallback|null>;
 recorder:ReturnType<typeof useRecorder>;
 setLastHandoff:Setter<HandoffRecord|null>;
 setSelectedTrip:Setter<string>;
 setManual:Setter<number|null>;
 setExpanded:Setter<boolean>;
 setFeatures:Setter<Feature[]>;
 setLastSeen:Setter<LastSeen|null>;
 setLastFetch:Setter<number|null>;
 setQuery:Setter<string>;
 setActive:Setter<[string,string]|null>;
};
export function useChainHandoff({
 enabled=true,active,chosen,plannedHandoff,continuity,nextTrip,trip,tripId,manual,confirmedIndex,currentTripState,
 handoffFallbackRef,recorder,setLastHandoff,setSelectedTrip,setManual,setExpanded,
 setFeatures,setLastSeen,setLastFetch,setQuery,setActive
}:Inputs){
 const nextState=plannedHandoff?.next.state??'';
 const completedPrevious=currentTripState.startsWith('after_track');
 const transferConfirmed=hasConfirmedHandoffBoundary({currentTripState,nextState,
  confirmedIndex,stopsCount:trip.stops.length});
 const handoffReady=enabled&&!!active&&!!chosen&&!!plannedHandoff&&
  continuity.ok&&transferConfirmed&&freshFeature(chosen,Date.now())&&
  freshObservation(plannedHandoff.next.observedAt??null,Date.now())&&
  nextTrip.tripId===plannedHandoff.next.tripId&&!nextTrip.loading&&
  trip.tripId===tripId&&trip.stops.length>1&&manual===null;
 const lastDecision=useRef('');
 useEffect(()=>{
  if(!enabled||!active||!plannedHandoff){lastDecision.current='';return;}
  const reason=handoffReady?'Přechod potvrzen':!chosen?'Chybí vozidlo':!continuity.ok?continuity.reason:!transferConfirmed?'Chybí potvrzení ukončení aktivního spoje':!freshFeature(chosen,Date.now())||!freshObservation(plannedHandoff.next.observedAt??null,Date.now())?'Neaktuální telemetrie':manual!==null?'Ruční korekce':'Jízdní řád není připraven';
  const event={type:'chain-handoff',from:active.join('/'),tripId,nextTripId:plannedHandoff.next.tripId,outcome:handoffReady?'confirmed':'rejected',reason};
  const signature=JSON.stringify(event);
  if(lastDecision.current!==signature){lastDecision.current=signature;recorder.decision(event);}
 },[enabled,active,plannedHandoff,chosen,continuity.ok,continuity.reason,transferConfirmed,handoffReady,manual,tripId,recorder.decision]);
 useEffect(()=>{
  if(!handoffReady||!active||!chosen||!plannedHandoff)return;
  const next=plannedHandoff.next;
  const currentVehicle=vehicleId(chosen);
  if(!next.line||!next.order||!next.tripId)return;
  const target:[string,string]=[next.line,next.order];
  const from=active.join('/');
  const reason=(completedPrevious?'Předchozí trip byl dokončen.':'Navazující trip je již aktivní na přechodové zastávce.')+' '+continuity.reason;
  const synthetic:Feature={
   properties:{trip:next.rawTrip as Obj,
    last_position:{state_position:next.state,last_stop:next.lastStop,next_stop:next.nextStop}}
  };
  const previous=readLastSeen(active[0],active[1]);
  const remembered:LastSeen={
   line:next.line,order:next.order,vehicle:next.vehicle||currentVehicle,tripId:next.tripId,
   lastSeenAt:Date.now(),lastPositionAt:next.observedAt??null,
   lon:previous?.lon??null,lat:previous?.lat??null,
   lastStop:'',nextStop:'',state:next.state,route:next.line
  };
  saveLastSeen(remembered);
  handoffFallbackRef.current={target:target.join('/'),vehicle:next.vehicle||currentVehicle,feature:synthetic,until:Date.now()+180000};
  setLastHandoff({from,to:target.join('/'),vehicle:next.vehicle||currentVehicle,tripId:next.tripId,reason,time:Date.now()});
  recorder.follow(next.line,next.order,next.tripId,reason);
  setSelectedTrip('');setManual(null);setExpanded(false);
  setFeatures([synthetic]);setLastSeen(remembered);setLastFetch(Date.now());
  setQuery(target.join('/'));
  save(ACTIVE_KEY,JSON.stringify({line:next.line,order:next.order,expires:Date.now()+ACTIVE_TTL,
   handoff:{from,to:target.join('/'),vehicle:next.vehicle||currentVehicle,tripId:next.tripId,reason,time:Date.now()}}));
  setActive(target);
 // A different active route context supersedes this effect.
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[handoffReady,active?.[0],active?.[1],tripId,plannedHandoff?.next.tripId]);
}
