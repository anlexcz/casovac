/** Logical live-data scheduler. Transport rate limits remain in golemioClient.
 * A scope owns one scheduler; dispose it on token/session change.
 * No catch-up bursts, overlapping batches or implicit HTTP fan-out.
 */
export const LIVE_TICK_MS=8000;
export type LivePeriod=8|16|32|64;
export type LiveDemand={key:string;period:LivePeriod;priority:number};
export type LiveBatch={tick:number;keys:string[]};
export type LiveRunner=(batch:LiveBatch,signal:AbortSignal)=>Promise<void>;
export class LiveScheduler{
 private demands=new Map<string,LiveDemand[]>();
 private served=new Map<string,number>();
 private active:AbortController|null=null;
 private lastTick=-1;
 private timer:ReturnType<typeof setInterval>|null=null;
 private disposed=false;
 private resumePending=false;
 private visible=()=>typeof document==='undefined'||!document.hidden;
 private onVisibility=()=>{if(this.visible()){this.resumePending=true;void this.tick().catch(()=>{});}};
 private readonly run:LiveRunner;
 private readonly maxKeys:number;
 private readonly clock:()=>number;
 constructor(run:LiveRunner,maxKeys=8,clock=()=>performance.now()){
  this.run=run;this.maxKeys=maxKeys;this.clock=clock;
  if(!Number.isInteger(maxKeys)||maxKeys<1)throw Error('Invalid batch limit');
 }
 setDemand(owner:string,items:readonly LiveDemand[]){
  if(this.disposed)return;
  this.demands.set(owner,items.map(x=>({...x})));
 }
 removeDemand(owner:string){this.demands.delete(owner);}
 async tick(now=this.clock()):Promise<boolean>{
  if(this.disposed||this.active||!this.visible()||!Number.isFinite(now)||now<0)return false;
  const tick=Math.floor(now/LIVE_TICK_MS);
  if(!this.resumePending&&tick<=this.lastTick)return false;
  if(this.resumePending){this.resumePending=false;this.served.clear();}
  this.lastTick=tick;
  const merged=new Map<string,LiveDemand>();
  for(const items of this.demands.values())for(const item of items){
   const old=merged.get(item.key);
   merged.set(item.key,old?{key:item.key,period:Math.min(old.period,item.period) as LivePeriod,
    priority:Math.min(old.priority,item.priority)}:item);
  }
  for(const key of this.served.keys())if(!merged.has(key))this.served.delete(key);
  const due=[...merged.values()].filter(x=>tick-(this.served.get(x.key)??-Infinity)>=x.period/8)
   .sort((a,b)=>a.priority-b.priority||(this.served.get(a.key)??-1)-(this.served.get(b.key)??-1)||a.key.localeCompare(b.key))
   .slice(0,this.maxKeys);
  if(!due.length)return false;
  const controller=new AbortController();this.active=controller;
  // Record attempts, not successful observations; failures retry on next due cycle.
  for(const item of due)this.served.set(item.key,tick);
  try{await this.run({tick,keys:due.map(x=>x.key)},controller.signal);return !controller.signal.aborted;}
  finally{if(this.active===controller)this.active=null;if(this.resumePending&&this.visible()&&!this.disposed)queueMicrotask(()=>void this.tick().catch(()=>{}));}
 }
 start(){
  if(this.disposed||this.timer!==null)return;
  const pulse=()=>{void this.tick().catch(()=>{/* runner owns error diagnostics */});};
  if(typeof document!=='undefined')document.addEventListener('visibilitychange',this.onVisibility);
  pulse();this.timer=setInterval(pulse,LIVE_TICK_MS);
 }
 dispose(){
  if(typeof document!=='undefined')document.removeEventListener('visibilitychange',this.onVisibility);
  this.disposed=true;if(this.timer!==null)clearInterval(this.timer);
  this.timer=null;this.active?.abort();this.demands.clear();this.served.clear();
 }
}
