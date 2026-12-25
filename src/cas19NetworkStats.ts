import type {NetworkEvent} from './networkAuditModel.ts';
export function httpCadence(events:NetworkEvent[]){
 const groups=new Map<string,number[]>();
 for(const e of events)if(e.kind==='http'){
  const key=e.source;const list=groups.get(key)??[];list.push(e.atMs);groups.set(key,list);
 }
 return [...groups].map(([source,times])=>{
  times.sort((a,b)=>a-b);const gaps=times.slice(1).map((t,i)=>t-times[i]);
  return {source,http:times.length,intervalCount:gaps.length,meanIntervalMs:gaps.length?(times.at(-1)!-times[0])/gaps.length:null,minIntervalMs:gaps.length?gaps.reduce((a,b)=>Math.min(a,b)):null,maxIntervalMs:gaps.length?gaps.reduce((a,b)=>Math.max(a,b)):null};
 }).sort((a,b)=>b.http-a.http);
}
export function exposureStats(activeMs:number,backgroundMs:number,events:NetworkEvent[]){
 const foregroundHttp=events.filter(e=>e.kind==='http'&&e.startContext?.visibility==='visible').length;
 const backgroundHttp=events.filter(e=>e.kind==='http'&&e.startContext?.visibility==='hidden').length;
 return {activeMs,backgroundMs,foregroundHttp,backgroundHttp,httpPerActiveHour:activeMs>0?foregroundHttp*3600000/activeMs:null};
}
