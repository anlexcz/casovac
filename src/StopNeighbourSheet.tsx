import {useEffect,useState} from 'react';
import StopNeighbours from './StopNeighbours';
import type {NeighbourResult,NeighbourSettings} from './stopNeighbours';
import './stopNeighbourSheet.css';

type Props={
 open:boolean;stopKey:string;name:string;platformCode:string;data:NeighbourResult|null;updatedAt:number;
 colourOrder:NeighbourSettings['colourOrder'];tolerance:number;hysteresis:number;
 loading:boolean;error:string;liveIncomplete?:boolean;ownLine:string;ownOrder:string;ownVehicle:string;
 remainingSeconds:number|null;countdownTotalSeconds:number;onInteraction:()=>void;onClose:()=>void;onRefresh:()=>void;
};
export default function StopNeighbourSheet({
 open,stopKey,name,data,updatedAt,loading,error,liveIncomplete,colourOrder,tolerance,hysteresis,ownLine,ownOrder,ownVehicle,remainingSeconds,countdownTotalSeconds,onInteraction,onClose,onRefresh
}:Props){
 const [ageNow,setAgeNow]=useState(Date.now());
 useEffect(()=>{
  if(!open)return;
  setAgeNow(Date.now());
  const id=window.setInterval(()=>setAgeNow(Date.now()),1000);
  return()=>window.clearInterval(id);
 },[open]);
 const age=updatedAt>0?Math.max(0,Math.floor((ageNow-updatedAt)/1000)):null;
 const countdownRatio=remainingSeconds!==null&&countdownTotalSeconds>0?
  Math.max(0,Math.min(1,remainingSeconds/countdownTotalSeconds)):null;
 return <div className={'sn-sheet-layer'+(open?' sn-sheet-open':'')}
  aria-hidden={!open}>

  <section className="sn-sheet" role="region" onKeyDown={e=>{if(e.key==='Escape'){e.stopPropagation();onClose();}}}
   onPointerDown={onInteraction} onWheel={onInteraction} onTouchMove={onInteraction}
   aria-label={'Okolní spoje: '+name}>
   {countdownRatio!==null&&<div className="sn-sheet-timer" role="progressbar" aria-label="Čas do automatického zavření" aria-valuemin={0} aria-valuemax={countdownTotalSeconds} aria-valuenow={Math.max(0,Math.ceil(remainingSeconds!))}><div className="sn-sheet-timer-fill" style={{transform:'scaleX('+countdownRatio+')'}}/></div>}
   <div className="sn-sheet-body">
    <StopNeighbours key={stopKey} data={data} clockNow={ageNow} updatedAt={updatedAt} loading={loading} error={error} liveIncomplete={liveIncomplete}
     colourOrder={colourOrder} tolerance={tolerance} hysteresis={hysteresis}
     ownLine={ownLine} ownOrder={ownOrder} ownVehicle={ownVehicle} refreshControl={<button type="button" disabled={loading} onClick={onRefresh} className={'sn-sheet-refresh'+(error?' sn-refresh-error':'')+(loading?' sn-refresh-spinning':'')}
     aria-label={loading?'Probíhá aktualizace':'Obnovit okolní spoje'}
     title={error|| (age===null?'Čekám na první data':'Poslední dokončené či částečné načtení před '+age+' s')}>
     <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true">
      <path d="M20 7v5h-5M4 17v-5h5M5.8 9A7 7 0 0 1 18 6.7L20 12M4 12l2 5.3A7 7 0 0 0 18.2 15" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
     </svg>
     <span>{loading?'…':age===null?'—':age+' s'}</span>
    </button>}/>
   </div>
  </section>
 </div>;
}
