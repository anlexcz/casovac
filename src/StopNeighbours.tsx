import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import type {ReactNode} from 'react';
import type {NeighbourResult,NeighbourSettings} from './stopNeighbours.ts';
import {formatNeighbourDelay} from './stopNeighbours.ts';
import {emptyStableNeighbours,reconcileNeighbours} from './stableNeighbours.ts';
import {orderColour,scheduledSeconds} from './neighbourOrderColour.ts';
import type {OrderColour} from './neighbourOrderColour.ts';
import {neighbourBoardNotice} from './neighbourPanelStatus.ts';
import './stopNeighbours.css';
import {observationQuality} from './telemetry.ts';
import {datedTripKey} from './datedDepartures.ts';

type Props={
 refreshControl?:ReactNode;clockNow?:number;data:NeighbourResult|null;loading:boolean;error:string;updatedAt:number;
 liveIncomplete?:boolean;
 ownLine:string;ownOrder:string;ownVehicle:string;
 colourOrder:NeighbourSettings['colourOrder'];
 tolerance:number;hysteresis:number;
};
export default function StopNeighbours({
 data,clockNow,refreshControl,loading,error,updatedAt,ownLine,ownOrder,ownVehicle,liveIncomplete=false,
 colourOrder,tolerance,hysteresis
}:Props){
 const [stable,setStable]=useState(emptyStableNeighbours);
 const [localClock,setClock]=useState(Date.now());
 const clock=clockNow??localClock;
 useEffect(()=>{
  if(clockNow!==undefined)return;
  const timer=window.setInterval(()=>setClock(Date.now()),10000);
  return()=>window.clearInterval(timer);
 },[clockNow!==undefined]);
 const colours=useRef(new Map<string,OrderColour>());
 const incoming=data?.rows??[];
 useEffect(()=>{
  // New API batches update existing rows by tripId. Already verified trips
  // survive incomplete responses; complete revisions may remove them.
  setStable(old=>reconcileNeighbours(old,incoming,updatedAt,!!data&&!loading&&!error&&!liveIncomplete,Date.now()));
 },[data,updatedAt,loading,error,liveIncomplete]);
 const ownData=data;
 const ownSchedule=ownData?.ownSchedule??'';
 const ownSeconds=scheduledSeconds(ownSchedule);
 const ownQuality=observationQuality(data?.ownObservedAt??null,clock);
 const ownDelay=(ownQuality==='fresh'||ownQuality==='last-known')?data?.ownDelay??null:null;
 const quality=(entry:(typeof stable.entries)[number])=>observationQuality(entry.lastLiveAt,clock);
 const usable=(entry:(typeof stable.entries)[number])=>quality(entry)==='fresh'||quality(entry)==='last-known';
 const source=(q:string)=>{const label=q==='fresh'?'Čerstvá živá data':q==='last-known'?'Poslední známá data':'Podle jízdního řádu';return <span role="img" aria-label={label} title={label} className={'sn-source-dot sn-source-'+q}/>;};
 const scheduleClock=(value:string)=>{const seconds=scheduledSeconds(value);return seconds===null?'—':String(Math.floor(seconds/3600)%24).padStart(2,'0')+':'+String(Math.floor(seconds/60)%60).padStart(2,'0');};
 const rowsRef=useRef<HTMLDivElement>(null);
 const previousRects=useRef(new Map<string,{top:number;height:number;node:HTMLElement}>());
 useLayoutEffect(()=>{
  const container=rowsRef.current;
  if(!container)return;
  const nodes=Array.from(container.querySelectorAll<HTMLElement>('[data-neighbour-key]'));
  const next=new Map<string,{top:number;height:number;node:HTMLElement}>();
  const reduced=window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  for(const node of nodes){
   const key=node.dataset.neighbourKey!;
   const top=node.offsetTop;
   next.set(key,{top,height:node.offsetHeight,node});
   const old=previousRects.current.get(key);
   if(reduced||typeof node.animate!=='function')continue;
   if(!old&&previousRects.current.size){
    node.animate([{opacity:0,transform:'translateY(-5px)'},{opacity:1,transform:'translateY(0)'}],{duration:220,easing:'ease-out'});
   }else if(old&&old.top!==top){
    const current=node.getBoundingClientRect().top-container.getBoundingClientRect().top;
    const offset=old.top-top+(current-top);
    node.getAnimations?.().forEach(a=>a.cancel());
    node.animate([{transform:'translateY('+offset+'px)'},{transform:'translateY(0)'}],{duration:220,easing:'ease-out'});
   }
  }
  if(!reduced)for(const [key,old] of previousRects.current){
   if(next.has(key))continue;
   const ghost=old.node.cloneNode(true) as HTMLElement;
   ghost.removeAttribute('data-neighbour-key');ghost.removeAttribute('id');
   ghost.setAttribute('aria-hidden','true');ghost.classList.add('sn-exit-ghost');
   Object.assign(ghost.style,{top:old.top+'px',height:old.height+'px'});
   if(typeof ghost.animate!=='function')continue;
   container.appendChild(ghost);
   const animation=ghost.animate([{opacity:1,transform:'translateY(0)'},{opacity:0,transform:'translateY(-6px)'}],{duration:180,easing:'ease-in',fill:'forwards'});
   animation.onfinish=()=>ghost.remove();animation.oncancel=()=>ghost.remove();
  }
  previousRects.current=next;
 });
 useLayoutEffect(()=>()=>{previousRects.current.clear();},[]);
 const service=(entry:(typeof stable.entries)[number])=>{
  const row=entry.row;
  const difference=ownSeconds!==null&&ownDelay!==null&&row.delay!==null&&usable(entry)?
   row.scheduledSeconds+row.delay-(ownSeconds+ownDelay):null;
  const stale=quality(entry)==='last-known';
  const expired=!usable(entry);
  const previous=colours.current.get(datedTripKey(row.tripId,row.serviceDate))??'neutral';
  const tone=colourOrder&&!expired?
   orderColour(row.relative,difference,tolerance,previous,hysteresis):'neutral';
  colours.current.set(datedTripKey(row.tripId,row.serviceDate),tone);
  const arrowLabel=row.relative==='before'?'Patří před tebe':row.relative==='after'?'Patří za tebe':'Stejný čas dle JŘ';
  const toneLabel=tone==='good'?'odhadované pořadí odpovídá JŘ':tone==='risk'?'hrozí změna pořadí':tone==='uncertain'?'příjezdy jsou velmi blízko':'pořadí nelze ověřit';
  return <div className="sn-row" key={datedTripKey(row.tripId,row.serviceDate)} data-neighbour-key={datedTripKey(row.tripId,row.serviceDate)}>
   <span className={'sn-arrow sn-arrow-'+row.relative+' sn-tone-'+tone}
    aria-label={arrowLabel+'; '+toneLabel} title={arrowLabel+'; '+toneLabel}>
    {row.relative==='before'?'↑':row.relative==='after'?'↓':'→'}</span>
   <span className="sn-badge"><strong>{row.line}</strong><span>/{row.order}</span>
    {row.transition&&<small className="sn-chain" title={'Plánově navazuje na '+row.transition.fromLine+
     (row.transition.fromOrder==='?'?'':'/'+row.transition.fromOrder)+' · stejný GTFS blok'}>
     ← {row.transition.fromLine}{row.transition.fromOrder!=='?'?'/'+row.transition.fromOrder:''}</small>}
   </span>
   <span className="sn-vehicle" title={!row.vehicle&&row.transition?.fromVehicle?
    'Poslední ověřený vůz na příjezdovém tripu; pokračování není LIVE potvrzeno':undefined}>
    {row.vehicle?'#'+row.vehicle:row.transition?.fromVehicle?
     '#'+row.transition.fromVehicle+'* ':''}</span>
   <span className={'sn-delay sn-tone-'+tone+(stale?' sn-stale':'')}
    title={stale?'Poslední známá odchylka, probíhá ověření; nejde o čerstvou LIVE polohu':
     tone==='good'?'Odhadované pořadí odpovídá JŘ':
     tone==='risk'?'Odhadované pořadí se může obrátit':
     tone==='uncertain'?'Příjezdy jsou časově blízko':'Aktuální odchylka'}>
    {source(row.delay===null?'unknown':quality(entry))}
    {!expired&&row.delay!==null&&<span>{formatNeighbourDelay(row.delay)}</span>}
    
   </span>
   <time className="sn-time" title="Čas podle jízdního řádu">{scheduleClock(row.scheduled)}</time>
  </div>;
 };
 const own=<div className="sn-row sn-own" key="own" data-neighbour-key="own" aria-label="Tvůj spoj">
  <span className="sn-arrow sn-arrow-same">→</span>
  <span className="sn-badge"><strong>{ownLine}</strong><span>/{ownOrder}</span></span>
  <span className="sn-vehicle">{ownVehicle?'#'+ownVehicle:''}</span>
  <span className="sn-delay sn-tone-neutral">{source(ownDelay===null?'unknown':ownQuality)}{ownDelay!==null&&formatNeighbourDelay(ownDelay)}</span>
  <time className="sn-time" title="Čas podle jízdního řádu">{scheduleClock(ownSchedule)}</time>
 </div>;
 const notice=neighbourBoardNotice({ready:!!data,loading,error,rows:stable.entries.length,
  ownLive:ownDelay!==null&&ownQuality==='fresh',verifiedPeers:stable.entries.filter(e=>e.missingCycles===0&&quality(e)==='fresh'&&e.row.delay!==null).length,
  liveIncomplete});
 const ordered=stable.entries.map(entry=>({entry,time:entry.row.scheduledSeconds+
  (usable(entry)?entry.row.delay??0:0)}));
 const ownTime=ownSeconds===null?null:ownSeconds+(ownDelay??0);
 const timeline=[...ordered.map(x=>({time:x.time,node:service(x.entry)})),
  ...(ownTime===null?[]:[{time:ownTime,node:own}])].sort((a,b)=>a.time-b.time);
 return <div className="sn-panel" aria-label="Okolní spoje na stejné nástupní hraně">
  <div className="sn-rows" ref={rowsRef}>{timeline.map(x=>x.node)}</div>
  <div className="sn-fixed-status" role="status" title={error||notice.detail}>
   <span>{error?'Výpadek načítání':loading&&!timeline.length?'Načítám…':!loading&&!liveIncomplete&&data&&stable.entries.length===0?notice.text:''}</span>
   {refreshControl??<span title="Stáří posledního dokončeného načtení">{updatedAt>0?Math.max(0,Math.floor((clock-updatedAt)/1000))+' s':'—'}</span>}
  </div>
 </div>;
}
