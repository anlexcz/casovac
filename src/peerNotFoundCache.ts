export const PEER_NOT_FOUND_TTL_MS=60_000;
export class PeerNotFoundCache{
 private entries=new Map<string,number>();
 constructor(private ttl=PEER_NOT_FOUND_TTL_MS,private limit=256){}
 blocked(key:string,now:number):boolean{
  const until=this.entries.get(key);
  if(until===undefined)return false;
  if(now>=until){this.entries.delete(key);return false;}
  return true;
 }
 record(key:string,status:number,now:number){
  if(status!==404)return;
  this.entries.delete(key);this.entries.set(key,now+this.ttl);
  while(this.entries.size>this.limit)this.entries.delete(this.entries.keys().next().value!);
 }
 clear(key?:string){if(key===undefined)this.entries.clear();else this.entries.delete(key);}
}
