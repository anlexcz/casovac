import {useEffect,useRef,useState} from 'react';
import type {Dispatch,MutableRefObject,SetStateAction} from 'react';
import {golemioJson} from './golemioClient';
import {OWN_VEHICLE_RETAIN_MS} from './pollingCadence.ts';
import {LiveScheduler} from './liveScheduler.ts';
import {LivePositionStore} from './livePositionStore.ts';
import {filterCoreFeatures} from './coreDutySelection.ts';
import type {TrackedService} from './trackedService.ts';
import {selectTrip,stateOf,retainActiveTrip,isActiveTrip} from './tripSelection';
import {readLastSeen,saveLastSeen,extractRecordedVehicle} from './lastSeen';
import type {LastSeen} from './lastSeen';
import {observationTimestamp,freshFeature} from './telemetry.ts';
import {path,normalize,orderOf,vehicleId,selectedTripId} from './featureUtils';
import type {Feature,Obj} from './featureUtils';
import type {GpsFix} from './position';
import type {useRecorder} from './recorder';

import {emptyTelemetryStats,observeTelemetry} from './telemetryStats.ts';
const API='https://api.golemio.cz/v2/vehiclepositions';
// Own vehicle is the highest-priority stream. Missed refreshes retain the
// last confirmed response; stale measurements must not be claimed as fresh.
export type HandoffFallback={target:string;vehicle:string;feature:Feature;until:number};
type Props={
 active:[string,string]|null;
 trackedService:TrackedService|null;
 token:string;
 recorder:ReturnType<typeof useRecorder>;
 gps:GpsFix|null;
 setLastSeen:Dispatch<SetStateAction<LastSeen|null>>;
 setError:Dispatch<SetStateAction<string>>;
 handoffFallbackRef:MutableRefObject<HandoffFallback|null>;
};
export function useVehicleTracking({active,trackedService,token,recorder,gps,setLastSeen,setError,handoffFallbackRef}:Props){
 const [telemetryStats,setTelemetryStats]=useState(()=>emptyTelemetryStats(Date.now()));
 const [features,setFeatures]=useState<Feature[]>([]);
 const [lastFetch,setLastFetch]=useState<number|null>(null);
 const [queryMode,setQueryMode]=useState('active');
 const [relatedVehicle,setRelatedVehicle]=useState<{vehicle:string;route:string;order:string;state:string;time:number}|null>(null);
 const [terminalCandidates,setTerminalCandidates]=useState<unknown[]>([]);
 const [loading,setLoading]=useState(false);
 const [communicationFailures,setCommunicationFailures]=useState(0);
 const [cycleStats,setCycleStats]=useState({started:0,finished:0,failed:0,overruns:0,lastDurationMs:0,running:false});
 const [pollStartedAt,setPollStartedAt]=useState<number|null>(null);
 const neighbourPulse=useRef<((tick:number)=>void)|null>(null);
 const peerRefresh=useRef<(()=>Promise<void>)|null>(null);
 const sharedStore=useRef(new LivePositionStore());
 const previousScanRef=useRef(0);
 const lastUsefulRef=useRef<{key:string;features:Feature[];at:number}|null>(null);
 const requestRef=useRef(0);
 const confirmedRef=useRef<{scope:string;feature:Feature|null}>({scope:'',feature:null});
 const resetConfirmed=()=>{setTelemetryStats(emptyTelemetryStats(Date.now()));confirmedRef.current={scope:'',feature:null};};
 const gpsRef=useRef<GpsFix|null>(null);
 gpsRef.current=gps;
 const recordDecisionRef=useRef(recorder.decision);recordDecisionRef.current=recorder.decision;
 const decisionSignatureRef=useRef('');
 const recordApiRef=useRef(recorder.api);recordApiRef.current=recorder.api;
 const recordErrorRef=useRef(recorder.apiError);recordErrorRef.current=recorder.apiError;
 useEffect(()=>{
  decisionSignatureRef.current='';
  setCommunicationFailures(0);
  if(!active||!token.trim()){sharedStore.current.clear();return;}
  setPollStartedAt(null);setCycleStats({started:0,finished:0,failed:0,overruns:0,lastDurationMs:0,running:false});
  const store=sharedStore.current;
  const storeGeneration=store.reset(JSON.stringify([token.trim(),active[0],active[1]]));
  lastUsefulRef.current=null;previousScanRef.current=0;
  const controller=new AbortController();let alive=true;let busy=false;
  const generation=++requestRef.current;
  async function refresh(){
   if(busy||!alive)return;busy=true;setLoading(true);
   const requestStartedAt=Date.now();
   try{
    const url=new URL(API);url.searchParams.set('routeShortName',active![0]);url.searchParams.set('limit','1000');
    url.searchParams.set('includeNotTracking','true');
    const data:unknown=await golemioJson<unknown>(url.toString(),token.trim(),8000,'high',{signal:controller.signal,source:'ownVehicle'});
    if(!alive||controller.signal.aborted)return;
    if(!data||typeof data!=='object'||!Array.isArray((data as Obj).features))throw Error('Neplatná odpověď živých poloh');
    if(alive&&generation===requestRef.current){
     setCommunicationFailures(0);
     const standard=(data as {features:Feature[]}).features;
     store.ingest(storeGeneration,standard);
     let fetched=filterCoreFeatures(standard,trackedService);
     // A successful HTTP response may omit this particular service for one
     // cycle. Preserve the previously identified vehicle for three attempts,
     // without rewriting its original position timestamp.
     const serviceKey=active![0]+'/'+active![1];
     const observed=fetched.filter(f=>
      String(path(f,'properties.trip.gtfs.route_short_name')??'')===active![0]&&
      normalize(orderOf(f))===normalize(active![1]));
     if(observed.length){
      lastUsefulRef.current={key:serviceKey,features:observed,at:Date.now()};
     }else{
      const saved=lastUsefulRef.current;
      if(saved?.key===serviceKey&&Date.now()-saved.at<OWN_VEHICLE_RETAIN_MS)
       fetched=[...fetched,...saved.features];
     }
     // Keep the prepared successor visible while Golemio still reports the old line.
     // Never treat this cached object as a fresh observation.
     const fallback=handoffFallbackRef.current;
     if(!trackedService?.verified&&fallback&&fallback.target===active!.join('/')&&Date.now()<fallback.until){
      const liveSameOrder=standard.some(f=>normalize(orderOf(f))===normalize(active![1])&&
       String(path(f,'properties.trip.gtfs.route_short_name')??'')===active![0]&&
       (stateOf(f)==='at_stop'||stateOf(f)==='on_track'));
      if(!liveSameOrder)fetched=[...standard,fallback.feature];
      else handoffFallbackRef.current=null;
     }else if(fallback&&fallback.target===active!.join('/'))handoffFallbackRef.current=null;
     let selectedResult=selectTrip(fetched,active![0],active![1],Date.now(),
      readLastSeen(active![0],active![1])?.vehicle);
     let matching=selectedResult.matches;
     let queryMode='includeNotTracking';
     // If we have previously identified the physical car but the line/order
     // disappears during terminal layover, look for that exact car across routes.
     // Never mistake an unrelated car with the same order for a match.
     const known=readLastSeen(active![0],active![1])??
      extractRecordedVehicle(recorder.session,active![0],active![1]);
     let related:{vehicle:string;route:string;order:string;state:string;time:number}|null=null;
     if(!trackedService?.verified&&!matching.length&&known?.vehicle&&Date.now()-previousScanRef.current>=60000){
      previousScanRef.current=Date.now();
      try{
       const globalUrl=new URL(API);
       globalUrl.searchParams.set('includeNotTracking','true');
       globalUrl.searchParams.set('limit','3000');
       const body:unknown=await golemioJson<unknown>(globalUrl.toString(),token.trim(),30000,'high',{signal:controller.signal,source:'ownVehicle-fallback'});
       if(!controller.signal.aborted){
        const all=body&&typeof body==='object'&&Array.isArray((body as Obj).features)?
         (body as {features:Feature[]}).features:[];
        const sameCar=all.filter(item=>vehicleId(item)===known.vehicle);
        if(sameCar.length===1){
         const car=sameCar[0];
         const carRoute=String(path(car,'properties.trip.gtfs.route_short_name')??path(car,'properties.trip.route_short_name')??'');
         const carOrder=String(orderOf(car)??'');
         related={vehicle:known.vehicle,route:carRoute,order:carOrder,
          state:String(path(car,'properties.last_position.state_position')??''),
          time:Date.now()};
         if(carRoute===active![0]&&normalize(carOrder)===normalize(active![1])){
          fetched=[...fetched,car];matching=[car];queryMode='knownVehicle';
         }else queryMode='knownVehicleOnOtherTrip';
        }else queryMode='globalScanNoMatch';
       }
      }catch(e){if(controller.signal.aborted||e instanceof DOMException&&e.name==='AbortError')throw e;queryMode='globalScanError';}
     }
     if(!alive||controller.signal.aborted)return;
     if(related)setRelatedVehicle(related);
     // The initial response and its non-tracking fallback are kept separate for
     // diagnostics: a vehicle may exist in one but not in the other.
     const terminalCandidatesFound=fetched.map(feature=>({
       order:orderOf(feature),vehicle:vehicleId(feature),tripId:selectedTripId(feature),
       state:path(feature,'properties.last_position.state_position'),
       nextStop:path(feature,'properties.last_position.next_stop'),
       start:path(feature,'properties.trip.start_timestamp')
     }));
     const scope=JSON.stringify([token.trim(),active![0],active![1]]);
     if(confirmedRef.current.scope!==scope)confirmedRef.current={scope,feature:null};
     const rawSelection=selectTrip(standard,active![0],active![1],Date.now(),known?.vehicle).feature;
     const rawVehicle=rawSelection?vehicleId(rawSelection):'';
     const rawTimestamp=observationTimestamp(rawSelection);
     const measuredAt=Date.now();
     setTelemetryStats(s=>observeTelemetry(s,rawVehicle==='—'?'':rawVehicle,rawTimestamp,measuredAt));
     const prior=confirmedRef.current.feature;
     const beforeRetention=selectTrip(fetched,active![0],active![1],Date.now(),known?.vehicle);
     fetched=retainActiveTrip(fetched,prior,active![0],active![1],Date.now());
     selectedResult=selectTrip(fetched,active![0],active![1],Date.now(),known?.vehicle);
     const proposed=selectedResult.feature;
     const selected=proposed;
     const retained=!!prior&&selected===prior;
     const previousId=prior?selectedTripId(prior):null;
     const proposedId=beforeRetention.feature?selectedTripId(beforeRetention.feature):null;
     const selectedId=selected?selectedTripId(selected):null;
     const decision={type:'trip-selection',line:active![0],order:active![1],previousId,proposedId,selectedId,vehicle:selected?vehicleId(selected):null,outcome:retained?'retained':selectedId&&selectedId!==previousId?'confirmed':'unchanged',reason:retained?'Chybí novější jednoznačný důkaz pro opuštění potvrzeného spoje.':selectedResult.reason,proposedReason:beforeRetention.reason,ambiguous:beforeRetention.ambiguous};
     const signature=JSON.stringify(decision);
     if(signature!==decisionSignatureRef.current){decisionSignatureRef.current=signature;recordDecisionRef.current(decision);}
     if(selected&&freshFeature(selected,Date.now())&&isActiveTrip(selected))confirmedRef.current.feature=selected;
     else if(confirmedRef.current.feature&&!fetched.includes(confirmedRef.current.feature))confirmedRef.current.feature=null;
     const candidates=!selected?fetched.map(feature=>({
       order:orderOf(feature),vehicle:vehicleId(feature),tripId:selectedTripId(feature),
       route:path(feature,'properties.trip.gtfs.route_short_name'),state:path(feature,'properties.last_position.state_position'),
       tracking:path(feature,'properties.last_position.tracking'),
       start:path(feature,'properties.trip.start_timestamp'),
       nextStop:path(feature,'properties.last_position.next_stop'),
       lastStop:path(feature,'properties.last_position.last_stop')
     })):null;
     recordApiRef.current({line:active![0],order:active![1],responseStatus:200,
      requestStartedAt,responseAt:Date.now(),matchingCount:matching.length,vehicle:selected,gps:gpsRef.current,
      source:selected?(selected===handoffFallbackRef.current?.feature?'handoff_pending':'unique_order'):'ambiguous_or_missing',candidateVehicles:candidates,queryMode});
     // A retained snapshot must not update lastSeenAt as though Golemio
     // had just measured the tram again. Only a newly received feature can.
     if(selected&&freshFeature(selected,Date.now())&&(standard.includes(selected)||queryMode==='knownVehicle')&&
      selected!==handoffFallbackRef.current?.feature){
      const loc=selected.geometry?.coordinates;
      const coords=Array.isArray(loc)&&loc.length>=2?loc:null;
      const p=path(selected,'properties.last_position') as Obj|undefined;
      const value:LastSeen={line:active![0],order:active![1],vehicle:vehicleId(selected),
       tripId:selectedTripId(selected),lastSeenAt:Date.now(),lastPositionAt:observationTimestamp(selected),
       lon:coords&&Number.isFinite(Number(coords[0]))?Number(coords[0]):null,
       lat:coords&&Number.isFinite(Number(coords[1]))?Number(coords[1]):null,
       lastStop:String(path(p,'last_stop.name')??''),nextStop:String(path(p,'next_stop.name')??''),
       state:String(path(p,'state_position')??''),
       route:String(path(selected,'properties.trip.gtfs.route_short_name')??active![0])};
      if(value.vehicle!=='—'&&value.lastPositionAt!==null&&
       (known?.lastPositionAt==null||value.lastPositionAt>known.lastPositionAt)){saveLastSeen(value);setLastSeen(value);}
      setRelatedVehicle(null);
     }
     setFeatures(fetched);setQueryMode(queryMode);setTerminalCandidates(terminalCandidatesFound);setLastFetch(Date.now());setError('');
    }
   }catch(e){if(alive&&!controller.signal.aborted&&!(e instanceof DOMException&&e.name==='AbortError')){setCommunicationFailures(n=>n+1);const message=e instanceof Error?e.message:String(e);setError(message);recordErrorRef.current(active![0],active![1],'fetch_error',message);}}
   finally{busy=false;if(alive)setLoading(false);}
  }
  const scheduler=new LiveScheduler(async batch=>{
   const started=Date.now();setPollStartedAt(started);setCycleStats(s=>({...s,started:s.started+1,running:true}));
   let failed=false;
   try{await refresh();if(alive&&!document.hidden){neighbourPulse.current?.(batch.tick);await peerRefresh.current?.();}}
   catch(e){failed=true;throw e;}
   finally{if(alive){const duration=Date.now()-started;setCycleStats(s=>({...s,finished:s.finished+1,failed:s.failed+Number(failed),overruns:s.overruns+Number(duration>8000),lastDurationMs:duration,running:false}));}}
  });
  scheduler.setDemand('ownVehicle',[{key:active[0],period:8,priority:0}]);
  scheduler.start();
  const reconnect=()=>{void scheduler.tick().catch(()=>{});};
  window.addEventListener('online',reconnect);
  return()=>{alive=false;scheduler.dispose();window.removeEventListener('online',reconnect);controller.abort();store.clear();};
 },[active?.[0],active?.[1],token,trackedService?.verified,trackedService?.originRoute,trackedService?.sequenceId]);
 return {telemetryStats,communicationFailures,resetConfirmed,features,setFeatures,lastFetch,setLastFetch,queryMode,relatedVehicle,terminalCandidates,loading,pollStartedAt,cycleStats,livePositionStore:sharedStore.current,peerRefresh,neighbourPulse};
}
