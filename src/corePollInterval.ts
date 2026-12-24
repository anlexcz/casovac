import type {CoreDecision} from './coreDutySelection.ts';
export function corePollInterval(local:CoreDecision,currentRoute:string):number{
 return local.reason==='active'&&local.candidate?.route===currentRoute&&local.candidate.state==='on_track'?120000:60000;
}
