import {gtfsSeconds,serviceInstant} from './serviceClock.ts';
export function gpsHeadwayDelay(args:{paired:boolean;manual:boolean;date:string;scheduled:string;confirmedAt:number|null;now:number;sourceTimestamp:number|null}):{seconds:number;observedAt:number}|null{
 const {paired,manual,date,scheduled,confirmedAt,now,sourceTimestamp}=args;
 if(!paired||manual||confirmedAt===null||confirmedAt>now+10000||now-confirmedAt>180000||confirmedAt<=(sourceTimestamp??0))return null;
 const seconds=gtfsSeconds(scheduled),instant=seconds===null?null:serviceInstant(date,seconds);
 if(instant===null)return null;
 const delay=Math.round((confirmedAt-instant)/1000);
 return Math.abs(delay)<=3600?{seconds:delay,observedAt:confirmedAt}:null;
}
