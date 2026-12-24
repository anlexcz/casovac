import {Fragment,useLayoutEffect,useRef,useState} from 'react';
import type {ReactNode} from 'react';
import type {Stop} from './tripData';
import {formatStopTime} from './tripData';
import {departureClock} from './departureClock.ts';
import {chainBoard} from './chainStops';
import type {PlatformMarker} from './autoPlatformLifecycle.ts';

type Props={
 stops:Stop[];index:number|null;tripId:string;remaining:number|null;terminalWaiting:boolean;terminalRegistered?:boolean;
 neighbourPlatformCode?:string;neighboursEnabled?:boolean;neighbourIndex?:number|null;neighbourContent?:ReactNode;
 connectionMarkers?:Record<number,PlatformMarker>;
 expanded:boolean;onExpand:()=>void;onOpenStop:(index:number)=>void;animate:boolean;neutralClock?:boolean;
 continuation:{line:string;order:string;stops:Stop[]}|null;
 predecessor:{line:string;order:string;stops:Stop[]}|null;
 activeLine:string;visualBoundary:boolean;
};
// Keep the closing region in flow until its transition finishes. Its
// content is inert immediately, and live updates never restart the animation.
function InlineNeighbour({open,children}:{open:boolean;children?:ReactNode}){
 const [retained,setRetained]=useState(open);
 const [visible,setVisible]=useState(false);
 const last=useRef<ReactNode>(null);
 const region=useRef<HTMLDivElement|null>(null);
 useLayoutEffect(()=>{if(!open&&region.current?.contains(document.activeElement)){const trigger=region.current.previousElementSibling;const target=trigger?.matches('[tabindex="0"]')?trigger:trigger?.querySelector('button:not(:disabled)');if(target instanceof HTMLElement)target.focus();}},[open]);
 useLayoutEffect(()=>{if(open)last.current=children;},[open,children]);
 useLayoutEffect(()=>{
  let frame=0,second=0;
  let timer:number|undefined;
  const reduced=window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if(open){
   setRetained(true);
   if(reduced)setVisible(true);
   else frame=requestAnimationFrame(()=>{second=requestAnimationFrame(()=>setVisible(true));});
  }else{
   setVisible(false);
   if(reduced)setRetained(false);
   else timer=window.setTimeout(()=>setRetained(false),240);
  }
  return()=>{cancelAnimationFrame(frame);cancelAnimationFrame(second);if(timer!==undefined)window.clearTimeout(timer);};
 },[open]);
 if(!open&&!retained)return null;
 return <div className={'sn-inline-motion'+(visible?' sn-inline-visible':'')} aria-hidden={!open} ref={node=>{region.current=node;if(node)node.toggleAttribute('inert',!open);}}>
  <div className="sn-inline-clip">{open?children:last.current}</div>
 </div>;
}
function signed(remaining:number|null){
 if(remaining===null)return '—';
 const elapsed=-remaining,abs=Math.abs(elapsed);
 return (elapsed<0?'−':'+')+String(Math.floor(abs/60)).padStart(2,'0')+':'+String(abs%60).padStart(2,'0');
}
type Snapshot={
 trip:string;index:number;rects:Map<number,DOMRect>;
 previousName:string;previousTime:string;previousOffset:string;background:string;color:string;
};
export default function StopBoard({stops,index,tripId,remaining,terminalWaiting,terminalRegistered=false,expanded,onExpand,onOpenStop,animate,neutralClock=false,continuation,predecessor,activeLine,visualBoundary,connectionMarkers={},neighboursEnabled=true,neighbourIndex=null,neighbourContent,neighbourPlatformCode}:Props){
 const stack=useRef<HTMLDivElement|null>(null);
 const activeCard=useRef<HTMLDivElement|null>(null);
 const previous=useRef<Snapshot|null>(null);
 const motion=useRef<Animation[]>([]);

 const board=chainBoard(stops,predecessor,continuation,activeLine);
 const allStops=board.stops;
 const currentIndex=index===null?-1:board.offset+index;
 const valid=index!==null&&index>=0&&index<stops.length;
 const current=valid?allStops[currentIndex]?.stop:null;
 const end=expanded?allStops.length:Math.min(allStops.length,Math.max(currentIndex+7,neighbourIndex===null?0:board.offset+neighbourIndex+1));
 const shown=valid?allStops.slice(currentIndex+1,end):[];
 const {clock,hideOffset}=departureClock(remaining,neutralClock,terminalWaiting,terminalRegistered);
 const platform=(i:number)=>neighbourIndex===i&&neighbourPlatformCode?<span className="sn-platform-badge">{neighbourPlatformCode}</span>:null;
 const marker=(kind:PlatformMarker|undefined)=>kind==='join'?
  <span className="stopLinkMark stopLinkMark-join" aria-label="Připojuje se jiná tramvajová linka"
   title="Zastávka, kde se připojuje další tramvajová linka">●</span>:null;

 useLayoutEffect(()=>{
  const root=stack.current,card=activeCard.current;
  if(!root||!card)return;
  const old=previous.current;
  const changed=old!==null&&(old.trip!==tripId||old.index!==currentIndex);
  if(changed||!animate){motion.current.forEach(a=>a.cancel());motion.current=[];}
  // Only following stops have measured positions. The active coloured card is
  // a permanent layout anchor and must never participate in the FLIP movement.
  const nodes=Array.from(root.querySelectorAll<HTMLElement>('.upcomingStop[data-stop-index]'));
  const rects=new Map<number,DOMRect>();
  for(const node of nodes){
   const n=Number(node.dataset.stopIndex);
   if(Number.isInteger(n)){const rect=node.getBoundingClientRect();const transform=getComputedStyle(node).transform;const dy=transform==='none'?0:new DOMMatrixReadOnly(transform).m42;rects.set(n,new DOMRect(rect.x,rect.y-dy,rect.width,rect.height));}
  }
  const cardStyle=getComputedStyle(card);
  const background=cardStyle.backgroundColor,color=cardStyle.color;
  const sequential=old!==null&&old.trip===tripId&&currentIndex>old.index;
  const reduced=typeof window.matchMedia==='function'&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if(sequential&&animate&&!reduced&&typeof Element.prototype.animate==='function'){
   const incoming:Animation[]=[];
   // The lower rows slide into their new positions; never move the anchor card.
   for(const node of nodes){
    const n=Number(node.dataset.stopIndex),before=old.rects.get(n);
    if(!before)continue;
    const dy=before.top-node.getBoundingClientRect().top;
    if(Math.abs(dy)<1)continue;
    incoming.push(node.animate([{transform:'translateY('+dy+'px)'},{transform:'translateY(0)'}],
     {duration:240,fill:'backwards',easing:'cubic-bezier(.22,1,.36,1)'}));
   }

   // Render a text-only snapshot of the departing stop OVER the fixed card.
   // The new stop waits until the departing text is invisible; neither card nor its background
   // moves or disappears, including during a colour/state change.
   card.querySelectorAll('.departingTextGhost').forEach(ghost=>ghost.remove());
   const ghost=document.createElement('div');
   ghost.className='departingTextGhost';
   ghost.setAttribute('aria-hidden','true');
   const name=document.createElement('span');
   name.className='activeStopName';name.textContent=old.previousName;
   const numbers=document.createElement('span');
   numbers.className='departureNumbers';
   const offset=document.createElement('span');
   offset.className='liveOffset';offset.textContent=old.previousOffset;
   const time=document.createElement('span');
   time.className='scheduledTime';time.textContent=old.previousTime;
   numbers.append(offset,time);
   ghost.append(name,numbers);
   card.appendChild(ghost);
   const departing=ghost.animate([
    {opacity:1,transform:'translateY(0)'},
    {opacity:0,transform:'translateY(-12px)'}
   ],{duration:120,fill:'forwards',easing:'ease-in'});
   motion.current.push(departing);
   const hold=card.animate([{backgroundColor:old.background,color:old.color},{backgroundColor:old.background,color:old.color}],{duration:120,fill:'both'});
   hold.pause();hold.currentTime=0;
   motion.current.push(hold);
   departing.oncancel=()=>ghost.remove();
   for(const element of Array.from(card.children)){
    if(element===ghost)continue;
    incoming.push((element as HTMLElement).animate([
     {opacity:0,transform:'translateY(12px)'},
     {opacity:1,transform:'translateY(0)'}
    ],{duration:240,fill:'backwards',easing:'cubic-bezier(.22,1,.36,1)'}));
   }
   for(const animation of incoming){animation.pause();animation.currentTime=0;}
   motion.current.push(...incoming);
   departing.onfinish=()=>{
    ghost.remove();
    hold.cancel();
    for(const animation of incoming)if(animation.playState==='paused')animation.play();
   };
  }
  previous.current=!valid||!current?null:{
   trip:tripId,index:currentIndex,rects,previousName:current.name,
   previousTime:formatStopTime(current.departure||current.arrival),
   previousOffset:hideOffset?'—':signed(remaining),background,color
  };
 },[currentIndex,tripId,stops,expanded,animate,terminalWaiting,neighbourIndex]);
 useLayoutEffect(()=>()=>{motion.current.forEach(a=>a.cancel());motion.current=[];},[]);
 useLayoutEffect(()=>{if(previous.current){previous.current.previousOffset=hideOffset?'—':signed(remaining);if(activeCard.current&&!motion.current.some(a=>a.playState==='running'||a.playState==='paused')){const style=getComputedStyle(activeCard.current);previous.current.background=style.backgroundColor;previous.current.color=style.color;}}},[remaining,hideOffset,clock]);
 if(!current)return null;
 return <div className="boardStack mainStopBoard" ref={stack} role="group" aria-label="Zastávkový jízdní řád">
  <div ref={activeCard} className={'activeDeparture '+clock+(neighboursEnabled?' sb-current-interactive':'')}
   role={neighboursEnabled?"button":undefined} tabIndex={neighboursEnabled?0:undefined} aria-expanded={neighboursEnabled?neighbourIndex===index:undefined} aria-label={'Okolní spoje: '+current.name+', čas podle jízdního řádu '+formatStopTime(current.departure||current.arrival)+', časový rozdíl '+(hideOffset?'nedostupný':signed(remaining))}
   onClick={neighboursEnabled?()=>onOpenStop(index!):undefined}
   onKeyDown={e=>{if(neighboursEnabled&&(e.key==='Enter'||e.key===' ')){e.preventDefault();onOpenStop(index!);}}}>
   <span className="activeStopName">{current.name}{marker(connectionMarkers[index!])}{platform(index!)}</span>
   <span className="departureNumbers">
    <span className="liveOffset" aria-label="Časový rozdíl vůči jízdnímu řádu">{hideOffset?'—':signed(remaining)}</span>
    <time className="scheduledTime" aria-label="Čas podle jízdního řádu">{formatStopTime(current.departure||current.arrival)}</time>
   </span>
  </div>
  <InlineNeighbour key={tripId+'|'+index} open={neighbourIndex===index}>{neighbourIndex===index?neighbourContent:null}</InlineNeighbour>
  {shown.map(entry=>{
   const {stop,index:n,continuation:isNext,changeTo,localIndex}=entry;
   return <Fragment key={(isNext?'next-':'current-')+n}>
    {changeTo&&!visualBoundary&&<div className="chainTransitionNote"><span aria-hidden="true">↳</span> Dále jako linka <strong>{changeTo}</strong></div>}
    <div data-stop-index={n} className={"upcomingStop"+(!isNext&&neighbourIndex===localIndex?" upcomingStopOpen":"")}>
     {isNext||!neighboursEnabled?(
      <div className="upcomingButton chainUpcoming">
       <span className="upcomingName">{stop.name}{!isNext&&marker(connectionMarkers[localIndex])}</span>
       <time className="upcomingTime">{formatStopTime(stop.departure||stop.arrival)}</time>
      </div>
     ):(
      <button type="button" className="upcomingButton" aria-expanded={neighbourIndex===localIndex} onClick={()=>onOpenStop(localIndex)} title={'Okolní spoje: '+stop.name}>
       <span className="upcomingName">{stop.name}{marker(connectionMarkers[localIndex])}{platform(localIndex)}</span>
       <time className="upcomingTime">{formatStopTime(stop.departure||stop.arrival)}</time>
      </button>
     )}
    </div>
    {!isNext&&<InlineNeighbour key={tripId+'|'+localIndex} open={neighbourIndex===localIndex}>{neighbourIndex===localIndex?neighbourContent:null}</InlineNeighbour>}
   </Fragment>;
  })}
  {(expanded?allStops.length-currentIndex-1>6:end<allStops.length)&&<button type="button" className="moreStops" aria-expanded={expanded} onClick={onExpand}>
   {expanded?'Zobrazit méně':'Zobrazit dalších '+Math.max(0,allStops.length-end)+' zastávek'}
   <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path d={expanded?'m6 15 6-6 6 6':'m6 9 6 6 6-6'} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>
  </button>}
 </div>;
}
