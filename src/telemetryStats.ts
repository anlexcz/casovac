import {observationQuality,FRESH_OBSERVATION_MS,RETAIN_OBSERVATION_MS,FUTURE_TOLERANCE_MS} from './telemetry.ts';
import type {ObservationQuality} from './telemetry.ts';
export type TelemetryStats={unique:number;repeated:number;older:number;missing:number;intervalCount:number;intervalSumMs:number;longestIntervalMs:number;lastMeasurement:number|null;vehicle:string;since:number;at:number;durations:Record<ObservationQuality,number>};
export function emptyTelemetryStats(now:number):TelemetryStats{return {unique:0,repeated:0,older:0,missing:0,intervalCount:0,intervalSumMs:0,longestIntervalMs:0,lastMeasurement:null,vehicle:'',since:now,at:now,durations:{fresh:0,'last-known':0,expired:0,unknown:0}};}
export function advanceTelemetryStats(s:TelemetryStats,now:number):TelemetryStats{
 if(now<=s.at)return s;
 const t=s.lastMeasurement;
 const cuts=[s.at,now,...(t===null?[]:[t-FUTURE_TOLERANCE_MS,t+FRESH_OBSERVATION_MS,t+RETAIN_OBSERVATION_MS].filter(x=>x>s.at&&x<now))].sort((a,b)=>a-b);
 const durations={...s.durations};
 for(let i=1;i<cuts.length;i++)durations[observationQuality(t,(cuts[i]+cuts[i-1])/2)]+=cuts[i]-cuts[i-1];
 return {...s,at:now,durations};
}
export function observeTelemetry(s:TelemetryStats,vehicle:string,timestamp:number|null,now:number):TelemetryStats{
 const n=advanceTelemetryStats(s,now);
 if(!vehicle||timestamp===null||!Number.isFinite(timestamp)||timestamp>now+FUTURE_TOLERANCE_MS)return {...n,missing:n.missing+1};
 const prior=n.vehicle===vehicle?n.lastMeasurement:null;
 if(prior!==null&&timestamp===prior)return {...n,repeated:n.repeated+1};
 if(prior!==null&&timestamp<prior)return {...n,older:n.older+1};
 const gap=prior===null?null:timestamp-prior;
 return {...n,vehicle,lastMeasurement:timestamp,unique:n.unique+1,intervalCount:n.intervalCount+(gap===null?0:1),intervalSumMs:n.intervalSumMs+(gap??0),longestIntervalMs:Math.max(n.longestIntervalMs,gap??0)};
}
