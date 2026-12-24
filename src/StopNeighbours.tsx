import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import type {NeighbourResult,NeighbourSettings} from './stopNeighbours.ts';
import {formatNeighbourDelay} from './stopNeighbours.ts';
import {emptyStableNeighbours,reconcileNeighbours,NEIGHBOUR_VISUAL_RETAIN_MS} from './stableNeighbours.ts';
import {orderColour,scheduledSeconds,predictedArrivalClock} from './neighbourOrderColour.ts';
import type {OrderColour} from './neighbourOrderColour.ts';
import {neighbourBoardNotice} from './neighbourPanelStatus.ts';
import './stopNeighbours.css';
import {datedTripKey} from './datedDepartures.ts';

type Props={
 data:NeighbourResult|null;loading:boolean;error:string;updatedAt:number;
 liveIncomplete?:boolean;
 ownLine:string;ownOrder:string;ownVehicle:string;
 colourOrder:NeighbourSettings['colourOrder'];
 tolerance:number;hysteresis:number;
};
export default function StopNeighbours({
 data,loading,error,updatedAt,ownLine,ownOrder,ownVehicle,liveIncomplete=false,
 colourOrder,tolerance,hysteresis
}:Props){
 const [stable,setStable]=useState(emptyStableNeighbours);
 const lastOwn=useRef<{data:NeighbourResult;lastLiveAt:number|null}|null>(null);
 const [clock,setClock]=useState(Date.now());
 useEffect(()=>{
  const timer=window.setInterval(()=>setClock(Date.now()),10000);
  return()=>window.clearInterval(timer);
 },[]);
 const colours=useRef(new Map<string,OrderColour>());
 const incoming=data?.rows??[];
 useEffect(()=>{
  // New API batches update existing rows by tripId. Already verified trips
  // stay visible, including when they pass the platform or cease reporting.
  setStable(old=>reconcileNeighbours(old,incoming,updatedAt,!loading,Date.now()));
 },[data,updatedAt,loading]);
 if(data?.ownSchedule){
  if(data.ownDelay!==null)lastOwn.current={data,lastLiveAt:Date.now()};
  else if(lastOwn.current?.data.ownSchedule!==data.ownSchedule)
   lastOwn.current={data,lastLiveAt:null};
 }
 const ownData=data?.ownSchedule?data:lastOwn.current?.data??null;
 const ownSchedule=ownData?.ownSchedule??'';
 const ownSeconds=scheduledSeconds(ownSchedule);
 const ownCache=lastOwn.current;
 const ownDelay=data?.ownDelay!==null&&data?.ownDelay!==undefined?data.ownDelay:
  ownCache?.data.ownSchedule===ownSchedule&&ownCache.lastLiveAt!==null&&
  clock-ownCache.lastLiveAt<NEIGHBOUR_VISUAL_RETAIN_MS?ownCache.data.ownDelay:null;
 const rowsRef=useRef<HTMLDivElement>(null);
 const previousRects=useRef(new Map<string,number>());
 useLayoutEffect(()=>{
  const nodes=Array.from(rowsRef.current?.querySelectorAll<HTMLElement>('[data-neighbour-key]')??[]);
  const next=new Map<string,number>();
  const reduced=window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  for(const node of nodes){
   const key=node.dataset.neighbourKey!;
   const top=node.offsetTop;
   next.set(key,top);
   const old=previousRects.current.get(key);
   if(!reduced&&old!==undefined&&old!==top&&typeof node.animate==='function'){
    node.getAnimations?.().forEach(a=>a.cancel());
    node.animate([{transform:'translateY('+(old-top)+'px)'},{transform:'translateY(0)'}],{duration:220,easing:'ease-out'});
   }
  }
  previousRects.current=next;
 });
 const service=(entry:(typeof stable.entries)[number])=>{
  const row=entry.row;
  const difference=ownSeconds!==null&&ownDelay!==null&&row.delay!==null&&entry.lastLiveAt!==null&&clock-entry.lastLiveAt<NEIGHBOUR_VISUAL_RETAIN_MS?
   row.scheduledSeconds+row.delay-(ownSeconds+ownDelay):null;
  const relativeSeconds=ownSeconds===null?null:row.scheduledSeconds+(entry.lastLiveAt!==null&&clock-entry.lastLiveAt<NEIGHBOUR_VISUAL_RETAIN_MS?row.delay??0:0)-(ownSeconds+(ownDelay??0));
  const stale=entry.missingCycles>0||entry.lastLiveAt!==null&&clock-entry.lastLiveAt>=60000;
  const expired=entry.lastLiveAt!==null&&clock-entry.lastLiveAt>=NEIGHBOUR_VISUAL_RETAIN_MS;
  const previous=colours.current.get(datedTripKey(row.tripId,row.serviceDate))??'neutral';
  const tone=colourOrder&&!expired?
   orderColour(row.relative,difference,tolerance,previous,hysteresis):'neutral';
  colours.current.set(datedTripKey(row.tripId,row.serviceDate),tone);
  const estimated=!expired?predictedArrivalClock(row.scheduledSeconds,row.delay,ownData?.serviceDate):null;
  const arrowLabel=row.relative==='before'?'Patří před tebe':row.relative==='after'?'Patří za tebe':'Stejný čas dle JŘ';
  const toneLabel=tone==='good'?'odhadované pořadí odpovídá JŘ':tone==='risk'?'hrozí změna pořadí':tone==='uncertain'?'příjezdy jsou velmi blízko':'pořadí nelze ověřit';
  return <div className="sn-row" key={datedTripKey(row.tripId,row.serviceDate)} data-neighbour-key={datedTripKey(row.tripId,row.serviceDate)}>
   <span className={'sn-arrow sn-arrow-'+row.relative+' sn-tone-'+tone}
    aria-label={arrowLabel+'; '+toneLabel} title={arrowLabel+'; '+toneLabel}>
    {row.relative==='before'?'↑':row.relative==='after'?'↓':'→'}</span>
   <span className="sn-badge">{row.line}/{row.order}
    {row.transition&&<small className="sn-chain" title={'Plánově navazuje na '+row.transition.fromLine+
     (row.transition.fromOrder==='?'?'':'/'+row.transition.fromOrder)+' · stejný GTFS blok'}>
     ← {row.transition.fromLine}{row.transition.fromOrder!=='?'?'/'+row.transition.fromOrder:''}</small>}
   </span>
   <span className="sn-vehicle" title={!row.vehicle&&row.transition?.fromVehicle?
    'Poslední ověřený vůz na příjezdovém tripu; pokračování není LIVE potvrzeno':undefined}>
    {row.vehicle?'#'+row.vehicle:row.transition?.fromVehicle?
     '#'+row.transition.fromVehicle+'* ':'—'}</span>
   <span className={'sn-delay sn-tone-'+tone+(stale?' sn-stale':'')}
    title={stale?'Poslední známá odchylka, probíhá ověření; nejde o čerstvou LIVE polohu':
     tone==='good'?'Odhadované pořadí odpovídá JŘ':
     tone==='risk'?'Odhadované pořadí se může obrátit':
     tone==='uncertain'?'Příjezdy jsou časově blízko':'Aktuální odchylka'}>
    {row.delay===null||expired?<span className="sn-plan-tag" title="Odchylka není ověřena, zobrazený čas je podle jízdního řádu">JŘ</span>:<span>{formatNeighbourDelay(row.delay)}</span>}
    {estimated!==null&&<span className="sn-estimated" title={'Předpokládaný příjezd '+estimated}>({estimated})</span>}
   </span>
   <time className="sn-time" title={estimated??row.scheduled}>{relativeSeconds===null?'—':formatNeighbourDelay(relativeSeconds)}</time>
  </div>;
 };
 const own=<div className="sn-row sn-own" key="own" data-neighbour-key="own" aria-label="Tvůj spoj">
  <span className="sn-arrow sn-arrow-same">→</span>
  <span className="sn-badge">{ownLine}/{ownOrder}</span>
  <span className="sn-vehicle">{ownVehicle?'#'+ownVehicle:'—'}</span>
  <span className="sn-delay sn-tone-neutral">{ownDelay===null?'—':formatNeighbourDelay(ownDelay)}</span>
  <time className="sn-time" title={ownSchedule}>0:00</time>
 </div>;
 const notice=neighbourBoardNotice({ready:!!data,loading,error,rows:stable.entries.length,
  ownLive:ownDelay!==null,verifiedPeers:stable.entries.filter(e=>e.missingCycles===0&&e.lastLiveAt!==null&&clock-e.lastLiveAt<60000&&e.row.delay!==null).length,
  liveIncomplete});
 const ordered=stable.entries.map(entry=>({entry,time:entry.row.scheduledSeconds+
  (entry.lastLiveAt!==null&&clock-entry.lastLiveAt<NEIGHBOUR_VISUAL_RETAIN_MS?entry.row.delay??0:0)}));
 const ownTime=ownSeconds===null?null:ownSeconds+(ownDelay??0);
 const timeline=[...ordered.map(x=>({time:x.time,node:service(x.entry)})),
  ...(ownTime===null?[]:[{time:ownTime,node:own}])].sort((a,b)=>a.time-b.time);
 return <div className="sn-panel" aria-label="Okolní spoje na stejné nástupní hraně">
  {timeline.length>0&&<div className="sn-rows" ref={rowsRef}>{timeline.map(x=>x.node)}</div>}
  {stable.entries.length?<>
   {notice.kind==='partial'&&<p className="sn-coverage" role="status"><span className="sn-plan-tag">JŘ</span> {notice.text}. {notice.detail}</p>}
  </>:<p className={'sn-status sn-status-'+notice.kind} role="status">
   <span className="sn-status-icon" aria-hidden="true">{notice.kind==='none'?'✓':notice.kind==='loading'?'…':notice.kind==='error'?'!':'i'}</span>
   <span><strong>{notice.text}</strong><small>{notice.detail}</small></span>
  </p>}
 </div>;
}
