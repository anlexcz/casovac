import test from 'node:test';
import assert from 'node:assert/strict';
import {GolemioCoordinator,GolemioLimitError,GolemioTimeoutError,GolemioHttpError,GolemioQueueError} from '../src/golemioClient.ts';

const url=(name)=>'https://api.golemio.cz/v2/'+name;
const json=(value)=>new Response(JSON.stringify(value),{status:200,headers:{'Content-Type':'application/json'}});
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const gate=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};};
const never=()=>new Promise(()=>{});
const client=(fetcher,options={})=>new GolemioCoordinator({fetcher,spacingMs:3,attemptTimeoutMs:200,retryBaseMs:5,random:()=>0,maxPending:20,...options});
const request=(c,name,level='high',options={},ttl=0,token='test-token')=>c.request(url(name),token,ttl,level,options);
const rejectOf=p=>p.then(()=>{throw Error('expected rejection');},e=>e);

test('primary LIVE preempts hanging low request, even if fetch ignores AbortSignal; retries background once',async()=>{
 const started=gate();const calls=[];let lowCount=0;let lowSignal;
 const c=client(async(input,init)=>{
  const name=new URL(input).pathname;calls.push(name);
  if(name.endsWith('/low')&&lowCount++===0){lowSignal=init.signal;started.resolve();return never();}
  return json({name});
 });
 const low=request(c,'low','low');await started.promise;
 const high=request(c,'own','high');
 assert.deepEqual(await high,{name:'/v2/own'});
 assert.equal(lowSignal.aborted,true);
 assert.deepEqual(await low,{name:'/v2/low'});
 assert.deepEqual(calls,['/v2/low','/v2/own','/v2/low']);
});
test('second preemption cancels optional work instead of endless retries',async()=>{
 const first=gate(),second=gate();let count=0;const calls=[];
 const c=client(async(input)=>{
  const name=new URL(input).pathname;calls.push(name);
  if(name.endsWith('/low')){(count++===0?first:second).resolve();return never();}
  return json(name);
 });
 const low=rejectOf(request(c,'low','low'));
 await first.promise;await request(c,'own1');await second.promise;await request(c,'own2');
 assert.ok(await low instanceof GolemioQueueError);
 assert.equal(count,2);assert.deepEqual(calls,['/v2/low','/v2/own1','/v2/low','/v2/own2']);
});
test('priority selected at actual start after rate spacing, not at submission',async()=>{
 const calls=[];const c=client(async(input)=>{calls.push(new URL(input).pathname);return json(true);},{spacingMs:25});
 await request(c,'first');
 const low=request(c,'low','low');
 await pause(2);
 const medium=request(c,'medium','medium'),high=request(c,'high');
 await Promise.all([low,medium,high]);
 assert.deepEqual(calls,['/v2/first','/v2/high','/v2/medium','/v2/low']);
});
test('headers timeout cancels request, retries once, and releases queue',async()=>{
 let count=0;const signals=[];
 const c=client(async(input,init)=>{
  if(input.endsWith('/hung')){count++;signals.push(init.signal);return never();}
  return json('ok');
 },{attemptTimeoutMs:15});
 const failure=rejectOf(request(c,'hung'));assert.ok(await failure instanceof GolemioTimeoutError);
 assert.equal(count,2);assert.ok(signals.every(s=>s.aborted));
 assert.equal(await request(c,'next'),'ok');
});
test('timeout covers stalled JSON body, including a noncooperative body reader',async()=>{
 const signals=[];let count=0;
 const c=client(async(input,init)=>{
  count++;signals.push(init.signal);
  return {status:200,ok:true,headers:new Headers(),json:()=>never()};
 },{attemptTimeoutMs:15});
 assert.ok(await rejectOf(request(c,'body')) instanceof GolemioTimeoutError);
 assert.equal(count,2);assert.ok(signals.every(s=>s.aborted));
});
test('canonical query coalescing, priority promotion, and independent cancellation',async()=>{
 const first=gate(),started=gate();let calls=0;let signal;
 const c=client(async(input,init)=>{calls++;signal=init.signal;started.resolve();return first.promise;});
 const a=new AbortController(),b=new AbortController();
 const low=rejectOf(request(c,'vehiclepositions?limit=1000&routeShortName=9','low',{signal:a.signal}));
 await started.promise;
 const high=request(c,'vehiclepositions?routeShortName=9&limit=1000','high',{signal:b.signal});
 a.abort();assert.equal((await low).name,'AbortError');
 assert.equal(signal.aborted,false);
 first.resolve(json({coalesced:true}));assert.deepEqual(await high,{coalesced:true});assert.equal(calls,1);
});
test('cancel all subscribers aborts active HTTP; old late result cannot cache or overwrite new selection',async()=>{
 const started=gate(),late=gate();let firstSignal,calls=0;
 const c=client(async(input,init)=>{
  if(++calls===1){firstSignal=init.signal;started.resolve();return late.promise;}
  return json('new');
 });
 const controller=new AbortController();
 const old=rejectOf(request(c,'same','high',{signal:controller.signal},60000));
 await started.promise;controller.abort();assert.equal((await old).name,'AbortError');
 assert.equal(firstSignal.aborted,true);
 assert.equal(await request(c,'same','high',{},60000),'new');
 late.resolve(json('old'));await pause(5);
 assert.equal(await request(c,'same','high',{},60000),'new');assert.equal(calls,2);
});
test('queued request canceled by selection change never makes HTTP call',async()=>{
 const started=gate(),release=gate();const calls=[];
 const c=client(async(input)=>{calls.push(input);if(input.endsWith('/own')){started.resolve();return release.promise;}return json(true);});
 const own=request(c,'own');await started.promise;
 const controller=new AbortController();
 const obsolete=rejectOf(request(c,'old-stop','low',{signal:controller.signal}));
 controller.abort();assert.equal((await obsolete).name,'AbortError');
 release.resolve(json(true));await own;await pause(10);
 assert.equal(calls.length,1);
});
test('queue deadline expires even during a hanging active request',async()=>{
 const started=gate(),release=gate();const calls=[];
 const c=client(async(input)=>{calls.push(input);if(input.endsWith('/own')){started.resolve();return release.promise;}return json(true);});
 const own=request(c,'own');await started.promise;
 assert.ok(await rejectOf(request(c,'expired','low',{maxWaitMs:12})) instanceof GolemioQueueError);
 release.resolve(json(true));await own;await pause(10);assert.equal(calls.length,1);
});
test('individual coalesced deadline does not expire remaining subscriber',async()=>{
 const started=gate(),release=gate();let signal,calls=0;
 const c=client(async(input,init)=>{calls++;signal=init.signal;started.resolve();return release.promise;});
 const short=rejectOf(request(c,'same','low',{maxWaitMs:12}));
 await started.promise;const long=request(c,'same','medium',{maxWaitMs:150});
 assert.ok(await short instanceof GolemioQueueError);assert.equal(signal.aborted,false);
 release.resolve(json(42));assert.equal(await long,42);assert.equal(calls,1);
});
test('rate spacing is applied to retries and starts after preemption',async()=>{
 const times=[];let count=0;
 const c=client(async()=>{times.push(performance.now());return ++count===1?new Response('',{status:503}):json('ok');},{spacingMs:20});
 assert.equal(await request(c,'retry'),'ok');await request(c,'next');
 assert.equal(times.length,3);for(let i=1;i<times.length;i++)assert.ok(times[i]-times[i-1]>=19,JSON.stringify(times));
});
test('transient retry wait releases priority queue; 503 retry is bounded',async()=>{
 const first=gate();const calls=[];let n=0;
 const c=client(async(input)=>{
  calls.push(input.split('/').at(-1));
  if(input.endsWith('/background')&&n++===0){first.resolve();return new Response('',{status:503});}
  return json(true);
 },{retryBaseMs:30});
 const background=request(c,'background','low');await first.promise;await pause(5);
 await request(c,'own');await background;
 assert.deepEqual(calls,['background','own','background']);
});
test('429 rejects queued and subsequent requests, honors long Retry-After, cache remains usable',async()=>{
 const gate429=gate(),started=gate();let calls=0;
 const c=client(async(input)=>{calls++;if(input.endsWith('/rate')){started.resolve();return gate429.promise;}return json('cached');});
 await request(c,'cached','high',{},60000);
 const rate=rejectOf(request(c,'rate'));await started.promise;
 const pending=rejectOf(request(c,'pending','medium'));
 gate429.resolve(new Response('',{status:429,headers:{'Retry-After':'600'}}));
 for(const result of [await rate,await pending,await rejectOf(request(c,'new'))]){
  assert.ok(result instanceof GolemioLimitError);assert.ok(result.waitSeconds>=599);
 }
 assert.equal(await request(c,'cached','high',{},60000),'cached');assert.equal(calls,2);
});
test('429 HTTP-date is respected and no retry is attempted',async()=>{
 let calls=0;
 const retryDate=new Date(Date.now()+123000).toUTCString();
 const c=client(async()=>{calls++;return new Response('',{status:429,headers:{'Retry-After':retryDate}});});
 assert.ok(await rejectOf(request(c,'rate')) instanceof GolemioLimitError);
 assert.ok(c.cooldownSeconds()>=121);assert.equal(calls,1);
});
test('after short server cooldown a fresh request automatically resumes',async()=>{
 let calls=0;
 const c=client(async()=>++calls===1?new Response('',{status:429,headers:{'Retry-After':'0'}}):json('ok'));
 assert.ok(await rejectOf(request(c,'rate')) instanceof GolemioLimitError);
 await pause(1050);
 assert.equal(c.cooldownSeconds(),0);assert.equal(await request(c,'rate'),'ok');assert.equal(calls,2);
});
test('offline transport error retries once; a later request recovers without stale error cache',async()=>{
 let online=false,calls=0;
 const c=client(async()=>{calls++;if(!online)throw TypeError('network disconnected');return json('restored');});
 assert.match((await rejectOf(request(c,'offline'))).message,/síťová chyba/);
 assert.equal(calls,2);
 online=true;assert.equal(await request(c,'offline'),'restored');assert.equal(calls,3);
});
test('401 and malformed JSON do not retry or poison cache; fresh response may recover',async()=>{
 let calls=0;
 const c=client(async()=>{calls++;if(calls===1)return new Response('',{status:401});if(calls===2)return new Response('invalid',{status:200});return json('ok');});
 const first=await rejectOf(request(c,'detail','medium',{},60000));
 assert.ok(first instanceof GolemioHttpError);assert.equal(first.status,401);assert.equal(calls,1);
 assert.ok(await rejectOf(request(c,'detail','medium',{},60000)) instanceof SyntaxError);assert.equal(calls,2);
 assert.equal(await request(c,'detail','medium',{},60000),'ok');assert.equal(calls,3);
});
test('zero cache TTL forces new fetch; different tokens never coalesce or share cache',async()=>{
 let calls=0;
 const c=client(async(_,init)=>json({token:new Headers(init.headers).get('X-Access-Token'),n:++calls}));
 const a=await request(c,'same','high',{},60000,'a');
 const b=await request(c,'same','high',{},60000,'b');
 assert.equal(a.token,'a');assert.equal(b.token,'b');
 assert.deepEqual(await request(c,'same','high',{},60000,'a'),a);
 assert.equal((await request(c,'same','high',{},0,'a')).n,3);
});
test('bounded queue evicts an optional job for urgent work, not the active request',async()=>{
 const started=gate(),release=gate();const calls=[];
 const c=client(async(input)=>{calls.push(input.split('/').at(-1));if(input.endsWith('/active')){started.resolve();return release.promise;}return json(true);},{maxPending:2});
 const running=request(c,'active');await started.promise;
 const optional=rejectOf(request(c,'optional','low'));
 const critical=request(c,'own');
 assert.ok(await optional instanceof GolemioQueueError);
 release.resolve(json(true));await Promise.all([running,critical]);
 assert.deepEqual(calls,['active','own']);
});
test('pre-aborted subscriber and foreign origins do not produce requests',async()=>{
 let calls=0;const c=client(async()=>{calls++;return json(true);});
 const controller=new AbortController();controller.abort();
 assert.equal((await rejectOf(request(c,'stale','high',{signal:controller.signal}))).name,'AbortError');
 await assert.rejects(c.request('https://other.invalid/trip','secret',0),/endpoint/);
 assert.equal(calls,0);
});

test('urgent work waits behind active urgent work but never starts two HTTP attempts at once',async()=>{
 const started=gate(),release=gate();let calls=0;
 const c=client(async(input)=>{if(++calls===1){started.resolve();return release.promise;}return json(true);});
 const a=request(c,'own1');await started.promise;
 const b=request(c,'own2');await pause(10);assert.equal(calls,1);
 release.resolve(json(true));await Promise.all([a,b]);assert.equal(calls,2);
});
test('a late response after last subscriber deadline cannot enter successful cache',async()=>{
 const started=gate(),late=gate();let calls=0,signal;
 const c=client(async(input,init)=>{if(++calls===1){signal=init.signal;started.resolve();return late.promise;}return json('fresh');});
 const first=rejectOf(request(c,'late','medium',{maxWaitMs:15},60000));
 await started.promise;assert.ok(await first instanceof GolemioQueueError);assert.equal(signal.aborted,true);
 late.resolve(json('obsolete'));await pause(5);
 assert.equal(await request(c,'late','medium',{},60000),'fresh');assert.equal(calls,2);
});
