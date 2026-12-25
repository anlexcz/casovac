import {observationQuality} from './telemetry.ts';
import type {ProgressConfidence} from './remoteProgress.ts';

export type TrackingPresentation={kind:'live'|'estimated'|'last-known'|'schedule'|'unavailable'|'loading'|'manual';
 label:string;detail:string;color:string;neutralClock:boolean;connection:string};
export function trackingPresentation(args:{
 now:number;sourceTimestamp:number|null;lastFetch:number|null;error:string;loading:boolean;
 hasVehicle:boolean;hasStop:boolean;manual:boolean;onboard:boolean;
 confidence:ProgressConfidence;dateVerified:boolean;
}):TrackingPresentation{
 const {now,sourceTimestamp,lastFetch,error,loading,hasVehicle,hasStop,manual,onboard,confidence,dateVerified}=args;
 const quality=observationQuality(sourceTimestamp,now);
 const age=sourceTimestamp===null||sourceTimestamp>now+10000?null:Math.max(0,Math.floor((now-sourceTimestamp)/1000));
 const connection=error?'Chyba spojení':loading?'Obnovuji data':lastFetch===null?'Bez odpovědi API':
  now-lastFetch>60000?'API bez obnovy':'API dostupné';
 const withAge=(detail:string)=>detail+(age===null?'': ' · měření před '+age+' s');
 const result=(kind:TrackingPresentation['kind'],label:string,detail:string,color:string,neutralClock=true)=>
  ({kind,label,detail,color,neutralClock,connection});
 if(manual&&hasStop)return result('manual','Ruční korekce','Ručně zvolená zastávka; odpočet skryt','statusAmber');
 if(!hasVehicle&&!hasStop&&loading)return result('loading','Načítám','Čekám na vozidlo a jízdní řád','statusGray');
 if(!hasStop)return result('unavailable','Bez polohy',hasVehicle?withAge('Aktuální zastávka není určena'):'Vůz není aktuálně nalezen','statusGray');
 if(quality==='fresh'&&hasVehicle&&lastFetch!==null&&now-lastFetch<=50000&&!error&&
  (confidence==='confirmed'||confidence==='terminal'||onboard)){
  return result('live','LIVE',withAge(dateVerified?'Poloha potvrzena · odpočet podle JŘ':'Poloha potvrzena · provozní den neověřen'),'statusGreen',!dateVerified);
 }
 if(onboard&&hasStop)return result('estimated','GPS · odhad',withAge('GPS telefonu, poloha vozu není čerstvě potvrzena'),'statusAmber',!dateVerified);
 if(quality==='fresh'&&hasVehicle)return result('estimated','Odhad',withAge('Zastávka není aktuálně potvrzena'),'statusAmber',!dateVerified||confidence==='unknown');
 if(quality==='last-known')return result('last-known','Poslední známé',withAge(confidence==='predicted'?'Poslední odhad zastávky; odpočet podle JŘ':'Poslední známá zastávka; odpočet podle JŘ'),'statusAmber',!dateVerified||confidence==='unknown');
 return result('schedule','JŘ',withAge('Poslední zobrazená zastávka není aktuální polohou; odpočet podle JŘ'),'statusGray',!dateVerified||confidence==='unknown'||!hasVehicle);
}
