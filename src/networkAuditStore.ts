import {addMetric,emptyMetrics,DETAIL_MS,dailyCutoff} from './networkAuditModel.ts';
import type {NetworkEvent,DayMetrics} from './networkAuditModel.ts';
import {pragueDate} from './serviceClock.ts';

const dbName='casovac-network-audit-v2',DETAIL='events',DAILY='days';
export type AuditSnapshot={events:NetworkEvent[];days:DayMetrics[]};
function request<T>(req:IDBRequest<T>):Promise<T>{
 return new Promise((resolve,reject)=>{req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});
}
function completion(tx:IDBTransaction):Promise<void>{
 const done=new Promise<void>((resolve,reject)=>{tx.oncomplete=()=>resolve();tx.onabort=()=>reject(tx.error??Error('IndexedDB transaction aborted'));tx.onerror=()=>reject(tx.error??Error('IndexedDB transaction failed'));});
 // A failed request may reject before its transaction settles.
 void done.catch(()=>{});return done;
}
export class IndexedNetworkAudit{
 private connection:Promise<IDBDatabase|null>|null=null;
 private lastPrune=0;
 private retryAt=0;
 private readonly name:string;
 constructor(name=dbName){this.name=name;}
 private open():Promise<IDBDatabase|null>{
  if(this.connection)return this.connection;
  if(Date.now()<this.retryAt)return Promise.resolve(null);
  this.connection=new Promise(resolve=>{
   if(typeof indexedDB==='undefined'){resolve(null);return;}
   let settled=false;
   const finish=(db:IDBDatabase|null)=>{if(settled){db?.close();return;}settled=true;clearTimeout(timer);resolve(db);};
   const timer=setTimeout(()=>finish(null),3000);
   try{
    const req=indexedDB.open(this.name,1);
    req.onupgradeneeded=()=>{
     const db=req.result;
     db.createObjectStore(DETAIL,{autoIncrement:true}).createIndex('atMs','atMs');
     db.createObjectStore(DAILY,{keyPath:'day'});
    };
    req.onsuccess=()=>{const db=req.result;db.onversionchange=()=>{db.close();this.connection=null;};db.onclose=()=>{this.connection=null;};finish(db);};
    req.onerror=()=>finish(null);req.onblocked=()=>finish(null);
   }catch{finish(null);}
  });
  const opening=this.connection;
  void opening.then(db=>{if(!db&&this.connection===opening){this.connection=null;this.retryAt=Date.now()+5000;}});
  return opening;
 }
 async append(event:NetworkEvent):Promise<boolean>{
  const db=await this.open();if(!db)return false;
  try{
   // Detail and increment commit atomically; IDB serializes writers from different tabs.
   const tx=db.transaction([DETAIL,DAILY],'readwrite'),done=completion(tx);
   const daily=tx.objectStore(DAILY),day=pragueDate(event.atMs);
   const prior=await request(daily.get(day)) as DayMetrics|undefined;
   const metrics=prior??{day,...emptyMetrics()};addMetric(metrics,event);
   daily.put(metrics);tx.objectStore(DETAIL).add(event);
   await done;
   if(Date.now()-this.lastPrune>300000){this.lastPrune=Date.now();void this.prune(Date.now());}
   return true;
  }catch{db.close();this.connection=null;this.retryAt=Date.now()+5000;return false;}
 }
 async prune(now:number):Promise<boolean>{
  const db=await this.open();if(!db)return false;
  try{
   const tx=db.transaction([DETAIL,DAILY],'readwrite'),done=completion(tx);
   // Delete by indexed cursor; never deserialize all expired events.
   const cursor=tx.objectStore(DETAIL).index('atMs').openKeyCursor(IDBKeyRange.upperBound(now-DETAIL_MS,true));
   cursor.onsuccess=()=>{const c=cursor.result;if(c){tx.objectStore(DETAIL).delete(c.primaryKey);c.continue();}};
   tx.objectStore(DAILY).delete(IDBKeyRange.upperBound(dailyCutoff(now),true));
   await done;return true;
  }catch{return false;}
 }
 async read(now=Date.now()):Promise<AuditSnapshot|null>{
  const db=await this.open();if(!db)return null;
  try{
   const tx=db.transaction([DETAIL,DAILY],'readonly'),done=completion(tx);
   const [events,days]=await Promise.all([
    request(tx.objectStore(DETAIL).index('atMs').getAll(IDBKeyRange.bound(now-DETAIL_MS,now+10000))) as Promise<NetworkEvent[]>,
    request(tx.objectStore(DAILY).getAll(IDBKeyRange.bound(dailyCutoff(now),pragueDate(now)))) as Promise<DayMetrics[]>
   ]);
   await done;return {events,days};
  }catch{return null;}
 }
 async clear():Promise<boolean>{
  const db=await this.open();if(!db)return false;
  try{
   const tx=db.transaction([DETAIL,DAILY],'readwrite'),done=completion(tx);
   tx.objectStore(DETAIL).clear();tx.objectStore(DAILY).clear();await done;return true;
  }catch{return false;}
 }
}
