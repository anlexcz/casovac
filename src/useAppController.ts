import {trackingPresentation} from './trackingPresentation.ts';
import {freshFeature,observationQuality,observationTimestamp} from './telemetry.ts';
import {useEffect,useMemo,useRef,useState} from 'react';
import {selectTrip,isBeforeTrip,stateOf,terminalTrip} from './tripSelection';
import {useTripData,countdownSeconds} from './tripData';
import {scheduledTripStart} from './tripServiceDate.ts';
import {useChainTracking} from './useChainTracking';
import {useOrderLookup} from './useOrderLookup';
import {departureForHandoff} from './chainHandoff';
import {usePosition} from './position';
import {useDepartureDetection} from './departure';
import {useRecorder} from './recorder';
import {remoteEstimate} from './remoteTracking';
import {useRemoteProgress} from './remoteProgress';
import type {RemoteHistory} from './remoteTracking';
import {distanceMeters} from './position';
import {useOnboardMode} from './onboard';
import {readLastSeen,saveLastSeen,extractRecordedVehicle,saveLastSeenForService} from './lastSeen';
import type {LastSeen} from './lastSeen';
import {path,text,selectedTripId,vehicleId,routeOf} from './featureUtils';
import {serviceFromFeature,unverifiedService,observeService,operatingDate,matchesCurrent,attachTripDate,savedTripDate,clearTripDateEvidence} from './trackedService';
import type {TrackedService} from './trackedService';
import {useChainHandoff} from './useChainHandoff';
import type {Feature} from './featureUtils';
import {useVehicleTracking} from './useVehicleTracking';
import {useCoreDutyTracking} from './useCoreDutyTracking';
import {serviceKey} from './trackedService';
import {useGpsTracking} from './useGpsTracking';
import {usePlannedHeadways} from './usePlannedHeadways.ts';
import {usePlannedPeerPositions} from './usePlannedPeerPositions.ts';
import {gpsHeadwayDelay} from './gpsHeadwayDelay.ts';
import {resolvePlannedLiveHeadways} from './plannedLiveHeadways.ts';
import {useStopNeighbours} from './useStopNeighbours';
import {useAutoPlatformPlan} from './useAutoPlatformPlan.ts';
import {onlyPreviouslySharedPeers} from './autoNeighbourNovelty.ts';
import {pickAutoPlatform,confirmedBeyondStop,platformMarkers} from './autoPlatformLifecycle.ts';
import {DEFAULT_NEIGHBOUR_SETTINGS} from './stopNeighbours';
import type {NeighbourSettings} from './stopNeighbours';
export {vehicleId} from './featureUtils';


