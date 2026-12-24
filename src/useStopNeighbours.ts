import {observationTimestamp,observationQuality} from './telemetry.ts';
import type {MutableRefObject} from 'react';
import type {LivePositionStore} from './livePositionStore.ts';
import {useEffect,useMemo,useRef,useState} from 'react';
import type {Feature} from './featureUtils.ts';
import {path,selectedTripId,routeOf} from './featureUtils.ts';
import type {Stop} from './tripData.ts';
import {parseStops} from './tripData.ts';
import {resolveNeighbourStops} from './neighbourStatic.ts';
import {validServiceDate,pragueDate,gtfsSeconds} from './serviceClock.ts';
import {scheduledTripStart} from './tripServiceDate.ts';
import {golemioJson} from './golemioClient.ts';
import {NEIGHBOUR_POLL_MS,NEIGHBOUR_RETAIN_MS} from './pollingCadence.ts';
import {mergeRouteSnapshot,readRouteFeatures} from './neighbourRouteCache.ts';
import {dwellSeconds} from './stopNeighbours.ts';
import type {NeighbourSettings} from './stopNeighbours.ts';
import {departureBoardUrl,parseNeighbourBoard,boardTripKey,boardIsOwnTrip,boardLiveFeature} from './stopNeighbourBoard.ts';
import {staticNeighbourBoard} from './staticNeighbourBoard.ts';
import {pidStatic} from './pidStatic.ts';
import {vehicleObservations} from './vehicleObservationStore.ts';
import {findBoardContinuations} from './boardBlockContinuity.ts';
import type {BoardContinuation} from './boardBlockContinuity.ts';
import type {DepartureBoard} from './stopNeighbourBoard.ts';
import {departureBoardNameUrl,resolveOwnPlatform} from './resolveNeighbourPlatform.ts';
import {recordNeighbourDiagnostic,summarizeNeighbourBoardResponse,summarizeNeighbourBoardCounts,summarizeTripStopSchema} from './neighbourDiagnostics.ts';

type BoardState={cycle?:number;key:string;board:DepartureBoard|null;at:number;error:string;loading:boolean};
type FeatureState={cycle?:number;board?:DepartureBoard;key:string;features:Feature[];complete:boolean;failed:boolean};
type DetailState={cycle?:number;board?:DepartureBoard;key:string;stops:Map<string,Stop[]>;complete:boolean;failed?:boolean};
const EMPTY:BoardState={key:'',board:null,at:0,error:'',loading:false};
const boardCache=new Map<string,{board:DepartureBoard;at:number}>();
const tripCache=new Map<string,Stop[]>();
const platformCache=new Map<string,{id:string;platformCode:string;at:number}>();

const continuationCache=new Map<string,Map<string,BoardContinuation>>();
const UPCOMING_STOP_COUNT=6;
const PLATFORM_TTL=15*60000;
// Keep the last successful snapshot across three 60-second poll attempts.
// Freshness for *new queries* remains 60 s; retention is NOT LIVE validity.
const VEHICLE_TTL=NEIGHBOUR_POLL_MS;
const VEHICLE_RETAIN_MS=NEIGHBOUR_RETAIN_MS;
const BOARD_TTL=NEIGHBOUR_POLL_MS;
const BOARD_RETAIN_MS=NEIGHBOUR_RETAIN_MS;
async function tripStops(
 tripId:string,date:string,token:string,boardStopId:string,routeShortName:string,signal:AbortSignal
):Promise<Stop[]>{
 // Cache is scoped to the exact BOARD platform and line as well as trip/day:
 // a fallback schedule must never be reused for a different boarding edge.
 const key=[date,tripId,boardStopId,routeShortName].join('|');
 const existing=date?tripCache.get(key):undefined;
 if(existing)return existing;
 const started=Date.now();
 const result=await resolveNeighbourStops({
  tripId,date,boardStopId,routeShortName,
  staticAllowed:validServiceDate(date),
  fallback:async()=>{
   if(!token)throw Error('Statický detail PID není dostupný a Golemio klíč chybí.');
   const url=new URL('https://api.golemio.cz/v2/gtfs/trips/'+encodeURIComponent(tripId));
   if(validServiceDate(date))url.searchParams.set('date',date);
   url.searchParams.set('includeStops','true');
   url.searchParams.set('includeStopTimes','true');
   const raw=await golemioJson<unknown>(url.toString(),token,date?6*3600000:60000,'low',{signal,source:'neighbourDetail'});
   return parseStops(raw);
  }
 });
 const stops=result.stops;
 recordNeighbourDiagnostic({
  at:Date.now(),kind:'warmup',stopId:boardStopId,stopName:'',
  tripId,endpoint:result.source==='PID GTFS'?'PID Static Engine':'/v2/gtfs/trips/{id}',
  elapsedMs:Date.now()-started,
  counts:{tripStops:stops.length,staticSource:result.source==='PID GTFS'?1:0,
   onlineFallback:result.source==='Golemio'?1:0},
  note:result.source==='PID GTFS'?
   'Statický detail okolního tripu ověřen podle dne, linky a nástupní hrany.':
   'Statický detail není dostupný či nesouhlasí, použit původní online detail.'
 });
 if(!signal.aborted&&date&&stops.length){
  tripCache.set(key,stops);
  if(tripCache.size>240)tripCache.delete(tripCache.keys().next().value!);
 }
 return stops;
}

