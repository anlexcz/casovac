import {observationQuality} from './telemetry.ts';
import type {DutyPhase} from './trackedDuty.ts';
export function headwayIndicator(observedAt:number|null,now:number,phase:DutyPhase){
 const quality=observationQuality(observedAt,now);
 const terminal=phase==='terminal-wait'||phase==='before-service';
 const state=phase==='terminal-wait'?'Pobyt na konečné':phase==='before-service'?'Čekání na odjezd':'';
 const data=quality==='fresh'?'Aktuální měření':quality==='last-known'?'Starší měření':quality==='expired'?'Poslední známé měření':'Bez ověřeného měření';
 return {quality,terminal,label:state?state+' · '+data:data};
}
