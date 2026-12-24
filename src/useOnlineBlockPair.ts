import {useEffect,useState} from 'react';
import {golemioJson} from './golemioClient';
import {inspectStaticBlockLinks,resolveStaticFirstBlockLinks} from './staticBlockPair.ts';
import type {StaticBlockInspection} from './staticBlockPair.ts';
import {validServiceDate} from './serviceClock.ts';
import {findVerifiedOnlineBlockLinks} from './blockPair';
import type {BlockPair,OnlineTripDetail} from './blockPair';
import {parseStops} from './tripData';
import {pidStatic} from './pidStatic.ts';

type Input={tripId:string;line:string;token:string;date:string;enabled:boolean};
type State={key:string;pair:BlockPair|null;previousPair:BlockPair|null;loading:boolean;reason:string};
const detailUrl=(id:string,date:string)=>{
 const url=new URL('https://api.golemio.cz/v2/gtfs/trips/'+encodeURIComponent(id));
 url.searchParams.set('date',date);
 url.searchParams.set('includeStopTimes','true');
 url.searchParams.set('includeStops','true');
 url.searchParams.set('includeRoute','true');
 return url.toString();
};
const unavailable=(reason:string):StaticBlockInspection=>({previous:null,next:null,status:'unavailable',reason});

/** Narrow online fallback when the local daily block is genuinely missing.
 * Both terminals are queried for this exact date; include same-line trips
 * (they prevent skipping a run). A truncated/partial result cannot prove a
 * link. The limited set is not described as an exhaustive block index.
 */
async function onlineLinks(tripId:string,line:string,date:string,token:string,signal:AbortSignal):
 Promise<StaticBlockInspection>{
 const options={signal,source:'onlineBlockPair'};
 const get=(id:string)=>golemioJson<OnlineTripDetail>(detailUrl(id,date),token,10*60000,'low',options);
 const current=await get(tripId);
 if(current?.trip_id!==tripId||current.route?.route_short_name!==line)
  return unavailable('Online detail neodpovídá aktuálnímu tripu a lince.');
 if(!current.block_id)return {previous:null,next:null,status:'resolved',reason:'Online GTFS trip nemá block_id.'};
 const stops=parseStops(current);
 const first=stops[0]?.id,last=stops.at(-1)?.id;
 if(stops.length<2||!first||!last)return unavailable('Online detail nemá obě ověřené koncové zastávky.');
 const limit=2000;
 const lists=await Promise.all([...new Set([first,last])].map(stopId=>{
  const url=new URL('https://api.golemio.cz/v2/gtfs/trips');
  url.searchParams.set('date',date);
  url.searchParams.set('stopId',stopId);
  url.searchParams.set('limit',String(limit));
  return golemioJson<unknown>(url.toString(),token,15*60000,'low',options);
 }));
 if(lists.some(list=>!Array.isArray(list)||list.length>=limit||
  !list.some(t=>t?.trip_id===tripId&&t?.block_id===current.block_id)))
  return unavailable('Online seznamy tripů jsou neúplné nebo oříznuté.');
 const all=lists.flat() as OnlineTripDetail[];
 const matches=all.filter(t=>t?.block_id===current.block_id&&t.trip_id!==tripId);
 if(matches.some(t=>!t.trip_id))return unavailable('Online blok obsahuje neidentifikovaný trip.');
 const ids=[...new Set(matches.map(t=>t.trip_id!))];
 // Do not silently truncate the block candidates to get a false adjacency.
 if(ids.length>16)return unavailable('Příliš mnoho kandidátů online bloku; čekám na denní PID index.');
 const details:OnlineTripDetail[]=[];
 for(let i=0;i<ids.length;i+=4){
  if(signal.aborted)return unavailable('Výběr tripu se změnil.');
  const batch=ids.slice(i,i+4);
  const loaded=await Promise.all(batch.map(get));
  if(loaded.some((d,j)=>d?.trip_id!==batch[j]||d.block_id!==current.block_id))
   return unavailable('Online detail sousedního tripu nesouhlasí s blokem.');
  details.push(...loaded);
 }
 const links=findVerifiedOnlineBlockLinks({tripId,line,detail:current},details);
 return {...links,status:'resolved',reason:links.next?.reason??links.previous?.reason??
  'Online GTFS nepotvrdil žádnou sousední změnu linky.'};
}

export function useOnlineBlockPair({tripId,line,token,date,enabled}:Input){
 // A new daily release or selected trip must never display a previously
 // cached route pair while a new index is being verified.
 const version=pidStatic.getDataStatus().version;
 const identity=enabled&&tripId&&line&&validServiceDate(date)?
  JSON.stringify([tripId,line,date,version]):'';
 const [state,setState]=useState<State>({key:'',pair:null,previousPair:null,loading:false,reason:''});
 useEffect(()=>{
  if(!identity){setState({key:'',pair:null,previousPair:null,loading:false,reason:''});return;}
  let live=true;const controller=new AbortController();
  setState({key:identity,pair:null,previousPair:null,loading:true,reason:'Ověřuji denní block_id navazujících tripů.'});
  void resolveStaticFirstBlockLinks(
   ()=>inspectStaticBlockLinks(tripId,line,date),
   ()=>live&&token.trim()?onlineLinks(tripId,line,date,token,controller.signal):
    Promise.resolve(unavailable('Statický index není dostupný; online ověření nelze provést.'))
  ).then(result=>{
   if(live)setState({key:identity,pair:result.next??result.previous,previousPair:result.previous,
    loading:false,reason:result.reason});
  }).catch(e=>{
   if(live)setState({key:identity,pair:null,previousPair:null,loading:false,reason:e instanceof Error?e.message:String(e)});
  });
  return()=>{live=false;controller.abort();};
 },[identity,tripId,line,token,date]);
 return state.key===identity?state:{key:identity,pair:null,previousPair:null,
  loading:!!identity,reason:'Čekám na ověření denního GTFS.'};
}