const boardId=(date:string,stopId:string,time:string)=>JSON.stringify([date,stopId,time]);
const featureKey=(feature:Feature)=>JSON.stringify([selectedTripId(feature),scheduledTripStart(feature),path(feature,'properties.vehicle.id')]);
export function useStopNeighbours(args:{
 livePositionStore:LivePositionStore;neighbourPulse:MutableRefObject<((tick:number)=>void)|null>;
 enabled:boolean;token:string;now:number;ownFeature:Feature|null;rawTrip?:unknown;
 ownTripId:string;stops:Stop[];currentIndex:number|null;staticDate?:string;
 panelActive?:boolean;prefetchActive?:boolean;requestedIndex:number|null;settings:NeighbourSettings;knownFeatures:Feature[];
}){
 const {enabled:configured,token,now,ownFeature,ownTripId,stops,currentIndex,requestedIndex,settings,knownFeatures,staticDate}=args;
 const {livePositionStore,neighbourPulse}=args;
 const vehicleCache=useMemo(()=>new Map<string,{features:Feature[];at:number}>(),[token]);
 const stopsKey=JSON.stringify(stops.map(s=>[s.id,s.name,s.arrival,s.departure]));
 const warmupPulse=useRef<((tick:number)=>void)|null>(null);
 const panelActive=args.panelActive??false;
 const prefetchActive=args.prefetchActive??true;
 const enabled=configured&&(panelActive||prefetchActive);
 const index=requestedIndex;
 const stop=index===null?null:stops[index]??null;
 const date=validServiceDate(staticDate)?staticDate:'';
 const liveDate=pragueDate(now);
 const unresolvedKey=(date||'online:'+liveDate)+'|'+ownTripId+'|'+String(index??-1)+'|'+(stop?.name??'')+'|'+(stop?.arrival||stop?.departure||'');
 const [resolved,setResolved]=useState<{key:string;id:string;platformCode:string;error:string}>({key:'',id:'',platformCode:'',error:''});
 const prefetchedPlatform=platformCache.get(unresolvedKey);
 const rememberedPlatform=prefetchedPlatform&&Date.now()-prefetchedPlatform.at<PLATFORM_TTL?prefetchedPlatform:null;
 const selectedStopId=stop?.id||(resolved.key===unresolvedKey?resolved.id:rememberedPlatform?.id??'');
 const selectedPlatformCode=stop?.platformCode||(resolved.key===unresolvedKey?resolved.platformCode:rememberedPlatform?.platformCode??'');
 const effectiveStop=useMemo(()=>stop&&selectedStopId?{...stop,id:selectedStopId}:stop,[stop,selectedStopId]);
 const key=(date||'online:'+liveDate)+'|'+ownTripId+'|'+String(index??-1)+'|'+selectedStopId+'|'+(stop?.arrival||stop?.departure||'');
 const gate={
  enabled,hasToken:!!token,hasVehicle:!!ownFeature,hasTrip:!!ownTripId&&ownTripId!=='—',
  hasPlatform:!!selectedStopId,selectedStopId,selectedPlatformCode,stopName:stop?.name??'',
  ownTripId,index,stopsCount:stops.length
 };
 // The public trip detail currently supplies 37 stop-time features with
 // geometry, name, sequence and times but no stop_id. Recover it via the
 // operator's departure board, accepting ONLY the exact own trip and time.
 useEffect(()=>{
  if(!enabled||!token||!stop?.name||!!stop.id||!!rememberedPlatform||!ownTripId||ownTripId==='—')return;
  let active=true;const controller=new AbortController();
  const started=Date.now();
  const context={stopId:'',stopName:stop.name,tripId:ownTripId,
   endpoint:'/v2/pid/departureboards · names (platform discovery)'};
  recordNeighbourDiagnostic({...context,at:started,kind:'request',
   note:'Ověřuji nástupní hranu podle trip ID a času JŘ; čas='+
    (stop.arrival||stop.departure)+' (služební den '+date+')'});
  void golemioJson<DepartureBoard>(departureBoardNameUrl(stop.name,stop.arrival||stop.departure,date),token,12000,'medium',{signal:controller.signal,source:'neighbourPlatform'})
   .then(board=>{
    if(!active)return;
    const at=Date.now();
    const resolution=resolveOwnPlatform(board,ownTripId,stop.arrival||stop.departure,date);
    recordNeighbourDiagnostic({...context,at,kind:'response',
     elapsedMs:at-started,shape:summarizeNeighbourBoardResponse(board),
     counts:{...summarizeNeighbourBoardCounts(board,''),ownTripMatches:resolution.matches,
      resolvedPlatform:resolution.id?1:0},
     note:resolution.reason+(resolution.id?' · '+resolution.id:'')});
    if(resolution.id)platformCache.set(unresolvedKey,{id:resolution.id,platformCode:resolution.platformCode,at});
    if(active)setResolved({key:unresolvedKey,id:resolution.id,platformCode:resolution.platformCode,error:resolution.reason});
   }).catch(e=>{
    if(!active)return;
    const message=e instanceof Error?e.message:String(e);
    recordNeighbourDiagnostic({...context,at:Date.now(),kind:'error',
     elapsedMs:Date.now()-started,note:'Vyhledání stop_id: '+message.slice(0,280)});
    if(active)setResolved({key:unresolvedKey,id:'',platformCode:'',error:message});
   });
  return()=>{active=false;controller.abort();};
 },[enabled,token,unresolvedKey,stop?.name,stop?.id,stop?.arrival,stop?.departure,ownTripId,!!rememberedPlatform]);
 // The public GTFS trip contains names but often no platform IDs. A
 // short, sequential, low-priority warmup resolves only the next THREE stop
 // occurrences before the tram reaches them. No speculative full-day scan.
 useEffect(()=>{
  if(!enabled||!prefetchActive||!token||!ownFeature||!ownTripId||ownTripId==='—'||
   currentIndex===null||!stops.length)return;
  let active=true;const controller=new AbortController();
  const upcoming=stops.slice(currentIndex+1,currentIndex+1+UPCOMING_STOP_COUNT)
   .map((candidate,offset)=>({candidate,index:currentIndex+1+offset}))
   .filter(({candidate})=>!!candidate.name&&!candidate.id);
  const timer=window.setTimeout(()=>{
   void (async()=>{
    for(const {candidate,index:futureIndex} of upcoming){
     if(!active||document.hidden)return;
     const futureKey=(date||'online:'+liveDate)+'|'+ownTripId+'|'+futureIndex+'|'+candidate.name+'|'+
      (candidate.arrival||candidate.departure||'');
     const cached=platformCache.get(futureKey);
     if(cached&&Date.now()-cached.at<PLATFORM_TTL)continue;
     try{
      const body=await golemioJson<DepartureBoard>(
       departureBoardNameUrl(candidate.name,candidate.arrival||candidate.departure,date),
       token,60000,'low',{signal:controller.signal,source:'neighbourPlatformWarmup'});
      if(!active)return;
      const resolved=resolveOwnPlatform(body,ownTripId,candidate.arrival||candidate.departure,date);
      if(resolved.id){
       const at=Date.now();
       platformCache.set(futureKey,{
        id:resolved.id,platformCode:resolved.platformCode,at
       });
       // Name-based discovery is anchored to our OWN scheduled visit, so it
       // already contains a consistent set of nearby trips. Preserve that
       // exact boarding-edge subset for immediate first paint upon arrival.
       // The normal high-priority board poll will still update live delays.
       const departures=(body.departures??[]).filter(d=>d.stop?.id===resolved.id);
       if(departures.length){
        const cacheKey=boardId(date||'online:'+liveDate,resolved.id,candidate.arrival||candidate.departure||'');
        const previous=boardCache.get(cacheKey);
        if(!previous||previous.at<at)
         boardCache.set(cacheKey,{board:{departures},at});
       }
      }
     }catch{/* Optional warmup must not block the selected stop. */}
    }
   })();
  },1500);
  return()=>{active=false;controller.abort();window.clearTimeout(timer);};
 },[enabled,prefetchActive,token,ownTripId,date,currentIndex,stopsKey,!!ownFeature]);
 // A stop advance starts a new 60-second refresh cycle. A further advance
 // within that minute restarts it; do not align requests to wall-clock minutes.
 const [refreshCycle,setRefreshCycle]=useState(0);
 const manualCycle=useRef(-1);
 const busy=useRef(false);
 const lastRefresh=useRef(0);
 const [completedAt,setCompletedAt]=useState<{key:string;at:number;cycle?:number;boardAt?:number}>({key:'',at:0});
 const [detailPending,setDetailPending]=useState(false);
 const [transitionPending,setTransitionPending]=useState(false);
 const distance=index===null||currentIndex===null?1:Math.max(1,index-currentIndex);
 const interval=panelActive?8000:distance===1?16000:distance<=3?32000:64000;
 const requestRefresh=(manual=false)=>{
  if(!enabled||busy.current||document.hidden)return;
  busy.current=true;
  lastRefresh.current=Date.now();
  setRefreshCycle(v=>{if(manual)manualCycle.current=v+1;return v+1;});
 };
 useEffect(()=>{
  if(!enabled)return;
  const pulse=(tick:number)=>{
   if(prefetchActive)warmupPulse.current?.(tick);
   if(Date.now()-lastRefresh.current>=interval)requestRefresh();
  };
  neighbourPulse.current=pulse;
  return()=>{if(neighbourPulse.current===pulse)neighbourPulse.current=null;};
 },[enabled,prefetchActive,interval,key,neighbourPulse]);
 const [boardState,setBoardState]=useState<BoardState>(EMPTY);
 const [livePending,setLivePending]=useState(false);
 const [live,setLive]=useState<FeatureState>({key:'',features:[],complete:false,failed:false});
 const [detail,setDetail]=useState<DetailState>({key:'',stops:new Map(),complete:false});
 const cached=boardCache.get(boardId(date||'online:'+liveDate,selectedStopId,stop?.arrival||stop?.departure||''));
 const readyBoard=boardState.key===key&&boardState.board?boardState.board:
  cached&&Date.now()-cached.at<BOARD_RETAIN_MS?cached.board:null;
 const [transition,setTransition]=useState<{key:string;data:Map<string,BoardContinuation>;ready:boolean}>(
  {key:'',data:new Map(),ready:false});
 const transitionKey=[pidStatic.getDataStatus().version,date,selectedStopId,
  stop?.arrival||stop?.departure||''].join('|');
 useEffect(()=>{
  if(!enabled||!readyBoard||!selectedStopId){
   setTransitionPending(false);
   setTransition({key:transitionKey,data:new Map(),ready:false});return;
  }
  if(!date){setTransitionPending(false);setTransition({key:transitionKey,data:new Map(),ready:true});return;}
  const cached=continuationCache.get(transitionKey);
  if(cached){setTransitionPending(false);setTransition({key:transitionKey,data:cached,ready:true});return;}
  let alive=true;
  const time=gtfsSeconds(stop?.arrival||stop?.departure||'');
  if(time===null){setTransitionPending(false);setTransition({key:transitionKey,data:new Map(),ready:true});return;}
  setTransitionPending(true);
  void findBoardContinuations(readyBoard,date,time,pidStatic,selectedStopId).then(data=>{
   if(!alive)return;
   continuationCache.set(transitionKey,data);
   if(continuationCache.size>80)continuationCache.delete(continuationCache.keys().next().value!);
   setTransition({key:transitionKey,data,ready:true});setTransitionPending(false);
  }).catch(()=>{
   if(alive){setTransition({key:transitionKey,data:new Map(),ready:true});setTransitionPending(false);}
  });
  return()=>{alive=false;};
 },[enabled,readyBoard,selectedStopId,transitionKey,date]);
 // Static PID departures now cover all verified GTFS IDs of one physical edge.
 // Golemio fallback remains scoped to the exact ID on source failure.
 useEffect(()=>{
  if(!enabled||!selectedStopId||!ownTripId||ownTripId==='—'){
   const reasons=[
    !enabled?'Okolní spoje jsou vypnuté v nastavení':'',
    !token?'Není zadaný API klíč':'',
    !selectedStopId?(resolved.key===unresolvedKey&&resolved.error?'Identifikace nástupní hrany: '+resolved.error:'Čekám na ověření GTFS stop_id z odjezdníku'):'',
    !ownFeature?'Není identifikovaný živý trip sledované tramvaje':''
   ].filter(Boolean);
   recordNeighbourDiagnostic({
    at:Date.now(),kind:'blocked',stopId:selectedStopId,stopName:stop?.name??'',
    tripId:ownTripId,endpoint:'/v2/pid/departureboards',
    note:reasons.join('; '),
    shape:!selectedStopId&&!!args.rawTrip?summarizeTripStopSchema(args.rawTrip):undefined,
    counts:!selectedStopId&&stops.length?{tripStops:stops.length,missingPlatformIds:stops.filter(x=>!x.id).length}:undefined
   });
   setBoardState(EMPTY);return;
  }
  let valid=true;const controller=new AbortController();
  const old=boardCache.get(boardId(date||'online:'+liveDate,selectedStopId,stop?.arrival||stop?.departure||''));
  const started=Date.now();
  lastRefresh.current=started;
  const context={stopId:selectedStopId,stopName:stop?.name??'',tripId:ownTripId,
   endpoint:'PID GTFS getDepartures / Golemio fallback'};
  recordNeighbourDiagnostic({
   ...context,at:started,kind:'request',
   note:'PID GTFS first: verified physical platform '+selectedStopId+'; -45/+20 min; Golemio fallback only with token'+
    (old?' · cached board '+Math.round((started-old.at)/1000)+' s old':' · no local cache')
  });
  setBoardState(previous=>({
   key,board:previous.key===key?previous.board:old?.board??null,
   at:previous.key===key?previous.at:old?.at??0,
   error:'',loading:true
  }));
  const ownSeconds=gtfsSeconds(stop?.arrival||stop?.departure||'');
  const fallback=()=>token?
   golemioJson<DepartureBoard>(departureBoardUrl([selectedStopId]),token,manualCycle.current===refreshCycle?0:interval,'medium',{signal:controller.signal,source:manualCycle.current===refreshCycle?'neighbourManualBoard':'neighbourBoard'}):
   Promise.reject(Error('Bez statického PID GTFS nelze načíst odjezdy bez API klíče.'));
  const source=ownSeconds===null||!date?fallback():
   staticNeighbourBoard(selectedStopId,date,ownSeconds,pidStatic,stop?dwellSeconds(stop):0).catch(fallback);
  void source.then(body=>{
   const at=Date.now();
   recordNeighbourDiagnostic({
    ...context,at,kind:'response',elapsedMs:at-started,
    note:valid?'Decoded response':'Response arrived after effect cleanup; ignored by UI',
    shape:summarizeNeighbourBoardResponse(body),
    counts:summarizeNeighbourBoardCounts(body,selectedStopId)
   });
   if(!valid){
    recordNeighbourDiagnostic({...context,at,kind:'discarded',
     note:'A pending request completed after the minute poll invalidated this effect.'});
    return;
   }
   if(!Array.isArray(body?.departures))throw Error('Zdroj odjezdů nevrátil očekávané pole departures.');
   boardCache.set(boardId(date||'online:'+liveDate,selectedStopId,stop?.arrival||stop?.departure||''),{board:body,at});
   if(boardCache.size>70)boardCache.delete(boardCache.keys().next().value!);
   setBoardState({key,cycle:refreshCycle,board:body,at,error:'',loading:false});
  }).catch(e=>{
   const at=Date.now();
   const message=e instanceof Error?e.message:String(e);
   const status=/HTTP\\s+(\\d{3})/i.exec(message);
   recordNeighbourDiagnostic({
    ...context,at,kind:'error',elapsedMs:at-started,
    httpStatus:status?Number(status[1]):null,
    note:message.slice(0,350)+(valid?'':' (effect no longer active)')
   });
   if(valid)setBoardState(prev=>({...prev,key,loading:false,error:message}));
  });
  return()=>{valid=false;controller.abort();};
 },[enabled,token,key,selectedStopId,date,refreshCycle,resolved.key,resolved.error]);

 // Static departures and a bounded shared LIVE snapshot for four future stops.
 // A preview two stops ahead must open from warm data, not a new batch.
 useEffect(()=>{
  if(!enabled||!prefetchActive||!token||!date||currentIndex===null||!stops.length)return;
  let alive=true;const controller=new AbortController();
  const generation=livePositionStore.captureGeneration();
  let running=false;
  const run=(warmTick:number)=>{
  if(!alive||running||document.hidden)return;
  const upcoming=stops.slice(currentIndex+1,currentIndex+1+UPCOMING_STOP_COUNT).filter((s,i)=>!!s.id&&warmTick%(i===0?2:i<3?4:8)===0);
  if(!upcoming.length)return;
  running=true;
   void (async()=>{
    const boards=await Promise.all(upcoming.map(async item=>{
     const cacheKey=boardId(date,item.id,item.arrival||item.departure||'');
     const cachedBoard=boardCache.get(cacheKey);
     if(cachedBoard&&Date.now()-cachedBoard.at<BOARD_TTL)return cachedBoard.board;
     const secs=gtfsSeconds(item.arrival||item.departure||'');
     if(secs===null)return null;
     try{
      const board=await staticNeighbourBoard(item.id,date,secs,pidStatic,dwellSeconds(item));
      if(alive)boardCache.set(cacheKey,{board,at:Date.now()});
      return board;
     }catch{return null;}
    }));
    if(!alive)return;
    const lines=[...new Set(boards.flatMap(board=>(board?.departures??[])
     .filter(d=>[0,3,11].includes(d.route?.type??-1)).map(d=>d.route?.short_name??'').filter(Boolean)))];
    const ownLine=ownFeature?routeOf(ownFeature):'';
    // Bounded and cache-aware: avoid probing the whole fleet or every GTFS trip.
    const needed=lines.filter(line=>line!==ownLine&&
     (!vehicleCache.has(line)||Date.now()-vehicleCache.get(line)!.at>=VEHICLE_TTL)).slice(0,8);
    for(let i=0;i<needed.length&&alive;i+=3){
     const batch=needed.slice(i,i+3).filter(line=>!vehicleCache.has(line)||Date.now()-vehicleCache.get(line)!.at>=VEHICLE_TTL);
     await Promise.all(batch.map(async line=>{
      try{
       const url=new URL('https://api.golemio.cz/v2/vehiclepositions');
       url.searchParams.set('routeShortName',line);
       url.searchParams.set('limit','1000');
       url.searchParams.set('includeNotTracking','true');
       const response=await golemioJson<unknown>(url.toString(),token,60000,'low',{signal:controller.signal,source:'neighbourVehicleWarmup'});
       if(alive){const features=readRouteFeatures(response);livePositionStore.ingest(generation,features);vehicleCache.set(line,mergeRouteSnapshot(vehicleCache.get(line),features,Date.now(),VEHICLE_RETAIN_MS));}
      }catch{/* Optional ahead-of-time LIVE does not block the timer. */}
     }));
    }
   })().catch(()=>{}).finally(()=>{running=false;});
  };
  warmupPulse.current=run;
  const timer=window.setTimeout(()=>run(0),350);
  return()=>{alive=false;controller.abort();window.clearTimeout(timer);if(warmupPulse.current===run)warmupPulse.current=null;};
 // A fresh minute updates the bounded LIVE subset; static boards stay cached.
 },[enabled,prefetchActive,token,ownTripId,date,currentIndex,stopsKey,ownFeature?routeOf(ownFeature):'']);

 // Build ONE enrichment snapshot per platform/refresh rather than
 // progressively re-rendering after every route's individual API response.
 // Known live positions are used immediately; cached lines avoid re-querying.
 const routes=useMemo(()=>{
  if(!readyBoard||!selectedStopId)return [];
  const physical=new Set(readyBoard.physicalStopIds?.includes(selectedStopId)?readyBoard.physicalStopIds:[selectedStopId]);
  return [...new Set((readyBoard.departures??[]).filter(d=>
   !!d.stop?.id&&physical.has(d.stop.id)&&[0,3,11].includes(d.route?.type??-1))
   .map(d=>d.route?.short_name??'').filter(Boolean))].slice(0,10);
 },[readyBoard,selectedStopId]);
 const routeKey=routes.join('|');
 const physicalReadyIds=new Set(readyBoard?.physicalStopIds?.includes(selectedStopId)?readyBoard.physicalStopIds:[selectedStopId]);
 const allRouteCount=new Set((readyBoard?.departures??[]).filter(d=>
  !!d.stop?.id&&physicalReadyIds.has(d.stop.id)&&[0,3,11].includes(d.route?.type??-1))
  .map(d=>d.route?.short_name??'').filter(Boolean)).size;
 const liveIncomplete=!token||allRouteCount>routes.length||(live.key===key&&live.failed)||(detail.key===key&&!!detail.failed);
 useEffect(()=>{
  if(!enabled||!readyBoard||boardState.key!==key||boardState.cycle!==refreshCycle||boardState.loading){setLivePending(false);return;}
  if(!token){setLivePending(false);setLive({key,cycle:refreshCycle,board:readyBoard,features:[],complete:true,failed:true});return;}
  if(!routes.length){setLivePending(false);setLive({key,cycle:refreshCycle,board:readyBoard,features:knownFeatures,complete:true,failed:false});return;}
  let active=true;const controller=new AbortController();
  const ownLine=ownFeature?routeOf(ownFeature):'';
  const generation=livePositionStore.captureGeneration();
  const initial=new Map([...knownFeatures,...routes.flatMap(line=>livePositionStore.line(line))].map(f=>[featureKey(f),f]));
  const toFetch:string[]=[];
  for(const line of routes){
   if(line===ownLine)continue;
   const cache=vehicleCache.get(line);
   if(cache&&Date.now()-cache.at<VEHICLE_RETAIN_MS){
    for(const feature of cache.features){
     const id=selectedTripId(feature);
     if(id&&id!=='—')initial.set(featureKey(feature),feature);
    }
   }
   if(!cache||Date.now()-cache.at>=(panelActive?interval:VEHICLE_TTL)||manualCycle.current===refreshCycle)toFetch.push(line);
  }
  // Preserve a completed snapshot while a replacement is pending; old
  // observations are individually rejected as LIVE by origin_timestamp.
  setLive(old=>({key,cycle:toFetch.length?undefined:refreshCycle,board:readyBoard,features:[...initial.values()],
   complete:!toFetch.length||(old.key===key&&old.complete),failed:false}));
  setLivePending(!!toFetch.length);
  if(!toFetch.length)return;
  // Requests are bounded to three concurrent routes and published as a
  // single complete snapshot. Late individual responses only warm the
  // cache, never reshuffle the visible list part-way through the batch.
  void (async()=>{
   let failed=false;
   for(let start=0;start<toFetch.length&&active;start+=3){
    const batch=toFetch.slice(start,start+3);
    const values=await Promise.all(batch.map(async line=>{
     const started=Date.now();
     const context={stopId:selectedStopId,stopName:stop?.name??'',
      tripId:ownTripId,endpoint:'/v2/vehiclepositions · routeShortName='+line};
     try{
      const recent=vehicleCache.get(line);
      if(manualCycle.current!==refreshCycle&&recent&&Date.now()-recent.at<(panelActive?interval:VEHICLE_TTL))return recent.features;
      const url=new URL('https://api.golemio.cz/v2/vehiclepositions');
      url.searchParams.set('routeShortName',line);
      url.searchParams.set('limit','1000');
      url.searchParams.set('includeNotTracking','true');
      const response=await golemioJson<unknown>(url.toString(),token,manualCycle.current===refreshCycle?0:panelActive?interval:60000,'medium',{signal:controller.signal,source:manualCycle.current===refreshCycle?'neighbourManualVehicles':'neighbourVehicles'});
      if(!active)return [] as Feature[];
      const fetched=readRouteFeatures(response);
      livePositionStore.ingest(generation,fetched);
      // HTTP 200 with no matching vehicles does not prove previously seen
      // vehicles ceased to exist; keep their last observation for 3 cycles.
      const previous=vehicleCache.get(line);
      vehicleCache.set(line,mergeRouteSnapshot(previous,fetched,Date.now(),VEHICLE_RETAIN_MS));
      recordNeighbourDiagnostic({...context,kind:'vehicle',at:Date.now(),
       elapsedMs:Date.now()-started,counts:{positions:fetched.length},
       note:'Vehiclepositions prepared as one coordinated batch'});
      return vehicleCache.get(line)?.features??fetched;
     }catch(e){
      if(!active)return [] as Feature[];
      failed=true;
      recordNeighbourDiagnostic({...context,kind:'error',at:Date.now(),
       elapsedMs:Date.now()-started,note:'Vehicle enrichment: '+
        (e instanceof Error?e.message:String(e)).slice(0,300)});
      return [] as Feature[];
     }
    }));
    for(const group of values)for(const feature of group){
     const id=selectedTripId(feature);
     if(id&&id!=='—')initial.set(featureKey(feature),feature);
    }
   }
   if(active){setLive({key,cycle:refreshCycle,board:readyBoard,features:[...initial.values()],complete:true,failed});setLivePending(false);}
  })();
  return()=>{active=false;controller.abort();};
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[enabled,token,key,routeKey,refreshCycle,readyBoard,boardState.key,boardState.cycle,boardState.loading]);

 // Do not publish partial route enrichment: calculate from one completed
 // snapshot and prepare exact-trip geometry for both nearby scheduled rows
 // and delayed LIVE candidates.
 useEffect(()=>{
  if(!enabled||!readyBoard||!effectiveStop||index===null||
   live.key!==key||!live.complete||live.cycle!==refreshCycle||live.board!==readyBoard){setDetailPending(false);return;}
  let alive=true;const controller=new AbortController();
  const ownSeconds=gtfsSeconds(effectiveStop.arrival||effectiveStop.departure||'')??0;
  const liveIds=new Set(live.features.map(selectedTripId));
  const physical=new Set(readyBoard.physicalStopIds?.includes(selectedStopId)?readyBoard.physicalStopIds:[selectedStopId]);
  const departures=[...(readyBoard.departures??[])].filter(d=>
   !!d.stop?.id&&physical.has(d.stop.id)&&[0,3,11].includes(d.route?.type??-1)&&
   !!d.trip?.id&&!boardIsOwnTrip(d,ownTripId,date));
  const byDistance=(a:typeof departures[number],b:typeof departures[number])=>
   Math.max(0,ownSeconds-(a.scheduledSeconds??ownSeconds),(a.scheduledSeconds??ownSeconds)-ownSeconds-dwellSeconds(effectiveStop))-
   Math.max(0,ownSeconds-(b.scheduledSeconds??ownSeconds),(b.scheduledSeconds??ownSeconds)-ownSeconds-dwellSeconds(effectiveStop));
  const scheduled=departures.filter(d=>
   (d.scheduledSeconds??ownSeconds)>=ownSeconds-300&&(d.scheduledSeconds??ownSeconds)<=ownSeconds+dwellSeconds(effectiveStop)+300).sort(byDistance);
  const observed=departures.filter(d=>liveIds.has(d.trip?.id??'')).sort(byDistance);
  const allCandidates=[...new Map([...observed,...scheduled].map(d=>[boardTripKey(d),d])).values()];
  const candidateRows=allCandidates.slice(0,40);
  const candidates=candidateRows.map(d=>({key:boardTripKey(d),id:d.trip!.id!,date:d.serviceDate??'',line:d.route!.short_name!,stopId:d.stop!.id!}));
  // Do not blank an already rendered board for routine enrichment updates.
  setDetailPending(true);
  setDetail(old=>({key,stops:old.key===key?old.stops:new Map(),
   complete:old.key===key&&old.complete}));
  void (async()=>{
   const found=new Map<string,Stop[]>();
   let failed=allCandidates.length>candidateRows.length;
   for(let start=0;start<candidates.length&&alive;start+=4){
    const batch=candidates.slice(start,start+4);
    const values=await Promise.all(batch.map(candidate=>
     tripStops(candidate.id,candidate.date,token,candidate.stopId,candidate.line,controller.signal).catch(()=>[])));
    if(!alive)return;
    batch.forEach((candidate,i)=>{if(values[i].length)found.set(candidate.key,values[i]);else failed=true;});
   }
   if(alive){setDetail(old=>({key,stops:new Map([
    ...(old.key===key?[...old.stops]:[]),...found]),cycle:refreshCycle,board:readyBoard,complete:true,failed}));setDetailPending(false);}
  })();
  return()=>{alive=false;controller.abort();};
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[enabled,token,key,readyBoard,date,live.key,live.complete,live.features,live.cycle,live.board,refreshCycle]);

 // Same timestamped vehicle observations are shared with the planned
 // headway panel. A later empty route response cannot erase per-trip history.
 useEffect(()=>{
  if(!enabled||!readyBoard||detail.key!==key)return;
  const snapshots=live.key===key?[...knownFeatures,...live.features]:knownFeatures;
  for(const row of readyBoard.departures??[]){
   if(!row.serviceDate)continue;
   const f=boardLiveFeature(row,detail.stops.get(boardTripKey(row)),snapshots,Date.now(),true);
   if(f)vehicleObservations.observe(row.serviceDate,f);
  }
 },[enabled,readyBoard,detail,knownFeatures,live,key]);
 const ownDelayRaw=path(ownFeature,'properties.last_position.delay.actual');
 const ownAt=observationTimestamp(ownFeature);
 const ownScope=date+'|'+ownTripId;
 const ownMemory=useRef<{scope:string;at:number;delay:number}|null>(null);
 const ownQuality=observationQuality(ownAt,now);
 if(ownMemory.current?.scope!==ownScope)ownMemory.current=null;
 if(ownAt!==null&&(ownQuality==='fresh'||ownQuality==='last-known')&&typeof ownDelayRaw==='number'&&Number.isFinite(ownDelayRaw)&&Math.abs(ownDelayRaw)<=7200&&ownAt>=(ownMemory.current?.at??0))ownMemory.current={scope:ownScope,at:ownAt,delay:ownDelayRaw};
 const retained=ownMemory.current;
 const retainedQuality=observationQuality(retained?.at??null,now);
 const ownDelay=retained&&(retainedQuality==='fresh'||retainedQuality==='last-known')?retained.delay:null;
 const ownObservedAt=ownDelay!==null?retained!.at:null;
 const complete=!!readyBoard&&boardState.key===key&&boardState.cycle===refreshCycle&&live.key===key&&live.complete&&live.cycle===refreshCycle&&live.board===readyBoard&&
  detail.key===key&&detail.complete&&detail.cycle===refreshCycle&&detail.board===readyBoard&&transition.key===transitionKey&&transition.ready;
 const result=useMemo(()=>{
  if(!enabled||!effectiveStop||!selectedStopId||index===null||!readyBoard)return null;
  return parseNeighbourBoard({
   board:readyBoard,stop:effectiveStop,ownTripId,ownStops:stops,ownIndex:index,ownDelay,ownObservedAt,
   settings,distance:currentIndex===null?0:Math.max(0,index-currentIndex),
   features:(()=>{
    const snapshots=live.key===key?[...knownFeatures,...live.features]:knownFeatures;
    const remembered=(readyBoard.departures??[]).slice(0,160)
     .filter(item=>!!item.serviceDate&&!!item.trip?.id)
     .map(item=>vehicleObservations.retained(item.serviceDate!,item.trip!.id!,now))
     .filter((item):item is Feature=>item!==null);
    return [...snapshots,...remembered];
   })(),
   candidateStops:detail.key===key?detail.stops:undefined,
   continuations:transition.key===transitionKey?transition.data:undefined,now,serviceDate:date
  });
 },[enabled,effectiveStop,index,selectedStopId,readyBoard,ownTripId,stops,ownDelay,ownObservedAt,ownFeature,settings,currentIndex,
  live,knownFeatures,detail,transition,transitionKey,key,now,complete]);
 useEffect(()=>{
  if(!result||!readyBoard||!selectedStopId)return;
  recordNeighbourDiagnostic({
   at:Date.now(),kind:'filter',stopId:selectedStopId,
   stopName:stop?.name??'',tripId:ownTripId,
   endpoint:'parseNeighbourBoard',
   counts:{...summarizeNeighbourBoardCounts(readyBoard,selectedStopId),
    displayed:result.rows.length,
    withVehicle:result.rows.filter(row=>!!row.vehicle).length,
    withOrder:result.rows.filter(row=>row.order!=='?').length},
   note:'Panel result after verified physical-platform, road-mode, service-time and ETA filtering'
  });
 // Logs only when board or enrichment changes, not every display countdown tick.
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[key,readyBoard,live,detail]);
 async function probeDepartureBoard(){
  const context={stopId:selectedStopId,stopName:stop?.name??'',tripId:ownTripId,
   endpoint:'/v2/pid/departureboards · MANUAL TEST'};
  const nowAt=Date.now();
  if(!token||!selectedStopId){
   recordNeighbourDiagnostic({...context,at:nowAt,kind:'blocked',
    note:!token?'Diagnostický test: chybí API klíč':'Diagnostický test: chybí GTFS stop_id'});
   return;
  }
  recordNeighbourDiagnostic({...context,at:nowAt,kind:'request',
   note:'Ruční test bez ohledu na automatické zapnutí. ids[]='+selectedStopId});
  try{
   const body=await golemioJson<DepartureBoard>(
    departureBoardUrl([selectedStopId]),token,0,'low',{source:'neighbourDiagnostic'});
   recordNeighbourDiagnostic({...context,at:Date.now(),kind:'response',
    elapsedMs:Date.now()-nowAt,
    shape:summarizeNeighbourBoardResponse(body),
    counts:summarizeNeighbourBoardCounts(body,selectedStopId),
    note:'Ruční diagnostický test dokončen'});
  }catch(e){
   const message=e instanceof Error?e.message:String(e);
   const status=/HTTP\\s+(\\d{3})/i.exec(message);
   recordNeighbourDiagnostic({...context,at:Date.now(),kind:'error',
    elapsedMs:Date.now()-nowAt,httpStatus:status?Number(status[1]):null,
    note:'Ruční diagnostický test: '+message.slice(0,350)});
  }
 }
 const activeState=boardState.key===key?boardState:null;
 const refreshing=enabled&&(!!activeState?.loading||livePending||detailPending||transitionPending);
 const incomplete=!!readyBoard&&!complete;
 useEffect(()=>{
  if(enabled&&complete&&!refreshing&&!activeState?.error&&!liveIncomplete)setCompletedAt(old=>old.key===key&&old.cycle===refreshCycle&&old.boardAt===activeState?.at?old:{key,cycle:refreshCycle,boardAt:activeState?.at,at:Date.now()});
 },[enabled,key,complete,refreshing,activeState?.at,activeState?.error,liveIncomplete,refreshCycle]);
 busy.current=refreshing;
 return {result,gate,probeDepartureBoard,complete,liveIncomplete:liveIncomplete||incomplete,refresh:()=>requestRefresh(true),
  loading:refreshing,
  error:activeState?.error||(liveIncomplete?'Část poloh nebo detailů spojů není dostupná.':incomplete&&!refreshing?'Načtení není úplné. Zkus obnovit data.':''),
  updatedAt:completedAt.key===key?completedAt.at:0};
}
