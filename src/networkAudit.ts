/** Local Golemio telemetry: no tokens, request values, complete URLs, trip IDs or response bodies.
 * Write path is best-effort, asynchronous and independent of diagnostic visibility. */
import {IndexedNetworkAudit} from './networkAuditStore.ts';
import {addDay,dailyCutoff,DETAIL_MS,groupMetrics,mergeMetrics,summarize} from './networkAuditModel.ts';
import type {DayMetrics,HttpOutcome,NetworkEvent,NetworkEventKind,PageContext} from './networkAuditModel.ts';
export type {NetworkEventKind,NetworkEvent} from './networkAuditModel.ts';
import {httpCadence,exposureStats} from './cas19NetworkStats.ts';
const sessionStarted=Date.now();
let exposureAt=sessionStarted,activeMs=0,backgroundMs=0;
let visible=typeof document!=='undefined'&&!document.hidden;
function advanceExposure(now:number){
 const elapsed=Math.max(0,now-exposureAt);
 if(visible)activeMs+=elapsed;else backgroundMs+=elapsed;
 exposureAt=now;
}
let revision=0,changedAt=Date.now(),hiddenAt:number|null=null,lastEvent='initial';
function lifecycle(event:Event){
 advanceExposure(Date.now());
 visible=event.type==='pagehide'||event.type==='freeze'?false:!document.hidden;
 revision++;changedAt=Date.now();lastEvent=event.type;
 if(event.type==='visibilitychange')hiddenAt=document.hidden?changedAt:null;
}
if(typeof document!=='undefined'){
 hiddenAt=document.hidden?Date.now():null;
 for(const name of ['visibilitychange','freeze','resume'])document.addEventListener(name,lifecycle);
 for(const name of ['pagehide','pageshow','online','offline'])window.addEventListener(name,lifecycle);
}
export function pageContext():PageContext{
 return {visibility:typeof document==='undefined'?'unknown':document.visibilityState,online:typeof navigator==='undefined'?null:navigator.onLine??null,revision,sinceChangeMs:Math.max(0,Date.now()-changedAt),hiddenMs:hiddenAt===null?null:Math.max(0,Date.now()-hiddenAt),lastEvent};
}
const SCENARIO='casovac:network-audit-scenario:v1';
export const auditScenarios=['default','start','tracking-15m','chain','chooser','stop-board','background','api-outage','other-mode'] as const;
const sources=new Set(['golemioClient','ownVehicle','ownVehicle-fallback','orderLookup','coreDuty','plannedPeerPositions',
 'tripData','tripData-fallback','onlineBlockPair','chainDiagnostics','neighbourDetail','neighbourPlatform','neighbourPlatformWarmup',
 'neighbourBoard','neighbourManualBoard','neighbourManualVehicles','neighbourVehicleWarmup','neighbourVehicles','neighbourDiagnostic','rawDebug']);
