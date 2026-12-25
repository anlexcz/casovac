/** A failed refresh never destroys a previously measured headway.
 * Numerical last-known gaps are display-only; they are no longer LIVE once
 * either vehicle's source observation is >90 seconds old.
 */
export type HeadwaySnapshot={key:string;seconds:number;order:string;observedAt:number;ownObservedAt?:number;peerObservedAt?:number};
export type HeadwayView={seconds:number|null;quality:'live'|'last-known'|'plan';snapshot:HeadwaySnapshot|null};
export function stableHeadway(
 previous:HeadwaySnapshot|null,key:string,
 measured:{seconds:number;order:string;ownObservedAt?:number;peerObservedAt?:number}|null,observedAt:number|null,
 now:number
):HeadwayView{
 let snapshot=previous?.key===key?previous:null;
 const own=measured?.ownObservedAt,peer=measured?.peerObservedAt;
 const paired=own!==undefined&&peer!==undefined;
 const validPair=!paired||(Number.isFinite(own)&&Number.isFinite(peer)&&own<=now+10000&&peer<=now+10000&&observedAt===Math.min(own,peer));
 const newer=!snapshot||(paired?
  own>=(snapshot.ownObservedAt??snapshot.observedAt)&&peer>=(snapshot.peerObservedAt??snapshot.observedAt)&&
  (own>(snapshot.ownObservedAt??snapshot.observedAt)||peer>(snapshot.peerObservedAt??snapshot.observedAt)):
  observedAt!==null&&observedAt>snapshot.observedAt);
 if(measured&&observedAt!==null&&Number.isFinite(observedAt)&&observedAt<=now+10000&&validPair&&newer){
  snapshot={key,seconds:measured.seconds,order:measured.order,observedAt,ownObservedAt:measured.ownObservedAt,peerObservedAt:measured.peerObservedAt};
 }
 if(!snapshot)return {seconds:null,quality:'plan',snapshot:null};
 const age=now-snapshot.observedAt;
 if(age< -10000)return {seconds:null,quality:'plan',snapshot:null};
 return {seconds:snapshot.seconds,quality:age<=90000?'live':'last-known',snapshot};
}
