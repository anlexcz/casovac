/** Monitor two scheduled peers and their verified consecutive GTFS block trips.
 * The physical vehicle is anchored by an actual observation of the original trip.
 * A GTFS block alone must never be advertised as confirmed live vehicle identity.
 */
import {useEffect,useMemo,useRef,useState} from 'react';
import type {MutableRefObject} from 'react';
import type {LivePositionStore} from './livePositionStore.ts';
import {PeerHistory} from './peerHistory.ts';
import {observationTimestamp} from './telemetry.ts';
import {PeerNotFoundCache} from './peerNotFoundCache.ts';
import {recordNetworkEvent} from './networkAudit.ts';
import {golemioJson,GolemioHttpError} from './golemioClient.ts';
import {routeOf,selectedTripId,vehicleId} from './featureUtils.ts';
import {tripPositionUrl,exactTripPosition,freshTripPosition} from './plannedPeerPosition.ts';
import {peerDutyCandidates} from './peerDutyContinuity.ts';
import {vehicleObservations} from './vehicleObservationStore.ts';
import {selectDutyLive} from './peerLiveResolve.ts';
import type {PeerLiveResolution} from './peerLiveResolve.ts';
import {dutyPhase} from './trackedDuty.ts';
import type {DutyPhase} from './trackedDuty.ts';
import type {DutyTrip} from './peerDutyContinuity.ts';
import type {Feature} from './featureUtils.ts';
import type {PlannedHeadways,PlannedPeer} from './plannedHeadways.ts';
import {datedTripKey} from './datedDepartures.ts';
import {matchesScheduledStart,scheduledTripStart} from './tripServiceDate.ts';

const unique=(features:Feature[],id:string,line:string,now:number,instants?:number[])=>{
 const matches=features.filter(f=>selectedTripId(f)===id&&routeOf(f)===line&&
  freshTripPosition(f,now)&&matchesScheduledStart(f,instants));
 const found=new Map<string,Feature>();
 for(const f of matches){const k=vehicleId(f),old=found.get(k);if(!old||(observationTimestamp(f)??0)>(observationTimestamp(old)??0))found.set(k,f);}
 return found.size===1?[...found.values()][0]:null;
};
export type PeerPositionStatus={ahead:'existing'|'direct'|'provisional'|'unavailable'|'none';
 behind:'existing'|'direct'|'provisional'|'unavailable'|'none'};