const db=new IndexedNetworkAudit();
const pending=new Set<Promise<void>>();
const fallbackEvents:NetworkEvent[]=[];
const fallbackDays=new Map<string,DayMetrics>();
let degraded=false;
function storage():Storage|null{try{return typeof window!=='undefined'?window.sessionStorage:null;}catch{return null;}}
export function getNetworkAuditScenario():string{
 try{const value=storage()?.getItem(SCENARIO)??'default';return auditScenarios.some(s=>s===value)?value:'default';}catch{return 'default';}
}
export function setNetworkAuditScenario(value:string):void{
 try{storage()?.setItem(SCENARIO,auditScenarios.some(s=>s===value)?value:'default');}catch{/* optional */}
}
/** Only fixed endpoint families are allowed. Unknown paths/hosts are never retained. */
export function endpointLabel(raw:string):string{
 try{
  const url=new URL(raw);
  if(url.origin!=='https://api.golemio.cz'||url.username||url.password)return 'other-endpoint';
  const base=url.pathname.replace(/\/$/,'');
  const families=['/v2/vehiclepositions','/v2/gtfs/trips','/v2/gtfs/stoptimes','/v2/public/gtfs/trips','/v2/pid/departureboards'];
  const family=families.find(path=>base===path||base.startsWith(path+'/'));
  if(!family)return 'golemio/other-endpoint';
  const path=family+(base===family?'':'/:id');
  const keys=[...new Set(url.searchParams.keys())].filter(k=>/^(routeShortName|includeNotTracking|limit|ids\[\]|names|stopId|date|scopes\[\])$/.test(k)).sort();
  return 'golemio'+path+(keys.length?'?'+keys.join('&'):'');
 }catch{return 'invalid-endpoint';}
}
export function recordNetworkEvent(entry:{
 source:string;url:string;kind:NetworkEventKind;status?:number|null;outcome?:HttpOutcome;atMs?:number;
 durationMs?:number|null;ttlMs?:number|null;scenario?:string;startContext?:PageContext;reason?:string;queueMs?:number;retry?:number;
}):void{
 if(typeof window==='undefined'&&typeof indexedDB==='undefined')return;
 try{
  const atMs=entry.atMs??Date.now(),status=entry.status??null,endpoint=endpointLabel(entry.url);
  if(!endpoint.startsWith('golemio/'))return;
  const event:NetworkEvent={context:pageContext(),startContext:entry.startContext,reason:entry.reason,queueMs:entry.queueMs,retry:entry.retry,at:new Date(atMs).toISOString(),atMs,scenario:entry.scenario&&auditScenarios.some(s=>s===entry.scenario)?entry.scenario:getNetworkAuditScenario(),
   source:sources.has(entry.source)?entry.source:'other',endpoint,kind:entry.kind,status,
   outcome:entry.kind==='http'?(entry.outcome??(status!==null&&status>=200&&status<300?'success':'error')):null,
   durationMs:typeof entry.durationMs==='number'&&Number.isFinite(entry.durationMs)?Math.max(0,Math.round(entry.durationMs)):null,
   ttlMs:typeof entry.ttlMs==='number'&&Number.isFinite(entry.ttlMs)?Math.max(0,Math.round(entry.ttlMs)):null};
  const write=db.append(event).then(ok=>{
   if(ok)return;
   degraded=true;fallbackEvents.push(event);addDay(fallbackDays,event);
   const now=Date.now();while(fallbackEvents.length&&(fallbackEvents[0].atMs<now-DETAIL_MS||fallbackEvents.length>5000))fallbackEvents.shift();
   for(const day of fallbackDays.keys())if(day<dailyCutoff(now))fallbackDays.delete(day);
  });
  pending.add(write);void write.finally(()=>pending.delete(write));
 }catch{/* Diagnostics must never break tracking. */}
}
export async function networkAuditReport(now=Date.now()){
 await Promise.all([...pending]);
 const snapshot=await db.read(now);
 void db.prune(now);
 const events=[...(snapshot?.events??[]),...fallbackEvents.filter(e=>e.atMs>=now-DETAIL_MS&&e.atMs<=now+10000)]
  .sort((a,b)=>a.atMs-b.atMs);
 const days=new Map((snapshot?.days??[]).map(d=>[d.day,d]));
 for(const [day,row] of fallbackDays){if(day<dailyCutoff(now))continue;const prior=days.get(day);days.set(day,prior?{day,...mergeMetrics(prior,row)}:row);}
 advanceExposure(now);
 const sessionEvents=events.filter(e=>e.atMs>=sessionStarted);
 return {version:4,build:import.meta.env?.VITE_BUILD_ID??'development',appVersion:import.meta.env?.VITE_APP_VERSION??'unknown',cadence:httpCadence(sessionEvents),exposure:exposureStats(activeMs,backgroundMs,sessionEvents),sessionStartedAt:new Date(sessionStarted).toISOString(),scope:'local-browser' as const,storage:snapshot?(degraded?'partial':'persistent'):'memory-only',
  exportedAt:new Date(now).toISOString(),scenario:getNetworkAuditScenario(),events,
  days:[...days.values()].sort((a,b)=>b.day.localeCompare(a.day)),
  total:summarize(events),summary:groupMetrics(events)};
}
export type NetworkAuditReport=Awaited<ReturnType<typeof networkAuditReport>>;
export async function clearNetworkAudit():Promise<boolean>{
 await Promise.all([...pending]);
 const ok=await db.clear();
 fallbackEvents.length=0;fallbackDays.clear();degraded=false;
 try{storage()?.removeItem('casovac:network-audit-events:v1');}catch{/* optional */}
 return ok;
}
export async function auditedFetch(input:string|URL,init:RequestInit|undefined,source:string):Promise<Response>{
 const target=String(input),started=Date.now(),startContext=pageContext();
 try{
  const response=await fetch(input,init);
  recordNetworkEvent({source,url:target,kind:'http',status:response.status,atMs:started,startContext,durationMs:Date.now()-started});return response;
 }catch(error){recordNetworkEvent({source,url:target,kind:'http',atMs:started,startContext,durationMs:Date.now()-started,
  reason:init?.signal?.aborted?'caller-abort':'transport-unknown',outcome:init?.signal?.aborted?'aborted':'error'});throw error;}
}
export async function downloadNetworkAudit():Promise<void>{
 if(typeof document==='undefined')return;
 const report=await networkAuditReport();
 const blob=new Blob([JSON.stringify(report,null,2)],{type:'application/json'});
 const url=URL.createObjectURL(blob),a=document.createElement('a');
 a.href=url;a.download='casovac-api-audit-'+new Date().toISOString().slice(0,10)+'.json';
 a.click();window.setTimeout(()=>URL.revokeObjectURL(url),2000);
}
