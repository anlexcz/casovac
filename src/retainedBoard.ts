export type BoardSnapshot<T>={scope:string;tripId:string;date:string;index:number;stops:T[];destination:string;at:number};
export function retainedBoard<T>(previous:BoardSnapshot<T>|null,scope:string,tripId:string,date:string,now:number):BoardSnapshot<T>|null{
 if(!previous||!scope||previous.scope!==scope||now<previous.at||now-previous.at>180000)return null;
 if(tripId&&tripId!==previous.tripId)return null;
 if(date&&previous.date&&date!==previous.date)return null;
 return previous;
}
