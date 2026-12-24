export function scrub(value:unknown):unknown{
 if(Array.isArray(value))return value.map(scrub);
 if(value&&typeof value==='object'){
  const clean:Record<string,unknown>={};
  for(const [key,item] of Object.entries(value)){
   if(/token|secret|authorization|api.?key|cookie|password|credential|headers/i.test(key))continue;
   clean[key]=scrub(item);
  }
  return clean;
 }
 if(typeof value==='string')return value.replace(/([?&](?:access_token|token|api[_-]?key|key|secret|password)=)[^&#\s]+/gi,'$1[redacted]').replace(/\bBearer\s+[^\s,;]+/gi,'Bearer [redacted]');
 return value;
}