type Side='ahead'|'behind';
type CandidateSet={key:string;ahead:DutyTrip[];behind:DutyTrip[];verified:boolean};
export function usePlannedPeerPositions(args:{
 enabled:boolean;planned:PlannedHeadways;features:Feature[];token:string;now:number;
 date:string;livePositionStore:LivePositionStore;peerRefresh:MutableRefObject<(()=>Promise<void>)|null>;
}):{features:Feature[];status:PeerPositionStatus;tripIds:Record<Side,string>;
 updatedAt:number;loading:boolean;phases:Record<Side,DutyPhase>;
 reasons:Record<Side,PeerLiveResolution['reason']|'none'>;
 lastKnown:Record<Side,{vehicle:string;observedAt:number}|null>;
 historicalFeatures:Record<Side,Feature|null>;
 sideFeatures:Record<Side,Feature|null>;dutyIds:Record<Side,string>}{ 
 const {enabled,planned,features,token,now,date,livePositionStore,peerRefresh}=args;
 const ready=enabled&&planned.status==='ready'&&!!token.trim()&&!!date;
 const ahead=ready?planned.ahead:null,behind=ready?planned.behind:null;
 // Key on the scheduled duty, not the changing reference stop. The same
 // physical peer must not be forgotten at every stop transition.
 const sideDates={ahead:ahead?.serviceDate??date,behind:behind?.serviceDate??date};
 const sideKey=(side:Side,peer:PlannedPeer|null)=>datedTripKey(peer?.tripId??'',sideDates[side]);
 const key=ready?JSON.stringify([token,date,sideKey('ahead',ahead),sideKey('behind',behind)]):'';
 const dutyRefresh=Math.floor(now/300000);
 const [candidates,setCandidates]=useState<CandidateSet>({key:'',ahead:[],behind:[],verified:false});
 const [remote,setRemote]=useState<{key:string;values:Feature[];updatedAt:number;loading:boolean}>({
  key:'',values:[],updatedAt:0,loading:false
 });
 // Preserve an observed vehicle for the lifetime of this exact scheduled peer.
 // Never map an unrelated vehicle solely because it has a successor trip ID.
 const notFound=useRef(new PeerNotFoundCache());
 const known=useRef<Map<string,string>>(new Map());
 const history=useRef(new PeerHistory());
 const anchorDay=useRef('');
 const anchorScope=JSON.stringify([date,token]);
 if(anchorDay.current!==anchorScope){known.current.clear();notFound.current.clear();history.current.clear();anchorDay.current=anchorScope;}
 useEffect(()=>{
  if(!key){setCandidates({key:'',ahead:[],behind:[],verified:false});return;}
  let alive=true;
  const first=(p:PlannedPeer|null):DutyTrip[]=>
   p?[{tripId:p.tripId,line:p.line,startSeconds:p.departureSeconds,startInstants:p.startInstants}]:[];
  // Re-evaluate every five minutes as a far-away successor approaches.
  // Keep the previous verified duty while the static index is rechecked.
  setCandidates(old=>old.key===key?old:
   {key,ahead:first(ahead),behind:first(behind),verified:false});
  void Promise.all([ahead?peerDutyCandidates(ahead,sideDates.ahead,now):Promise.resolve([]),
   behind?peerDutyCandidates(behind,sideDates.behind,now):Promise.resolve([])
  ]).then(([a,b])=>{
   if(alive)setCandidates({key,ahead:a.length?a:first(ahead),behind:b.length?b:first(behind),verified:true});
  }).catch(()=>{});
  return()=>{alive=false;};
 // Confirm new block successors at least every five minutes; GTFS is
 // cached locally, and the old candidates stay visible while refreshing.
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[key,dutyRefresh]);
 const routes=useMemo(()=>({
  ahead:candidates.key===key?candidates.ahead:[],
  behind:candidates.key===key?candidates.behind:[]
 }),[candidates,key]);
 const jobs=(['ahead','behind'] as const).flatMap(side=>routes[side].map(p=>({...p,date:sideDates[side]})));
 const candidatesKey=JSON.stringify(jobs.map(p=>[datedTripKey(p.tripId,p.date),p.line,p.startInstants]));
 const shared=jobs.flatMap(j=>livePositionStore.trip({date:j.date,tripId:j.tripId,line:j.line,startInstants:j.startInstants??[]},now));
 const allLocal=[...features,...shared,...(remote.key===key?remote.values:[])];
 // One shared observation store for all panels. Original origin timestamps
 // remain untouched; HTTP success without a trip never deletes its sample.
 for(const job of jobs){
  vehicleObservations.observeMany(job.date,allLocal.filter(f=>selectedTripId(f)===job.tripId&&
   routeOf(f)===job.line&&matchesScheduledStart(f,job.startInstants)),now);
 }
 const remember=(side:Side,peer:PlannedPeer|null)=>{
  if(!peer)return;
  const original=unique(allLocal,peer.tripId,peer.line,now,peer.startInstants);
  if(original&&vehicleId(original)!=='—'){
   known.current.set(side+'|'+sideKey(side,peer),vehicleId(original));
   const block=routes[side].find(item=>item.tripId===peer.tripId)?.blockId;
   if(block)known.current.set('block|'+sideDates[side]+'|'+block,vehicleId(original));
   if(known.current.size>60)known.current.delete(known.current.keys().next().value!);
  }
 };
 remember('ahead',ahead);remember('behind',behind);
 useEffect(()=>{
  if(!key||!candidatesKey){setRemote({key:'',values:[],updatedAt:0,loading:false});return;}
  let alive=true;const controller=new AbortController();
  const distinct=[...new Map(jobs.map(j=>[datedTripKey(j.tripId,j.date),j])).values()];
  // Prefer existing line snapshot when it is fresh. Fetch only missing
  // exact trips, including a successor that crossed a route boundary.
  const refresh=async()=>{
  if(!alive||document.hidden)return;
  const generation=livePositionStore.captureGeneration();
  const missing=distinct.filter(p=>!unique(livePositionStore.trip({date:p.date,tripId:p.tripId,line:p.line,startInstants:p.startInstants??[]}),p.tripId,p.line,Date.now(),p.startInstants));
  const eligible=missing.filter(p=>{
   const blocked=notFound.current.blocked(datedTripKey(p.tripId,p.date),Date.now());
   if(blocked)recordNetworkEvent({source:'plannedPeerPositions',url:tripPositionUrl(p.tripId),kind:'rejected',reason:'peer-404-negative-cache',status:404});
   return !blocked;
  });
  setRemote(old=>({key,values:old.key===key?old.values:[],updatedAt:old.key===key?old.updatedAt:0,loading:!!eligible.length}));
  if(!eligible.length){
   setRemote(old=>({key,values:old.key===key?old.values:[],loading:false,updatedAt:Date.now()}));
   return;
  }
  await Promise.all(eligible.map(async p=>{
   try{
    const response=await golemioJson<unknown>(tripPositionUrl(p.tripId),token,8000,'medium',{signal:controller.signal,source:'plannedPeerPositions'});
    if(alive)notFound.current.clear(datedTripKey(p.tripId,p.date));
    return exactTripPosition(response,{tripId:p.tripId,line:p.line,
     order:'',scheduledGap:0,departureSeconds:p.startSeconds,referenceStopId:'',serviceDate:p.date,startInstants:p.startInstants});
   }catch(error){if(alive&&!controller.signal.aborted&&error instanceof GolemioHttpError)notFound.current.record(datedTripKey(p.tripId,p.date),error.status,Date.now());return null;}
  })).then(values=>{
   if(!alive)return;
   // Merge per trip; one failed request must not remove other measured trips.
   // The shared store rejects older origin timestamps and preserves missing
   // observations for 180s without pretending they are LIVE after 90s.
   const received=Date.now();
   livePositionStore.ingest(generation,values.filter((v):v is Feature=>v!==null),received);
   eligible.forEach((job,i)=>{const f=values[i];if(f)vehicleObservations.observe(job.date,f,received);});
   setRemote(old=>({key,values:[...new Map([
    ...(old.key===key?old.values:[]),
    ...values.filter((v):v is Feature=>v!==null)
   ].map(v=>[JSON.stringify([selectedTripId(v),scheduledTripStart(v)]),v])).values()],
    updatedAt:received,loading:false}));
  });
  };
  peerRefresh.current=refresh;
  return()=>{alive=false;controller.abort();if(peerRefresh.current===refresh)peerRefresh.current=null;};
 // Runs after the own-line snapshot in the shared cycle.
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[key,candidatesKey,token,livePositionStore,peerRefresh]);
 const current=allLocal;
 const find=(side:Side,peer:PlannedPeer|null)=>{
  if(!peer)return {feature:null,tripId:'',source:'none' as const,reason:'none' as const};
  const available=routes[side];
  const block=available.find(item=>item.tripId===peer.tripId)?.blockId;
  const anchor=known.current.get(side+'|'+sideKey(side,peer))||
   (block?known.current.get('block|'+sideDates[side]+'|'+block):undefined);
  const cached=available.map(candidate=>vehicleObservations.retained(sideDates[side],candidate.tripId,now))
   .filter((feature):feature is Feature=>feature!==null);
  const found=selectDutyLive({originalTripId:peer.tripId,candidates:available,
   features:[...current,...cached],now,anchor});
  if(!found.feature)return {feature:null,tripId:'',source:'unavailable' as const,
   reason:found.reason};
  if(found.confidence!=='provisional'&&block)known.current.set('block|'+sideDates[side]+'|'+block,vehicleId(found.feature));
  const own=unique(features,found.tripId,
   available.find(item=>item.tripId===found.tripId)?.line??peer.line,now,
   available.find(item=>item.tripId===found.tripId)?.startInstants);
  return {feature:found.feature,tripId:found.tripId,reason:found.reason,
   source:found.confidence==='provisional'?'provisional' as const:
    own?'existing' as const:'direct' as const};
 };
 const first=find('ahead',ahead),second=find('behind',behind);
 const historical=(side:Side,peer:PlannedPeer|null,feature:Feature|null)=>{
  if(!peer)return null;
  const id=sideKey(side,peer);
  if(feature)history.current.observe(id,feature,now);
  return history.current.get(id);
 };
 const lastKnown=(side:Side,peer:PlannedPeer|null)=>{
  if(!peer)return null;
  const ids=routes[side].map(c=>c.tripId);
  for(const id of [...ids].reverse()){
   const item=vehicleObservations.get(sideDates[side],id);
   if(item&&vehicleObservations.quality(sideDates[side],id,now)!=='expired')
    return {vehicle:item.vehicle,observedAt:item.observedAt};
  }
  return null;
 };
 const historicalFeatures={ahead:historical('ahead',ahead,first.feature),behind:historical('behind',behind,second.feature)};
 return {
  historicalFeatures,
  sideFeatures:{ahead:first.feature,behind:second.feature},
  features:[...new Set([first.feature,second.feature].filter((v):v is Feature=>v!==null))],
  status:{ahead:first.source,behind:second.source},
  reasons:{ahead:first.reason,behind:second.reason},
  tripIds:{ahead:first.tripId,behind:second.tripId},
  updatedAt:remote.updatedAt,loading:remote.loading,
  phases:{ahead:candidates.verified&&candidates.key===key?
   dutyPhase({candidates:routes.ahead,date:sideDates.ahead,now,feature:first.feature,historical:historicalFeatures.ahead}):'unknown',
   behind:candidates.verified&&candidates.key===key?
   dutyPhase({candidates:routes.behind,date:sideDates.behind,now,feature:second.feature,historical:historicalFeatures.behind}):'unknown'},
  lastKnown:{ahead:lastKnown('ahead',ahead),behind:lastKnown('behind',behind)},
  dutyIds:{ahead:candidates.verified&&candidates.key===key&&routes.ahead[0]?.blockId?
   'block:'+datedTripKey(routes.ahead[0].blockId,sideDates.ahead):'trip:'+sideKey('ahead',ahead),
   behind:candidates.verified&&candidates.key===key&&routes.behind[0]?.blockId?
    'block:'+datedTripKey(routes.behind[0].blockId,sideDates.behind):'trip:'+sideKey('behind',behind)}
 };
}