import {TOKEN_KEY,ROUTE_KEY,ACTIVE_KEY,ACTIVE_TTL,recentTracking,stored,save,restoreTrackedService,storeTrackedService} from './trackingStorage';
export const parseOrder=(q:string):[string,string]|null=>{
 const match=/^(\d{1,3})\s*\/\s*(\d{1,4})$/.exec(q.trim());
 return match?[match[1],match[2]]:null;
};
export function useAppController(){
 const [token,setToken]=useState(()=>stored(TOKEN_KEY));
 const [rememberToken,setRememberToken]=useState(()=>!!stored(TOKEN_KEY));
 const [tokenVisible,setTokenVisible]=useState(false);
 const [settings,setSettings]=useState(false);
 const [query,setQuery]=useState(()=>stored(ROUTE_KEY));
 const [active,setActive]=useState<[string,string]|null>(()=>stored(TOKEN_KEY)?recentTracking():null);
 const [trackedService,setTrackedService]=useState<TrackedService|null>(()=>stored(TOKEN_KEY)?restoreTrackedService():null);
 const [diagnostics,setDiagnostics]=useState(false);
 const [debugEnabled,setDebugEnabled]=useState(()=>stored('casovac:debug-enabled:v1')==='true');
 useEffect(()=>{save('casovac:debug-enabled:v1',String(debugEnabled));if(!debugEnabled)setDiagnostics(false);},[debugEnabled]);
 const [showHeadways,setShowHeadways]=useState(()=>stored('casovac:show-headways:v1')!=='false');
 const [neighbourSettings,setNeighbourSettings]=useState<NeighbourSettings>(()=>{
  try{
   const json=JSON.parse(stored('casovac:neighbour-settings:v1')) as Partial<NeighbourSettings>;
   return {...DEFAULT_NEIGHBOUR_SETTINGS,enabled:typeof json?.enabled==='boolean'?json.enabled:DEFAULT_NEIGHBOUR_SETTINGS.enabled,
    mode:json?.mode==='off'||json?.mode==='all'||json?.mode==='important'?json.mode:DEFAULT_NEIGHBOUR_SETTINGS.mode,
    colourOrder:typeof json?.colourOrder==='boolean'?json.colourOrder:DEFAULT_NEIGHBOUR_SETTINGS.colourOrder};
  }catch{return DEFAULT_NEIGHBOUR_SETTINGS;}
 });
 const [neighbourIndex,setNeighbourIndex]=useState<number|null>(null);
 const [pinnedAutoNeighbour,setPinnedAutoNeighbour]=useState<{tripId:string;index:number}|null>(null);
 useEffect(()=>{save('casovac:neighbour-settings:v1',JSON.stringify(neighbourSettings));},[neighbourSettings]);
 const updateNeighbourSettings=(patch:Partial<NeighbourSettings>)=>
  setNeighbourSettings(old=>({...old,...patch}));

 useEffect(()=>{save('casovac:show-headways:v1',showHeadways?'true':'false');},[showHeadways]);
 const [selectedTrip,setSelectedTrip]=useState('');
 const [manual,setManual]=useState<number|null>(null);
 const [expanded,setExpanded]=useState(false);
 const [editing,setEditing]=useState(false);
 const [submittedLookup,setSubmittedLookup]=useState('');
 const [lookupNonce,setLookupNonce]=useState(0);
 const submitLookup=()=>{
  setSubmittedLookup(query.trim());
  setLookupNonce(value=>value+1);
 };
 const resetLookup=()=>setSubmittedLookup('');
 const [lastSeen,setLastSeen]=useState<LastSeen|null>(null);
 const [lastHandoff,setLastHandoff]=useState<{from:string;to:string;vehicle:string;tripId:string;reason:string;time:number}|null>(()=>{
  try{
   const saved=JSON.parse(stored(ACTIVE_KEY)) as {line?:string;order?:string;expires?:number;handoff?:{from:string;to:string;vehicle:string;tripId:string;reason:string;time:number}};
   const handoff=saved.handoff;
   return saved.expires&&saved.expires>Date.now()&&handoff&&handoff.to===saved.line+'/'+saved.order?handoff:null;
  }catch{return null;}
 });
 const [error,setError]=useState('');
 const [now,setNow]=useState(Date.now());
 const handoffFallbackRef=useRef<{target:string;vehicle:string;feature:Feature;until:number}|null>(null);
 const recorder=useRecorder();
 const {gpsWanted,setGpsWanted,gps,gpsError,toggleGPS}=useGpsTracking(recorder.gps);
 const recordDecisionRef=useRef(recorder.decision);recordDecisionRef.current=recorder.decision;
 const lastDecisionRef=useRef('');
 const historyRef=useRef<{previous:RemoteHistory|null;current:RemoteHistory|null}>({previous:null,current:null});

 useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(timer);},[]);
 useEffect(()=>{save(ROUTE_KEY,query.trim());},[query]);
 const lookupConfirmed=!!submittedLookup&&submittedLookup===query.trim();
 const {lookup,lookupLine,lookupOrder,queryKind,queryVehicle,results,lookupReady,searchingAcrossRoutes,stopNames}=useOrderLookup(
  lookupConfirmed?submittedLookup:'',editing&&lookupConfirmed,token,now,lookupNonce);
 useEffect(()=>{if(active&&token.trim()){
  // Refresh only when a route is actively selected; do not keep extending on refresh.
  const raw=stored(ACTIVE_KEY);let storedRoute:null|{line:string;order:string;expires:number}=null;
  try{storedRoute=raw?JSON.parse(raw):null;}catch{/* expired or corrupt */}
  if(!storedRoute||storedRoute.line!==active[0]||storedRoute.order!==active[1]||storedRoute.expires<Date.now()){
   save(ACTIVE_KEY,JSON.stringify({line:active[0],order:active[1],expires:Date.now()+ACTIVE_TTL}));
  }
 }},[active,token]);
 useEffect(()=>{
  if(!active)return;
  const storedValue=readLastSeen(active[0],active[1]);
  const recorded=extractRecordedVehicle(recorder.session,active[0],active[1]);
  setLastSeen(storedValue&&recorded?storedValue.lastSeenAt>=recorded.lastSeenAt?storedValue:recorded:storedValue??recorded);
 },[active?.[0],active?.[1],recorder.session?.id]);
 useEffect(()=>{if(rememberToken)save(TOKEN_KEY,token.trim());else save(TOKEN_KEY,'');},[rememberToken,token]);


 const {telemetryStats,communicationFailures,resetConfirmed,features,setFeatures,lastFetch,setLastFetch,queryMode,relatedVehicle,terminalCandidates,loading,pollStartedAt,cycleStats,livePositionStore,peerRefresh,neighbourPulse}=useVehicleTracking({active,trackedService,token,recorder,gps,setLastSeen,setError,handoffFallbackRef});


 const resolved=active?selectTrip(features,active[0],active[1],now,lastSeen?.vehicle):null;
 const matches=resolved?.matches??[];
 const candidateFeature=selectedTrip?features.find(f=>selectedTripId(f)===selectedTrip)??null:resolved?.feature??null;
 const chosen=candidateFeature;
 const tripId=chosen?selectedTripId(chosen):'';
 // Step C: keep the stable duty next to (not instead of) the legacy live
 // line/order tracker. Never overwrite a verified origin with a different one.
 useEffect(()=>{
  if(!active||!chosen||selectedTrip||!freshFeature(chosen,Date.now()))return;
  setTrackedService(previous=>{
   const sameCurrent=!!previous&&matchesCurrent(previous,active[0],active[1]);
   const confirmedHandoff=lastHandoff?.to===active.join('/')&&
    previous?.sequenceId===active[1];
   if(previous&&!sameCurrent&&!confirmedHandoff)return previous;
   const updated=observeService(previous,chosen,previous?.serviceDate??operatingDate(Date.now()),
    active[0],active[1]);
   return updated&&JSON.stringify(updated)!==JSON.stringify(previous)?updated:previous;
  });
 },[active?.[0],active?.[1],tripId,chosen,lastHandoff?.to,selectedTrip]);
 useEffect(()=>{
  if(!active||!trackedService||!matchesCurrent(trackedService,active[0],active[1]))return;
  // Do not extend the expiration on each API poll.
  const raw=stored(ACTIVE_KEY);
  try{const v=JSON.parse(raw) as {expires?:number;line?:string;order?:string};
   if(v.expires&&v.expires>Date.now()&&v.line===active[0]&&v.order===active[1])storeTrackedService(trackedService,v.expires);
  }catch{/* No matching unexpired active selection. */}
 },[trackedService,active?.[0],active?.[1]]);
 useEffect(()=>{
  if(!chosen||!trackedService?.verified||!active||
   !matchesCurrent(trackedService,active[0],active[1]))return;
  const last=readLastSeen(active[0],active[1]);
  if(last)saveLastSeenForService(trackedService,last);
 },[tripId,trackedService?.originRoute,trackedService?.sequenceId,active?.[0],active?.[1],lastSeen?.vehicle]);

 // The selection's calendar date identifies the tracking session, not
 // necessarily the GTFS service day. Resolve the exact trip from its live start.
 const startScope=[tripId,chosen?routeOf(chosen):'',active?.join('/')??'',selectedTrip].join('|');
 const rememberedStart=useRef<{scope:string;timestamp:number}|null>(null);
 const observedStart=scheduledTripStart(chosen);
 const route=chosen?routeOf(chosen):'';
 const sameSelection=!!active&&!!trackedService&&matchesCurrent(trackedService,active[0],active[1]);
 const retainedEvidence=sameSelection&&!selectedTrip?
  savedTripDate(trackedService,tripId||trackedService!.currentTripId||'',route||trackedService!.currentRoute,observedStart):null;
 if(tripId&&observedStart!==null)rememberedStart.current={scope:startScope,timestamp:observedStart};
 const tripStartMs=observedStart??(rememberedStart.current?.scope===startScope?rememberedStart.current.timestamp:null)??retainedEvidence?.start??null;
 const trip=useTripData(tripId,token.trim(),'',route,tripStartMs);
 const {chainDiagnostic,plannedHandoff,nextTrip,previousTrip,previousPartner,continuity,previousContinuity}=useChainTracking({
  active,chosen,lastSeen,features,token,tripId,trip,selectedTrip,recordChain:recorder.chain
 });
 // Persist corroborated evidence in the existing unexpired tracked-service
 // record. Manual trip inspection can never rewrite the tracked duty.
 useEffect(()=>{
  if(!sameSelection||selectedTrip||!tripId||tripStartMs===null||trip.loading||!trip.stops.length)return;
  setTrackedService(previous=>{
   if(!previous||previous.currentTripId!==tripId||previous.currentRoute!==route)return previous;
   return trip.serviceDate?attachTripDate(previous,tripId,route,trip.serviceDate,tripStartMs,trip.stops[0]):
    clearTripDateEvidence(previous);
  });
 },[sameSelection,trackedService?.currentTripId,selectedTrip,tripId,route,trip.serviceDate,tripStartMs,trip.stops,trip.loading]);
 const planTripId=tripId||(retainedEvidence?.tripId??'');
 // Offline restart restores the exact last trip's day, not its live position.
 // If a new live trip is present it must resolve independently.
 const planDate=tripId?trip.serviceDate:retainedEvidence?.date??'';
 // With an absolute start but conflicting or absent timetable evidence,
 // suppress a misleading guessed countdown. No timestamp -> legacy display
 // estimate in Prague only, never a service date for a data lookup.
 const canEstimateDate=tripStartMs===null;
 const plannedReferenceStopId=String(path(chosen,'properties.last_position.next_stop.id')??'');
 const plannedHeadways=usePlannedHeadways({enabled:showHeadways&&!!active,
  tripId:planTripId,date:planDate,referenceStopId:plannedReferenceStopId,nowMs:now});
 const peerPositions=usePlannedPeerPositions({livePositionStore,peerRefresh,
  enabled:showHeadways&&!!active,planned:plannedHeadways.data,
  features,token:token.trim(),now,date:planDate
 });

 const age=lastFetch===null?null:Math.max(0,Math.floor((now-lastFetch)/1000));
 const gpsAge=gps?Math.max(0,Math.floor((now-gps.timestamp)/1000)):null;
 const coords=chosen?.geometry?.coordinates;
 const vehicleCoords:[number,number]|null=Array.isArray(coords)&&coords.length>=2&&Number.isFinite(Number(coords[0]))&&Number.isFinite(Number(coords[1]))?[Number(coords[0]),Number(coords[1])]:null;
 const nextStopId=text(path(chosen,'properties.last_position.next_stop.id')??path(chosen,'properties.last_position.next_stop'));
 const pos=usePosition(trip.stops,tripId,nextStopId,gps,vehicleCoords,age,now);
 const remote=remoteEstimate({feature:chosen??null,stops:trip.stops,raw:trip.raw,tripId,fetchedAt:lastFetch,now,history:historyRef.current.previous});
 const sourceAge=remote.sourceAge;
 const onboard=useOnboardMode({vehicleId:chosen?vehicleId(chosen):'',wanted:gpsWanted,gps,vehicle:vehicleCoords,raw:trip.raw,
  now,sourceAge,apiAge:age});
 const compatible=onboard.paired;
 useEffect(()=>{
  const timestamp=remote.sourceTimestamp,metres=remote.vehicleProgress;
  if(!tripId||timestamp===null||metres===null||!vehicleCoords)return;
  const current=historyRef.current.current;
  if(!freshFeature(chosen,Date.now())||current&&current.tripId===tripId&&current.time>=timestamp)return;
  historyRef.current={
   previous:current?.tripId===tripId?current:null,
   current:{tripId,time:timestamp,metres,lon:vehicleCoords[0],lat:vehicleCoords[1]}
  };
 },[tripId,remote.sourceTimestamp,remote.vehicleProgress,vehicleCoords?.[0],vehicleCoords?.[1]]);
 const departureDetection=useDepartureDetection({tripId,stops:trip.stops,raw:trip.raw,gps:compatible?gps:null,
  vehicle:vehicleCoords,vehicleAge:age,paired:compatible,now,baseIndex:remote.index??pos.baseIndex,manualIndex:manual});
 useEffect(()=>{
  if(trip.tripId&&trip.stops.length&&trip.raw)recorder.trip(trip.tripId,trip.stops,trip.raw);
 // Record GTFS once per trip, not once per render.
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[trip.tripId,trip.raw,trip.stops.length,recorder.session?.id]);
 const position=manual??(compatible?(departureDetection.phase==='waiting'?remote.index??pos.confirmedIndex??pos.baseIndex:departureDetection.displayIndex):remote.index);
 const destination=trip.headsign||'Směr nezjištěn';
 const firstStop=trip.stops[0];
 const firstStopDistance=firstStop&&vehicleCoords&&firstStop.lat!==null&&firstStop.lon!==null?
  distanceMeters(vehicleCoords[1],vehicleCoords[0],firstStop.lat,firstStop.lon):null;
 const firstDeparture=firstStop?countdownSeconds(firstStop.departure||firstStop.arrival,now,trip.serviceDate,canEstimateDate):null;
 const lifecycle=chosen?stateOf(chosen):'unknown';
 const preparatory=!!chosen&&isBeforeTrip(chosen)&&terminalTrip(chosen,now);
 const firstStopWaiting=!!chosen&&!!firstStop&&
  (remote.vehicleState==='at_stop'||isBeforeTrip(chosen))&&
  (remote.previousIndex===0||remote.nextIndex===0||preparatory)&&
  (remote.previousIndex===0||firstStopDistance===null||firstStopDistance<=200)&&
  firstDeparture!==null&&firstDeparture>-1800&&firstDeparture<=7200;
 // At the origin, at_stop can announce the following stop before actual departure.
 // Prefer the local GPS detector when paired, otherwise wait for on_track.
 const departedRef=useRef<{tripId:string;confirmed:boolean}>({tripId:'',confirmed:false});
 if(departedRef.current.tripId!==tripId)departedRef.current={tripId,confirmed:false};
 if((departureDetection.phase==='left'&&departureDetection.displayIndex!==null&&departureDetection.displayIndex>0)||
    (remote.vehicleState==='on_track'&&remote.nextIndex!==null&&remote.nextIndex>=1)||
    (remote.previousIndex!==null&&remote.previousIndex>=1))departedRef.current.confirmed=true;
 const hasDeparted=departedRef.current.confirmed;
 const terminalWaiting=manual===null&&!hasDeparted&&(preparatory||firstStopWaiting)&&
  !!firstStop&& (isBeforeTrip(chosen!)||lifecycle==='at_stop');
 const remoteProgress=useRemoteProgress({tripId,stops:trip.stops,remote,vehicle:chosen,now,terminalWaiting,serviceDate:trip.serviceDate});
 const terminalRegistered=terminalWaiting&&!!chosen&&freshFeature(chosen,now)&&!isBeforeTrip(chosen)&&remote.vehicleState==='at_stop'&&(remote.previousIndex===0||remote.nextIndex===0);
 const terminalName=terminalWaiting?firstStop?.name??null:null;
 const departureEvidence=departureForHandoff({
  remote,progress:remoteProgress,gpsDeparture:departureDetection,
  stopsCount:trip.stops.length,apiAge:age,now,sourceTripState:lifecycle
 });
 useChainHandoff({
  enabled:!trackedService?.verified,active,chosen,plannedHandoff,continuity,nextTrip,trip,tripId,manual,
  confirmedIndex:remoteProgress.confirmedIndex,currentTripState:lifecycle,
  handoffFallbackRef,recorder,setLastHandoff,setSelectedTrip,setManual,setExpanded,
  setFeatures,setLastSeen,setLastFetch,setQuery,setActive
 });
 const coreTracking=useCoreDutyTracking(trackedService,token,chosen??null);
 const coreCandidate=coreTracking.decision.candidate;
 const coreKey=trackedService?serviceKey(trackedService):null;
 // The normal per-line 20s poll remains the main data source. The slower
 // fleet-wide poll is only allowed to move us to a DIFFERENT route when the
 // origin+sequence is proved by fresh, unique ACTIVE telemetry.
 useEffect(()=>{
  if(!active||!trackedService?.verified||!coreKey||coreTracking.key!==coreKey||
   !coreCandidate||!token.trim())return;
  if(coreCandidate.route===active[0]&&coreCandidate.order===active[1])return;
  if(coreCandidate.order!==trackedService.sequenceId)return;
  if(!freshFeature(coreCandidate.feature,Date.now()))return;
  if(lastSeen?.lastPositionAt!=null&&coreCandidate.observedAt<=lastSeen.lastPositionAt)return;
  if(selectedTrip||manual!==null)return; // don't interrupt a manual trip/stop
  const nextService=observeService(trackedService,coreCandidate.feature,
   trackedService.serviceDate,coreCandidate.route,coreCandidate.order);
  if(!nextService||serviceKey(nextService)!==coreKey)return;
  const target:[string,string]=[coreCandidate.route,coreCandidate.order];
  const from=active.join('/'),to=target.join('/');
  const reason='Ověřené kmenové pořadí '+trackedService.originRoute+'/'+trackedService.sequenceId+
   ': živý výkon přešel z '+from+' na '+to+'.';
  const coordinates=coreCandidate.feature.geometry?.coordinates;
  const coords=Array.isArray(coordinates)&&coordinates.length>=2?coordinates:null;
  const remembered:LastSeen={
   line:target[0],order:target[1],vehicle:coreCandidate.vehicle,tripId:coreCandidate.tripId,
   lastSeenAt:Date.now(),lastPositionAt:coreCandidate.observedAt,
   lon:coords&&Number.isFinite(Number(coords[0]))?Number(coords[0]):null,
   lat:coords&&Number.isFinite(Number(coords[1]))?Number(coords[1]):null,
   lastStop:'',nextStop:'',state:coreCandidate.state,route:target[0]
  };
  // Persist both identities with the SAME preexisting expiry. Never extend a
  // previous session merely because the current line changed.
  let expires=Date.now()+ACTIVE_TTL;
  try{
   const saved=JSON.parse(stored(ACTIVE_KEY)) as {expires?:number};
   if(saved.expires&&saved.expires>Date.now())expires=saved.expires;
  }catch{/* existing v1 missing */}
  storeTrackedService(nextService,expires);
  save(ACTIVE_KEY,JSON.stringify({line:target[0],order:target[1],expires,
   handoff:{from,to,vehicle:coreCandidate.vehicle,tripId:coreCandidate.tripId,
    reason,time:Date.now()}}));
  saveLastSeen(remembered);saveLastSeenForService(nextService,remembered);
  setTrackedService(nextService);setLastSeen(remembered);
  setLastHandoff({from,to,vehicle:coreCandidate.vehicle,tripId:coreCandidate.tripId,
   reason,time:Date.now()});
  recorder.follow(target[0],target[1],coreCandidate.tripId,reason);
  setSelectedTrip('');setManual(null);setExpanded(false);
  setNeighbourIndex(null);setPinnedAutoNeighbour(null);
  handoffFallbackRef.current=null;
  setFeatures([coreCandidate.feature]);setLastFetch(Date.now());
  setQuery(to);setError('');setActive(target);
 // Deliberately keyed by candidate identity, not every clock render.
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[coreTracking.key,coreCandidate?.tripId,coreCandidate?.route,
  coreCandidate?.observedAt,coreKey,active?.[0],active?.[1],selectedTrip,manual]);
 const progressFloor=useRef<{tripId:string;index:number|null}>({tripId:'',index:null});
 if(progressFloor.current.tripId!==tripId)progressFloor.current={tripId,index:null};
 const proposedIndex=compatible?(position??remoteProgress.index):remoteProgress.index;
 const staleProgress=observationQuality(remote.sourceTimestamp,now)!=='fresh';
 const automaticIndex=staleProgress&&progressFloor.current.index!==null?
  Math.max(progressFloor.current.index,compatible?(proposedIndex??0):0):proposedIndex;
 const displayedIndex=terminalWaiting?0:manual??automaticIndex;
 if(manual===null&&displayedIndex!==null)progressFloor.current.index=displayedIndex;
 // Visual identity can switch at the shared boundary without changing the
 // tracked trip. The physical handoff still follows live telemetry.
 const atChainBoundary=!!continuity.ok&&!!plannedHandoff&&!!nextTrip.stops.length&&
  displayedIndex!==null&&displayedIndex>=trip.stops.length-1;
 const visualLine=atChainBoundary?plannedHandoff.next.line:active?.[0]??'';
 const visualOrder=atChainBoundary?(plannedHandoff.next.order||'?'):active?.[1]??'';
 const visualDestination=atChainBoundary?nextTrip.headsign||destination:destination;
 // Phase 5B: static platform relevance belongs to the daily GTFS bundle;
 // dynamic telemetry decides when the driver can inspect it safely.
 const autoPlan=useAutoPlatformPlan(tripId,planDate,
  neighbourSettings.enabled&&neighbourSettings.mode!=='off'&&!!active);
 const autoPlatformMarkers=useMemo(()=>autoPlan.ready?
  platformMarkers(trip.stops,autoPlan.entries,autoPlan.stopMap):{},
  [autoPlan.ready,autoPlan.entries,autoPlan.stopMap,trip.stops]);
 const evidence={
  state:remote.vehicleState,previousIndex:remote.previousIndex,nextIndex:remote.nextIndex,
  fresh:remote.status==='confirmed'&&remote.apiAge!==null&&remote.apiAge<=60&&
   remote.sourceAge!==null&&remote.sourceAge<=90
 };
 const liveDelayRaw=path(chosen,'properties.last_position.delay.actual');
 const liveDelaySeconds=typeof liveDelayRaw==='number'&&Number.isFinite(liveDelayRaw)&&
  Math.abs(liveDelayRaw)<3600&&evidence.fresh?liveDelayRaw:0;
 const remainingTo=(index:number)=>{
  const stop=trip.stops[index],scheduled=stop?.arrival||stop?.departure||'';
  const planned=scheduled?countdownSeconds(scheduled,now,trip.serviceDate,canEstimateDate):null;
  return planned===null?null:planned+liveDelaySeconds;
 };
 // Inspecting a manually selected timetable stop must never masquerade as
 // real tram progress and trigger an unrelated automatic panel.
 const autoTravelIndex=manual===null&&!selectedTrip?displayedIndex:null;
 const autoScope=planDate+'|'+tripId;
 const [skippedAuto,setSkippedAuto]=useState<{scope:string;indices:Map<number,number>}>({scope:'',indices:new Map()});
 const excludedIndices=neighbourSettings.mode==='important'&&skippedAuto.scope===autoScope?new Set([...skippedAuto.indices].filter(([,at])=>now-at<30000).map(([index])=>index)):undefined;
 const autoTarget=autoPlan.ready&&freshFeature(chosen,now)&&!error?pickAutoPlatform({
  stops:trip.stops,currentIndex:autoTravelIndex,entries:autoPlan.entries,
  stopMap:autoPlan.stopMap,evidence,mode:neighbourSettings.mode,excludedIndices,
  remainingToCurrent:autoTravelIndex===null?null:remainingTo(autoTravelIndex),
  remainingToTarget:remainingTo,leadSeconds:30
 }):null;
 // Resolve the next target ahead of time for static GTFS/peer-history warmup.
 // This does not affect the later automatic OPEN threshold.
 const autoPrefetchTarget=autoPlan.ready?pickAutoPlatform({
  stops:trip.stops,currentIndex:autoTravelIndex,entries:autoPlan.entries,
  stopMap:autoPlan.stopMap,evidence,mode:neighbourSettings.mode,excludedIndices,
  remainingToCurrent:null,remainingToTarget:remainingTo,
  leadSeconds:30,prefetchOnly:true
 }):null;
 const autoNeighbourReady=autoTarget!==null;
 // Adjacent joining stops: change target only once actual arrival at the
 // previous joined platform is confirmed. Otherwise keep the existing panel.
 const transferAuto=false;
 const pinnedStillActive=neighbourSettings.enabled&&neighbourSettings.mode!=='off'&&pinnedAutoNeighbour?.tripId===tripId&&
  !confirmedBeyondStop(evidence,pinnedAutoNeighbour.index);
 const effectivePinnedAutoIndex=pinnedStillActive?pinnedAutoNeighbour!.index:null;
 const effectiveAutoNeighbourIndex=effectivePinnedAutoIndex??autoTarget?.index??autoPrefetchTarget?.index??null;
 // Manual inspection remains open until explicitly closed or the trip changes.
 const stopNeighbours=useStopNeighbours({livePositionStore,neighbourPulse,
  enabled:neighbourSettings.enabled&&!!active,token:token.trim(),now,
  ownFeature:chosen,ownTripId:tripId,stops:trip.stops,rawTrip:trip.raw,knownFeatures:features,staticDate:planDate,currentIndex:displayedIndex,
  requestedIndex:neighbourIndex??effectiveAutoNeighbourIndex,settings:neighbourSettings,
  panelActive:!settings&&!diagnostics&&(neighbourIndex!==null||effectivePinnedAutoIndex!==null),
  prefetchActive:neighbourSettings.mode!=='off'&&!settings&&!diagnostics&&autoTravelIndex!==null&&(autoTarget!==null||autoPrefetchTarget!==null)
 });
 useEffect(()=>{
  const index=effectiveAutoNeighbourIndex,result=stopNeighbours.result;
  if(neighbourSettings.mode!=='important'||neighbourIndex!==null||effectivePinnedAutoIndex!==null||index===null||!result||!stopNeighbours.complete||stopNeighbours.loading||stopNeighbours.error||stopNeighbours.liveIncomplete)return;
  if(result.stopId!==stopNeighbours.gate.selectedStopId)return;
  if(result.rows.length&&!onlyPreviouslySharedPeers(result,trip.stops[index-1],autoPlan.stopMap))return;
  setSkippedAuto(old=>{
   if(old.scope===autoScope&&(old.indices.get(index)??0)>Date.now()-30000)return old;
   return {scope:autoScope,indices:new Map([...(old.scope===autoScope?old.indices:[]),[index,Date.now()]])};
  });
 },[autoScope,effectiveAutoNeighbourIndex,effectivePinnedAutoIndex,neighbourIndex,neighbourSettings.mode,stopNeighbours.result,stopNeighbours.complete,stopNeighbours.loading,stopNeighbours.error,stopNeighbours.liveIncomplete,stopNeighbours.gate.selectedStopId,trip.stops,autoPlan.stopMap]);
 const highlightedStop=displayedIndex!==null?trip.stops[displayedIndex]:undefined;
 const highlightedTime=highlightedStop?.departure||highlightedStop?.arrival||'';
 // Always calculate from the very same stop we display, including retained
 // or corrected remote progress, GPS, terminal layover and manual selection.
 const highlightedRemaining=highlightedTime?countdownSeconds(highlightedTime,now,trip.serviceDate,canEstimateDate):null;
 const gpsDepartureStop=departureDetection.displayIndex!==null?trip.stops[departureDetection.displayIndex-1]:undefined;
 const ownGpsDelay=gpsHeadwayDelay({paired:compatible,manual:manual!==null||!!selectedTrip,date:trip.serviceDate,scheduled:gpsDepartureStop?.departure||gpsDepartureStop?.arrival||'',confirmedAt:departureDetection.confirmedDepartureAt,now,sourceTimestamp:remote.sourceTimestamp});
 const plannedLiveHeadways=resolvePlannedLiveHeadways({
  planned:plannedHeadways.data,selected:chosen,features:peerPositions.features,now,
  tripIds:peerPositions.tripIds,sideFeatures:peerPositions.sideFeatures,historical:peerPositions.historicalFeatures,ownGpsDelay
 });
 const headwayDiagnosticRef=useRef('');
 useEffect(()=>{
  if(!active||recorder.session?.state!=='recording'){headwayDiagnosticRef.current='';return;}
  const sides=(['ahead','behind'] as const).map(side=>{
   const measurement=plannedLiveHeadways[side];
   const feature=peerPositions.sideFeatures[side]??peerPositions.historicalFeatures[side];
   const observedAt=feature?observationTimestamp(feature):null;
   return {side,tripId:feature?selectedTripId(feature):peerPositions.tripIds[side],dutyId:peerPositions.dutyIds[side],
    phase:peerPositions.phases[side],status:peerPositions.status[side],reason:peerPositions.reasons[side],
    observedAt,quality:observationQuality(observedAt,now),retained:!peerPositions.sideFeatures[side]&&!!feature,
    seconds:measurement?.seconds??null,ownObservedAt:measurement?.ownObservedAt??null,peerObservedAt:measurement?.peerObservedAt??null};
  });
  const payload={type:'headway-decision',tripId,ownGpsDelay,sides};
  const key=JSON.stringify(payload);
  if(key===headwayDiagnosticRef.current)return;
  headwayDiagnosticRef.current=key;recordDecisionRef.current(payload);
 },[active,recorder.session?.id,recorder.session?.state,tripId,ownGpsDelay,plannedLiveHeadways,peerPositions,now]);
 const historyQualityRef=useRef('');
 const dataState=trackingPresentation({now,sourceTimestamp:remote.sourceTimestamp,lastFetch,error,loading,
  hasVehicle:!!chosen,hasStop:!!highlightedStop,manual:manual!==null||!!selectedTrip,onboard:compatible,
  confidence:remoteProgress.confidence,dateVerified:!!trip.serviceDate});
 const telemetryQuality=observationQuality(remote.sourceTimestamp,now);
 const statusColor=communicationFailures>=3?'statusRed':telemetryQuality==='fresh'?'statusGreen':telemetryQuality==='last-known'?'statusAmber':'statusGray';
 useEffect(()=>{
  if(!active||recorder.session?.state!=='recording'){historyQualityRef.current='';return;}
  const key=active.join('/')+':'+telemetryQuality;
  if(historyQualityRef.current===key)return;
  const previous=historyQualityRef.current;historyQualityRef.current=key;
  recordDecisionRef.current({type:'telemetry-quality',service:active.join('/'),previous:previous.split(':').pop()||null,quality:telemetryQuality,sourceTimestamp:remote.sourceTimestamp});
 },[active,telemetryQuality,recorder.session?.id,recorder.session?.state]);
 const statusDescription=(communicationFailures>=3?'Porucha komunikace · '+communicationFailures+' neúspěšných požadavků':telemetryQuality==='fresh'?'Aktuální data':telemetryQuality==='last-known'?'Stárnoucí data':'Zastaralá nebo nedostupná data')+' · '+dataState.detail;
 useEffect(()=>{
  const recordActive=recorder.session?.state==='recording'&&active&&(
   recorder.session.target.line===active[0]&&recorder.session.target.order===active[1]||
   recorder.session.aliases?.includes(active.join('/')));
  if(!recordActive){lastDecisionRef.current='';return;}
  const summary={tripId,vehicle:chosen?vehicleId(chosen):null,queryMode,
   mode:onboard.mode,paired:compatible,gap:onboard.gap,routeGap:onboard.routeGap,
   reason:onboard.reason,remoteSource:remote.source,remoteState:remote.status,
   vehicleState:remote.vehicleState,lastStopSequence:remote.previousIndex===null?null:trip.stops[remote.previousIndex]?.sequence??null,
   nextStopSequence:remote.nextIndex===null?null:trip.stops[remote.nextIndex]?.sequence??null,
   currentIndex:displayedIndex,stopName:highlightedStop?.name??null,remotePrediction:remoteProgress.predicted,
   predictionReason:remoteProgress.reason,remoteConfidence:remoteProgress.confidence,remoteConfirmedIndex:remoteProgress.confirmedIndex,predictionAgeSeconds:remoteProgress.atStopAge,
   predictionThresholdSeconds:remoteProgress.threshold,departurePhase:departureDetection.phase,
   departureLastSwitch:departureDetection.lastSwitch,terminalWaiting,terminalName,
   sourceAgeSeconds:remote.sourceAge};
  const signature=JSON.stringify({...summary,gap:null,routeGap:null,sourceAgeSeconds:null,reason:null});
  if(lastDecisionRef.current===signature)return;
  lastDecisionRef.current=signature;
  recordDecisionRef.current(summary);
 // State transitions only: no event on every clock tick or GPS metre.
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[recorder.session?.id,recorder.session?.state,tripId,chosen,queryMode,onboard.mode,
    compatible,remote.source,remote.status,remote.vehicleState,remote.previousIndex,
    remote.nextIndex,displayedIndex,remoteProgress.predicted,remoteProgress.confidence,remoteProgress.confirmedIndex,departureDetection.phase,departureDetection.lastSwitch,terminalWaiting]);
 function start(value=query){
  const parsed=parseOrder(value);if(!parsed){setError('Zadej linku a pořadí, například 25/5.');return;}
  if(!token.trim()){setSettings(true);setError('Nejdřív vlož API klíč v Nastavení.');return;}
  setQuery(parsed[0]+'/'+parsed[1]);
  const selected=results.find(item=>item.line===parsed[0]&&item.order===parsed[1]&&!item.ambiguous);
  const observed=selected?lookup.items.find(item=>selectedTripId(item)===selected.target.tripId&&
   routeOf(item)===parsed[0]):null;
  resetConfirmed();
  rememberedStart.current=null;
  const date=operatingDate(Date.now());
  const initial=observed?serviceFromFeature(observed,date):null;
  const nextService=initial??unverifiedService(parsed[0],parsed[1],date);
  setTrackedService(nextService);
  storeTrackedService(nextService);

  setNeighbourIndex(null);setSelectedTrip('');setManual(null);setExpanded(false);setEditing(false);setLastHandoff(null);handoffFallbackRef.current=null;
  // Reuse the already retrieved line snapshot immediately on selection.
  // The running timer shares its Golemio URL and its 20-second cache.
  const immediate=lookup.items.filter(item=>routeOf(item)===parsed[0]);
  if(immediate.length){
   setFeatures(immediate);setLastFetch(Date.now());
  }else{
   setFeatures([]);setLastFetch(null);
  }
  setError('');
  save(ACTIVE_KEY,JSON.stringify({line:parsed[0],order:parsed[1],expires:Date.now()+ACTIVE_TTL}));
  setActive(parsed);
 }
 function forget(){
  resetConfirmed();
  rememberedStart.current=null;
  setTrackedService(null);storeTrackedService(null);
  setNeighbourIndex(null);setPinnedAutoNeighbour(null);setSkippedAuto({scope:'',indices:new Map()});
  setManual(null);setExpanded(false);setEditing(false);setLastSeen(null);setLastFetch(null);setError('');setSubmittedLookup('');setGpsWanted(false);setDiagnostics(false);setTokenVisible(false);
  historyRef.current={previous:null,current:null};departedRef.current={tripId:'',confirmed:false};lastDecisionRef.current='';
  if(recorder.session?.state==='recording')recorder.stop();
  setRememberToken(false);setToken('');save(TOKEN_KEY,'');save(ACTIVE_KEY,'');setActive(null);setFeatures([]);setSelectedTrip('');setLastHandoff(null);handoffFallbackRef.current=null;setSettings(false);
 }
 function chooseTrip(id:string){setNeighbourIndex(null);setSelectedTrip(id);setManual(null);}
 return {trackedService,coreTracking,neighbourSettings,updateNeighbourSettings,neighbourIndex,setNeighbourIndex,autoNeighbourIndex:effectiveAutoNeighbourIndex,autoNeighbourReady,autoTargetIndex:autoTarget?.index??null,autoPlatformMarkers,autoPhysicalStopMap:autoPlan.stopMap,autoTransfer:transferAuto,autoEvidence:evidence,pinnedStillActive,pinnedAutoNeighbour,setPinnedAutoNeighbour,stopNeighbours,showHeadways,setShowHeadways,submitLookup,resetLookup,lookupConfirmed,plannedHeadways,plannedLiveHeadways,peerFeatures:peerPositions.features,peerSideFeatures:{ahead:peerPositions.sideFeatures.ahead??peerPositions.historicalFeatures.ahead,behind:peerPositions.sideFeatures.behind??peerPositions.historicalFeatures.behind},peerTripIds:peerPositions.tripIds,peerPositionUpdatedAt:peerPositions.updatedAt,peerPositionLoading:peerPositions.loading,peerPhases:peerPositions.phases,
 peerReasons:peerPositions.reasons,peerLastKnown:peerPositions.lastKnown,
 peerDutyIds:peerPositions.dutyIds,ownHeadwayDutyId:trackedService?.verified&&serviceKey(trackedService)?
  serviceKey(trackedService)!:'trip:'+planTripId,planDate,now,peerPositionStatus:peerPositions.status,visualLine,visualOrder,visualDestination,atChainBoundary,token,setToken,rememberToken,setRememberToken,tokenVisible,setTokenVisible,settings,setSettings,query,setQuery,active,diagnostics,setDiagnostics,debugEnabled,setDebugEnabled,dataState,selectedTrip,manual,setManual,expanded,setExpanded,editing,setEditing,features,lookup,lastFetch,queryMode,lastSeen,relatedVehicle,lastHandoff,terminalCandidates,loading,pollStartedAt,cycleStats,telemetryStats,communicationFailures,telemetryQuality,error,setError,gpsWanted,setGpsWanted,gps,gpsError,gpsAge,pos,toggleGPS,lookupLine,lookupOrder,queryKind,queryVehicle,results,lookupReady,searchingAcrossRoutes,stopNames,start,forget,chooseTrip,matches,chosen,trip,tripId,nextTrip,previousTrip,previousPartner,plannedHandoff,continuity,previousContinuity,age,nextStopId,departureDetection,remote,onboard,compatible,position,destination,terminalWaiting,terminalRegistered,terminalName,displayedIndex,highlightedStop,highlightedRemaining,statusColor,statusDescription,chainDiagnostic,departureEvidence,remoteProgress,recorder};
}
