import {recordNetworkEvent,getNetworkAuditScenario,pageContext} from './networkAudit.ts';

/** One browser-tab coordinator for all Golemio JSON GETs. Cache freshness,
 * subscriber deadline and HTTP attempt timeout are three different clocks.
 * No HTTP error or canceled response may populate the successful cache.
 */
export type GolemioPriority='high'|'medium'|'low';
export type GolemioRequestOptions={signal?:AbortSignal;source?:string;maxWaitMs?:number};
const rank:Record<GolemioPriority,number>={high:0,medium:1,low:2};
const DEADLINES:Record<GolemioPriority,number>={high:24000,medium:35000,low:45000};
const SPACING_MS=500; // <=16 starts per 8s, including retries/preemptions.
const ATTEMPT_TIMEOUT_MS=8000;
const MAX_PENDING=128;
const MAX_CACHE=160;
type Entry={value:unknown;at:number};
type Timer=ReturnType<typeof setTimeout>;
type Subscriber={priority:number;deadline:number;source:string;ttlMs:number;
 resolve:(value:unknown)=>void;reject:(reason:unknown)=>void;cleanup:()=>void};
type Job={key:string;url:string;token:string;sequence:number;notBefore:number;queuedAt:number;
 subscribers:Set<Subscriber>;retries:number;preemptions:number};
type Attempt={job:Job;controller:AbortController;interruption:'preempt'|'orphan'|'page-hidden'|null};
type CoordinatorOptions={fetcher?:typeof fetch;spacingMs?:number;attemptTimeoutMs?:number;
 retryBaseMs?:number;random?:()=>number;maxPending?:number};

export class GolemioLimitError extends Error{
 readonly waitSeconds:number;
 constructor(waitSeconds:number){
  super('Golemio dočasně omezilo požadavky. Další pokus přibližně za '+waitSeconds+' s.');
  this.name='GolemioLimitError';this.waitSeconds=waitSeconds;
 }
}
export class GolemioHttpError extends Error{
 readonly status:number;readonly retryDelayMs:number|null;
 constructor(status:number,retryDelayMs:number|null=null){
  super('Golemio HTTP '+status);this.name='GolemioHttpError';this.status=status;this.retryDelayMs=retryDelayMs;
 }
}
export class GolemioTimeoutError extends Error{
 constructor(){super('Golemio neodpovědělo v časovém limitu.');this.name='GolemioTimeoutError';}
}
export class GolemioQueueError extends Error{
 constructor(message='Požadavek na Golemio vypršel ve frontě.'){super(message);this.name='GolemioQueueError';}
}
class GolemioTransportError extends Error{
 constructor(){super('Golemio je dočasně nedostupné (síťová chyba).');this.name='GolemioTransportError';}
}
const abortError=()=>new DOMException('Požadavek už není aktuální.','AbortError');
const retryAfter=(response:Response):number|null=>{
 const after=response.headers.get('Retry-After')?.trim()??'';
 if(/^\d+$/.test(after)){
  const ms=Number(after)*1000;
  return Number.isFinite(ms)?ms:null;
 }
 if(!after)return null;
 const date=Date.parse(after);
 return Number.isFinite(date)?Math.max(0,date-Date.now()):null;
};
// Preserve the relative order of repeated keys (e.g. scopes[]/ids[]).
// Requests with the same parameters in a different order share one job.
function canonicalUrl(raw:string):string{
 const url=new URL(raw);
 if(url.origin!=='https://api.golemio.cz'||url.username||url.password)
  throw Error('Neplatný endpoint Golemio.');
 url.hash='';url.searchParams.sort();return url.toString();
}
const transient=(error:unknown)=>error instanceof GolemioTimeoutError||
 error instanceof GolemioTransportError||error instanceof GolemioHttpError&&[500,502,503,504].includes(error.status);
const priority=(job:Job)=>Math.min(...[...job.subscribers].map(s=>s.priority));

