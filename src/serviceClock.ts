/** GTFS service time is elapsed time from Prague local noon minus 12 hours.
 * Calendar arithmetic uses UTC as a date label, never the device timezone.
 * An unknown service day may be estimated for display, not for GTFS lookup.
 */
const DAY=86400000;
const prague=new Intl.DateTimeFormat('sv-SE',{
 timeZone:'Europe/Prague',year:'numeric',month:'2-digit',day:'2-digit',
 hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'
});
const anchors=new Map<string,number>();
export function validServiceDate(value:unknown):value is string{
 return typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&
  Number.isFinite(Date.parse(value+'T00:00:00Z'))&&
  new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value;
}
export function pragueDate(now:number):string{
 return Number.isFinite(new Date(now).getTime())?prague.format(new Date(now)).slice(0,10):'';
}
export function shiftServiceDate(date:string,days:number):string{
 return validServiceDate(date)&&Number.isSafeInteger(days)?
  new Date(Date.parse(date+'T00:00:00Z')+days*DAY).toISOString().slice(0,10):'';
}
export function gtfsSeconds(value:string):number|null{
 const m=/^(\d{1,3}):(\d{2})(?::(\d{2}))?$/.exec(value);
 if(!m||Number(m[2])>=60||Number(m[3]??0)>=60)return null;
 return Number(m[1])*3600+Number(m[2])*60+Number(m[3]??0);
}
export function serviceAnchor(date:string):number|null{
 if(!validServiceDate(date))return null;
 const cached=anchors.get(date);if(cached!==undefined)return cached;
 const nominal=Date.parse(date+'T12:00:00Z');
 // Noon in Prague is unambiguous even on DST transition dates.
 const parts=prague.formatToParts(new Date(nominal));
 const get=(name:string)=>Number(parts.find(p=>p.type===name)?.value);
 const local=Date.UTC(get('year'),get('month')-1,get('day'),get('hour'),get('minute'),get('second'));
 const anchor=nominal-(local-nominal)-12*3600000;
 if(anchors.size>=32)anchors.delete(anchors.keys().next().value!);
 anchors.set(date,anchor);return anchor;
}
export function serviceInstant(date:string,seconds:number):number|null{
 const anchor=serviceAnchor(date);
 return anchor!==null&&Number.isSafeInteger(seconds)&&seconds>=0?anchor+seconds*1000:null;
}
export function serviceSeconds(date:string,now:number):number|null{
 const anchor=serviceAnchor(date);
 return anchor!==null&&Number.isFinite(now)?Math.floor((now-anchor)/1000):null;
}
export function absoluteTimestamp(value:unknown):number|null{
 // Timezone-less ISO timestamps are not evidence of an absolute instant.
 if(typeof value==='string'&&value.includes('T')&&!validServiceDate(value.slice(0,10)))return null;
 if(typeof value==='string'&&!/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:?\d{2})$/i.test(value)&&
  !/^\d{10}(?:\d{3})?$/.test(value))return null;
 const number=typeof value==='number'||typeof value==='string'&&/^\d{10}(?:\d{3})?$/.test(value)?
  Number(value):typeof value==='string'?Date.parse(value):NaN;
 if(!Number.isFinite(number)||number<=0)return null;
 const timestamp=number<1e11?number*1000:number;
 return Number.isFinite(new Date(timestamp).getTime())?timestamp:null;
}
/** Candidate days are for comparison only, not for asserting a date.
 * Derive them from an absolute scheduled start and GTFS hours when available.
 */
export function datesMatchingStart(start:number,firstTimes:number[]):string[]{
 if(!Number.isFinite(start))return [];
 const matches=new Set<string>();
 for(const seconds of firstTimes){
  if(!Number.isSafeInteger(seconds)||seconds<0)continue;
  const approximate=pragueDate(start-seconds*1000);
  for(const days of [-1,0,1]){
   const date=shiftServiceDate(approximate,days),instant=serviceInstant(date,seconds);
   if(instant!==null&&Math.abs(instant-start)<1000)matches.add(date);
  }
 }
 return [...matches];
}
export function countdownSeconds(value:string,now:number,date='',allowEstimate=true):number|null{
 const seconds=gtfsSeconds(value);
 if(seconds===null||!Number.isFinite(now))return null;
 let instant:number|null=null;
 if(date)instant=serviceInstant(date,seconds);
 else if(allowEstimate){
  // Display fallback only; keep the six-hour bound and require one
  // candidate. Never persist an estimated service day.
  const day=pragueDate(now-seconds*1000);
  const candidates=[-1,0,1].map(offset=>serviceInstant(shiftServiceDate(day,offset),seconds))
   .filter((x):x is number=>x!==null&&Math.abs(x-now)<=21600000);
  if(candidates.length===1)instant=candidates[0];
 }
 if(instant===null||Math.abs(instant-now)>21600000)return null;
 return Math.round((instant-now)/1000);
}
