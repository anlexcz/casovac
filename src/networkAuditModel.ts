import {pragueDate,shiftServiceDate} from './serviceClock.ts';
export type NetworkEventKind='http'|'cache'|'coalesced'|'rejected';
export type HttpOutcome='success'|'error'|'aborted';
export type PageContext={visibility:string;online:boolean|null;revision:number;sinceChangeMs:number;hiddenMs:number|null;lastEvent:string};
export type NetworkEvent={context?:PageContext;startContext?:PageContext;reason?:string;queueMs?:number;retry?:number;at:string;atMs:number;scenario:string;source:string;endpoint:string;kind:NetworkEventKind;
 status:number|null;outcome:HttpOutcome|null;durationMs:number|null;ttlMs:number|null};
export type Metrics={http:number;cache:number;coalesced:number;rejected:number;successes:number;errors:number;
 aborted:number;rateLimited:number;timed:number;totalMs:number;minDurationMs:number|null;maxDurationMs:number|null};
export type DayMetrics=Metrics&{day:string};
export type DetailedMetrics=Metrics&{meanDurationMs:number|null;p50:number|null;p95:number|null;p99:number|null};
export const DETAIL_MS=24*3600000;
export const dailyCutoff=(now:number)=>shiftServiceDate(pragueDate(now),-89);
export const emptyMetrics=():Metrics=>({http:0,cache:0,coalesced:0,rejected:0,successes:0,errors:0,aborted:0,rateLimited:0,timed:0,totalMs:0,minDurationMs:null,maxDurationMs:null});
export function addMetric(m:Metrics,e:NetworkEvent):void{
 m[e.kind]++;
 if(e.kind!=='http')return;
 if(e.outcome==='success')m.successes++;
 else if(e.outcome==='aborted')m.aborted++;
 else m.errors++;
 if(e.status===429)m.rateLimited++;
 if(e.durationMs!==null){
  m.timed++;m.totalMs+=e.durationMs;
  m.minDurationMs=m.minDurationMs===null?e.durationMs:Math.min(m.minDurationMs,e.durationMs);
  m.maxDurationMs=m.maxDurationMs===null?e.durationMs:Math.max(m.maxDurationMs,e.durationMs);
 }
}
export function mergeMetrics(a:Metrics,b:Metrics):Metrics{
 return {http:a.http+b.http,cache:a.cache+b.cache,coalesced:a.coalesced+b.coalesced,rejected:a.rejected+b.rejected,
  successes:a.successes+b.successes,errors:a.errors+b.errors,aborted:a.aborted+b.aborted,rateLimited:a.rateLimited+b.rateLimited,
  timed:a.timed+b.timed,totalMs:a.totalMs+b.totalMs,
  minDurationMs:a.minDurationMs===null?b.minDurationMs:b.minDurationMs===null?a.minDurationMs:Math.min(a.minDurationMs,b.minDurationMs),
  maxDurationMs:a.maxDurationMs===null?b.maxDurationMs:b.maxDurationMs===null?a.maxDurationMs:Math.max(a.maxDurationMs,b.maxDurationMs)};
}
export function summarize(events:NetworkEvent[]):DetailedMetrics{
 const m=emptyMetrics(),times:number[]=[];
 for(const e of events){addMetric(m,e);if(e.kind==='http'&&e.durationMs!==null)times.push(e.durationMs);}
 times.sort((a,b)=>a-b);
 const percentile=(p:number)=>times.length?times[Math.max(0,Math.ceil(times.length*p)-1)]:null;
 return {...m,meanDurationMs:m.timed?Math.round(m.totalMs/m.timed):null,p50:percentile(.5),p95:percentile(.95),p99:percentile(.99)};
}
export function groupMetrics(events:NetworkEvent[]){
 const grouped=new Map<string,NetworkEvent[]>();
 for(const e of events){const key=[e.scenario,e.source,e.endpoint].join('|');const group=grouped.get(key)??[];group.push(e);grouped.set(key,group);}
 return [...grouped.values()].map(rows=>({scenario:rows[0].scenario,source:rows[0].source,endpoint:rows[0].endpoint,...summarize(rows)}))
  .sort((a,b)=>b.http-a.http||a.endpoint.localeCompare(b.endpoint));
}
export function addDay(days:Map<string,DayMetrics>,event:NetworkEvent){
 const day=pragueDate(event.atMs);
 const item=days.get(day)??{day,...emptyMetrics()};addMetric(item,event);days.set(day,item);
}

export function dashboardMetrics(m:Metrics){
 const served=m.http+m.cache+m.coalesced;
 return {successRate:m.http?100*m.successes/m.http:null,
  reuseRate:served?100*(m.cache+m.coalesced)/served:null,
  reused:m.cache+m.coalesced,events:served+m.rejected};
}

// A wall-clock duration beyond this generous threshold is not a reliable
// interactive latency sample. Preserve raw events and all attempt counts.
export const INTERACTIVE_LATENCY_LIMIT_MS=60000;
export function interactiveLatency(events:NetworkEvent[]){
 const samples=events.filter(e=>e.kind==='http'&&e.durationMs!==null);
 const valid=samples.filter(e=>Number.isFinite(e.durationMs)&&e.durationMs!>=0&&e.durationMs!<=INTERACTIVE_LATENCY_LIMIT_MS);
 return {...summarize(valid),excluded:samples.length-valid.length,missing:events.filter(e=>e.kind==='http'&&e.durationMs===null).length};
}