export class GolemioCoordinator{
 private paused=false;
 setPaused(paused:boolean){
  this.paused=paused;
  if(paused){
   if(this.wake!==undefined){clearTimeout(this.wake);this.wake=undefined;}
   if(this.active){this.active.interruption='page-hidden';this.active.controller.abort();}
   for(const job of [...this.jobs.values()]){this.log(job,'rejected',{reason:'page-hidden'});this.finish(job,undefined,abortError());}
  }else this.kick();
 }
 private cache=new Map<string,Entry>();
 private jobs=new Map<string,Job>();
 private active:Attempt|null=null;
 private nextRequestAt=0;
 private cooldownUntil=0;
 private sequence=0;
 private wake:Timer|undefined;
 private scheduled=false;
 private readonly fetcher:typeof fetch;
 private readonly spacingMs:number;
 private readonly attemptTimeoutMs:number;
 private readonly retryBaseMs:number;
 private readonly random:()=>number;
 private readonly maxPending:number;
 constructor(options:CoordinatorOptions={}){
  this.fetcher=options.fetcher??((input,init)=>globalThis.fetch(input,init));
  this.spacingMs=options.spacingMs??SPACING_MS;
  this.attemptTimeoutMs=options.attemptTimeoutMs??ATTEMPT_TIMEOUT_MS;
  this.retryBaseMs=options.retryBaseMs??500;
  this.random=options.random??Math.random;
  this.maxPending=options.maxPending??MAX_PENDING;
 }
 // Monotonic time is independent of changes to the device's calendar clock.
 private now(){return performance.now();}
 cooldownSeconds(){return Math.max(0,Math.ceil((this.cooldownUntil-this.now())/1000));}
 private log(job:Job,kind:'http'|'cache'|'coalesced'|'rejected',
  extra:{status?:number|null;durationMs?:number;reason?:string}={}){
  const first=[...job.subscribers].sort((a,b)=>a.priority-b.priority)[0];
  recordNetworkEvent({source:first?.source??'golemioClient',url:job.url,kind,ttlMs:first?.ttlMs,...extra});
 }
 private kick(){
  if(this.scheduled)return;
  this.scheduled=true;
  queueMicrotask(()=>{this.scheduled=false;this.pump();});
 }
 private scheduleAt(at:number){
  if(this.wake!==undefined)clearTimeout(this.wake);
  this.wake=setTimeout(()=>{this.wake=undefined;this.kick();},Math.max(0,Math.ceil(at-this.now())));
 }
 private dropIfEmpty(job:Job){
  if(job.subscribers.size)return;
  if(this.jobs.get(job.key)===job)this.jobs.delete(job.key);
  if(this.active?.job===job&&!this.active.interruption){
   this.active.interruption='orphan';this.active.controller.abort();
  }
  this.kick();
 }
 private remove(job:Job,subscriber:Subscriber,error:unknown){
  if(!job.subscribers.delete(subscriber))return;
  recordNetworkEvent({source:subscriber.source,url:job.url,kind:'rejected',reason:error instanceof GolemioQueueError?'deadline':'caller-abort',ttlMs:subscriber.ttlMs});
  subscriber.cleanup();subscriber.reject(error);this.dropIfEmpty(job);
  // A canceled high-priority subscriber must not leave a promoted low job.
  this.kick();
 }
 private finish(job:Job,value:unknown,error?:unknown){
  if(this.jobs.get(job.key)===job)this.jobs.delete(job.key);
  const subscribers=[...job.subscribers];job.subscribers.clear();
  for(const s of subscribers){
   s.cleanup();
   if(s.deadline<=this.now()){recordNetworkEvent({source:s.source,url:job.url,kind:'rejected',reason:'deadline',ttlMs:s.ttlMs});s.reject(new GolemioQueueError());}
   else if(error!==undefined)s.reject(error);
   else s.resolve(value);
  }
  this.kick();
 }
 private expire(){
  const now=this.now();
  for(const job of this.jobs.values())for(const subscriber of job.subscribers)
   if(subscriber.deadline<=now)this.remove(job,subscriber,new GolemioQueueError());
 }
 request<T>(rawUrl:string,token:string,ttlMs:number,level:GolemioPriority='high',
  options:GolemioRequestOptions={}):Promise<T>{
  if(this.paused)return Promise.reject(abortError());
  if(options.signal?.aborted){recordNetworkEvent({source:options.source??'golemioClient',url:rawUrl,kind:'rejected',reason:'already-aborted',ttlMs});return Promise.reject(abortError());}
  let url:string;
  try{url=canonicalUrl(rawUrl);}catch(error){return Promise.reject(error);}
  const key=JSON.stringify([token,url]),now=this.now(),source=options.source??'golemioClient';
  this.expire();
  const old=this.cache.get(key);
  // A fresh cache hit must not bypass an already running forced refresh.
  if(old&&ttlMs>0&&now-old.at<ttlMs&&!this.jobs.has(key)){
   recordNetworkEvent({source,url,kind:'cache',ttlMs});return Promise.resolve(old.value as T);
  }
  if(now<this.cooldownUntil){
   recordNetworkEvent({source,url,kind:'rejected',reason:'cooldown',status:429,ttlMs});
   return Promise.reject(new GolemioLimitError(this.cooldownSeconds()));
  }
  let job=this.jobs.get(key);
  if(job)recordNetworkEvent({source,url,kind:'coalesced',ttlMs});
  else{
   if(this.jobs.size>=this.maxPending){
    // Leave room for an urgent request even during a flood of background jobs.
    const victim=[...this.jobs.values()].filter(j=>j!==this.active?.job&&priority(j)>rank[level])
     .sort((a,b)=>priority(b)-priority(a)||a.sequence-b.sequence)[0];
    if(!victim){
     recordNetworkEvent({source,url,kind:'rejected',reason:'queue-full',ttlMs});
     return Promise.reject(new GolemioQueueError('Fronta požadavků na Golemio je plná.'));
    }
    this.log(victim,'rejected',{reason:'queue-evicted'});this.finish(victim,undefined,new GolemioQueueError('Požadavek uvolnil místo důležitějšímu dotazu.'));
   }
   job={key,url,token,sequence:this.sequence++,queuedAt:now,notBefore:now,subscribers:new Set(),retries:0,preemptions:0};
   this.jobs.set(key,job);
  }
  const target=job;
  const maxWait=options.maxWaitMs!==undefined&&Number.isFinite(options.maxWaitMs)?
   Math.max(1,Math.min(options.maxWaitMs,DEADLINES[level])):DEADLINES[level];
  const promise=new Promise<T>((resolve,reject)=>{
   let timer:Timer;
   const onAbort=()=>this.remove(target,sub,abortError());
   const sub:Subscriber={priority:rank[level],deadline:now+maxWait,source,ttlMs,
    resolve:value=>resolve(value as T),reject,
    cleanup:()=>{clearTimeout(timer);options.signal?.removeEventListener('abort',onAbort);}};
   target.subscribers.add(sub);
   timer=setTimeout(()=>this.remove(target,sub,new GolemioQueueError()),maxWait);
   options.signal?.addEventListener('abort',onAbort,{once:true});
   if(options.signal?.aborted)onAbort();
  });
  this.kick();return promise;
 }
 private pump(){
  if(this.paused)return;
  if(this.wake!==undefined){clearTimeout(this.wake);this.wake=undefined;}
  this.expire();
  const now=this.now();
  if(now<this.cooldownUntil){
   for(const job of this.jobs.values()){
    this.log(job,'rejected',{status:429,reason:'cooldown'});
    this.finish(job,undefined,new GolemioLimitError(this.cooldownSeconds()));
   }
   return;
  }
  const queued=[...this.jobs.values()].filter(j=>j!==this.active?.job&&j.subscribers.size);
  const due=queued.filter(j=>j.notBefore<=now).sort((a,b)=>priority(a)-priority(b)||a.sequence-b.sequence);
  if(this.active){
   const current=this.active;
   if(due.length&&priority(due[0])<priority(current.job)&&!current.interruption){
    // Interrupt optional work, not the higher-priority live position.
    // Retry once after urgent work; no endless cancel/requeue loop.
    current.interruption='preempt';current.controller.abort();
   }else if(!current.interruption){
    const future=queued.filter(j=>priority(j)<priority(current.job)&&j.notBefore>now);
    if(future.length)this.scheduleAt(Math.min(...future.map(j=>j.notBefore)));
   }
   return;
  }
  if(!queued.length)return;
  if(!due.length||now<this.nextRequestAt){
   this.scheduleAt(Math.max(this.nextRequestAt,Math.min(...queued.map(j=>j.notBefore))));return;
  }
  const job=due[0],attempt={job,controller:new AbortController(),interruption:null} as Attempt;
  this.active=attempt;this.nextRequestAt=now+this.spacingMs;
  void this.run(attempt);
 }
 private async run(attempt:Attempt){
  const {job,controller}=attempt,scenario=getNetworkAuditScenario(),signal=controller.signal;
  const initiator=[...job.subscribers].sort((a,b)=>a.priority-b.priority)[0];
  let started=0,atMs=0,httpStarted=false,startContext=pageContext(),reason:string|undefined;const retry=job.retries;
  let status:number|null=null,outcome:'success'|'error'|'aborted'='error',timeout=false,timer:Timer|undefined,abortListener:()=>void=()=>{};
  const interrupted=new Promise<never>((_,reject)=>{
   abortListener=()=>reject(timeout?new GolemioTimeoutError():abortError());
   signal.addEventListener('abort',abortListener,{once:true});
  });
  // The timeout covers response headers AND body. Race guarantees a stuck
  // fetch/mock cannot hold the queue even if it neglects AbortSignal.
  const read=async()=>{
   if(signal.aborted||this.paused)throw abortError();
   httpStarted=true;started=this.now();atMs=Date.now();startContext=pageContext();
   timer=setTimeout(()=>{timeout=true;controller.abort();},this.attemptTimeoutMs);
   let response:Response;
   try{response=await this.fetcher(job.url,{headers:{'X-Access-Token':job.token},cache:'no-store',signal,redirect:'error'});}
   catch{if(signal.aborted)throw abortError();throw new GolemioTransportError();}
   if(signal.aborted)throw abortError();
   status=response.status;
   if(status===429){
    // Respect long server cooldowns; never clamp Retry-After downwards.
    this.cooldownUntil=Math.max(this.cooldownUntil,this.now()+Math.max(this.spacingMs,1000,retryAfter(response)??90000));
    if(typeof window!=='undefined')try{window.localStorage.setItem('casovac:golemio:cooldown',String(Date.now()+this.cooldownSeconds()*1000));}catch{/* optional */}
    throw new GolemioLimitError(this.cooldownSeconds());
   }
   if(!response.ok)throw new GolemioHttpError(status,retryAfter(response));
   let value:unknown;
   try{value=await response.json();}
   catch(error){if(signal.aborted)throw abortError();if(error instanceof TypeError)throw new GolemioTransportError();throw error;}
   if(signal.aborted)throw abortError();return value;
  };
  const coordinatedRead=async()=>{
   if(typeof window==='undefined'||!navigator.locks)return read();
   return navigator.locks.request('casovac:golemio:http',{signal},async()=>{
    let next=0,cooldown=0;
    try{next=Number(window.localStorage.getItem('casovac:golemio:next'))||0;cooldown=Number(window.localStorage.getItem('casovac:golemio:cooldown'))||0;}catch{/* optional */}
    if(cooldown>Date.now()){
     this.cooldownUntil=Math.max(this.cooldownUntil,this.now()+cooldown-Date.now());
     this.log(job,'rejected',{status:429,reason:'cooldown'});throw new GolemioLimitError(this.cooldownSeconds());
    }
    const wait=Math.min(this.spacingMs,Math.max(0,next-Date.now()));
    if(wait)await new Promise<void>(resolve=>setTimeout(resolve,wait));
    if(signal.aborted)throw abortError();
    try{window.localStorage.setItem('casovac:golemio:next',String(Date.now()+this.spacingMs));}catch{/* optional */}
    return Promise.race([read(),interrupted]);
   });
  };
  try{
   const value=await Promise.race([coordinatedRead(),interrupted]);
   outcome='success';
   this.expire();
   if(signal.aborted||!job.subscribers.size||this.jobs.get(job.key)!==job)return;
   this.cache.set(job.key,{value,at:this.now()});
   if(this.cache.size>MAX_CACHE){
    const oldest=[...this.cache.entries()].sort((a,b)=>a[1].at-b[1].at).slice(0,40);
    for(const [key] of oldest)this.cache.delete(key);
   }
   this.finish(job,value);
  }catch(error){
   reason=timeout?'timeout':attempt.interruption??(signal.aborted?'abort':error instanceof GolemioTransportError?'transport-unknown':error instanceof GolemioLimitError?'rate-limit':error instanceof GolemioHttpError?'http-status':'response-unknown');
   if(signal.aborted&&!timeout)outcome='aborted';
   if(!job.subscribers.size||this.jobs.get(job.key)!==job)return;
   if(attempt.interruption==='preempt'){
    job.preemptions++;
    if(job.preemptions>1)this.finish(job,undefined,new GolemioQueueError('Požadavek přerušen kvůli důležitějšímu sledování.'));
    else job.notBefore=this.now();
   }else if(transient(error)&&job.retries<1){
    const jitter=this.retryBaseMs*(1+0.5*this.random());
    const wait=Math.max(jitter,error instanceof GolemioHttpError?error.retryDelayMs??0:0);
    const retryAt=this.now()+wait;
    // Do not wait/retry if every subscriber will already have expired.
    if([...job.subscribers].some(s=>s.deadline>retryAt)){
     job.retries++;job.notBefore=retryAt;
    }else this.finish(job,undefined,error);
   }else this.finish(job,undefined,error);
  }finally{
   if(timer!==undefined)clearTimeout(timer);
   signal.removeEventListener('abort',abortListener);
   if(status!==null&&(status<200||status>=300)&&!signal.aborted)controller.abort();
   if(httpStarted)recordNetworkEvent({source:initiator?.source??'golemioClient',url:job.url,kind:'http',status,outcome,atMs,scenario,
    durationMs:this.now()-started,ttlMs:initiator?.ttlMs,startContext,reason,retry,queueMs:Math.max(0,Math.round(started-job.queuedAt))});
   if(this.active===attempt)this.active=null;
   this.kick();
  }
 }
}
const coordinator=new GolemioCoordinator();
if(typeof document!=='undefined'){
 const sync=()=>coordinator.setPaused(document.hidden);
 sync();document.addEventListener('visibilitychange',sync);
 window.addEventListener('pagehide',()=>coordinator.setPaused(true));
 window.addEventListener('pageshow',sync);
}
export function golemioJson<T>(url:string,token:string,ttlMs:number,priority:GolemioPriority='high',
 options:GolemioRequestOptions={}):Promise<T>{
 return coordinator.request<T>(url,token,ttlMs,priority,options);
}
export function golemioCooldownSeconds(){return coordinator.cooldownSeconds();}
