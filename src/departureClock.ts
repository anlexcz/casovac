export function departureClock(remaining:number|null,neutral:boolean,terminal:boolean,registered:boolean){
 const missing=remaining===null||!Number.isFinite(remaining);
 const hideOffset=missing||(!terminal&&neutral);
 const clock=terminal&&!registered?'clockTerminal':hideOffset?'clockUnknown':remaining!>0?'clockEarly':'clockReady';
 return {clock,hideOffset};
}
