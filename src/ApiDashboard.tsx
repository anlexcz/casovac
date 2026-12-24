import {useEffect,useMemo,useState} from 'react';
import {clearNetworkAudit,downloadNetworkAudit,networkAuditReport,getNetworkAuditScenario,setNetworkAuditScenario,auditScenarios} from './networkAudit.ts';
import {emptyMetrics,interactiveLatency,dashboardMetrics} from './networkAuditModel.ts';
import type {NetworkAuditReport} from './networkAudit.ts';
import {pragueDate} from './serviceClock.ts';

const fmt=(n:number|null)=>n===null?'—':n.toLocaleString('cs-CZ');
const time=(s:string)=>new Date(s).toLocaleTimeString('cs-CZ',{timeZone:'Europe/Prague',hour:'2-digit',minute:'2-digit',second:'2-digit'});
const scenarioLabels=['Běžné použití','Spuštění sledování','15 minut sledování','Řetězená linka','Výběr spoje','Okolní odjezdy','Pozadí / návrat','Výpadek API','Jiný režim'];

export default function ApiDashboard({cycleStats}:{cycleStats:{started:number;finished:number;failed:number;overruns:number;lastDurationMs:number;running:boolean}}){
 const [page,setPage]=useState<'overview'|'days'|'groups'|'events'>('overview');
 const [endpoint,setEndpoint]=useState('all');
 const [report,setReport]=useState<NetworkAuditReport|null>(null);
 const [source,setSource]=useState('all'),[kind,setKind]=useState('all'),[status,setStatus]=useState('all');
 const [limit,setLimit]=useState(50),[message,setMessage]=useState('');
 const [scenario,setScenario]=useState(getNetworkAuditScenario);
 const refresh=async()=>setReport(await networkAuditReport());
 useEffect(()=>{
  let alive=true,busy=false;
  async function load(){if(busy)return;busy=true;try{const next=await networkAuditReport();if(alive)setReport(next);}finally{busy=false;}}
  void load();const timer=setInterval(()=>void load(),10000);
  return()=>{alive=false;clearInterval(timer);};
 },[]);
 const today=report?.days.find(day=>day.day===pragueDate(Date.now()))??emptyMetrics();
 const recent=useMemo(()=>interactiveLatency(report?.events??[]),[report]);
 const daily=dashboardMetrics(today);
 const percent=(n:number|null)=>n===null?'—':n.toLocaleString('cs-CZ',{maximumFractionDigits:1})+' %';
 const filtered=useMemo(()=>(report?.events??[]).filter(event=>
  (endpoint==='all'||event.endpoint===endpoint)&&(source==='all'||event.source===source)&&(kind==='all'||event.kind===kind)&&
  (status==='all'||status==='error'&&event.outcome==='error'||status==='aborted'&&event.outcome==='aborted'||
   status==='success'&&event.outcome==='success'||status==='429'&&event.status===429)).slice().reverse(),[report,source,kind,status,endpoint]);
 const sourceOptions=useMemo(()=>[...new Set(report?.events.map(event=>event.source)??[])].sort(),[report]);
 const endpointOptions=useMemo(()=>[...new Set(report?.events.map(event=>event.endpoint)??[])].sort(),[report]);
 const lastWeek=(report?.days??[]).slice(0,7).reverse();
 const maxDay=Math.max(1,...lastWeek.map(x=>x.http));
 return <section className="panel apiDashboard" aria-label="Golemio – síťový monitoring">
  <div className="row"><h2>Golemio</h2><button className="quiet" type="button" onClick={()=>void refresh()}>Obnovit přehled</button></div>
  <p className="hint">Pouze tento prohlížeč · den dle Europe/Prague · globální kvóta klíče není dostupná.</p>
  {!report?<p role="status">Načítám místní historii…</p>:report.storage!=='persistent'?
   <p role="status" className="warn">Úložiště není plně dostupné. Část historie může chybět; neuložené údaje jsou pouze v paměti.</p>:null}
  <nav aria-label="Přehledy Golemio" className="apiActions">{(['overview','days','groups','events'] as const).map((id,i)=><button type="button" key={id} className="quiet" aria-pressed={page===id} onClick={()=>setPage(id)}>{['Přehled','Denní historie','Podle účelu','Požadavky'][i]}</button>)}</nav>
  {report&&page==='overview'&&<>
  <h3>Aktualizační cykly · aktuální relace</h3>
  <div className="apiMetricList">
   <div className="apiMetricRow"><span>Zahájené / dokončené cykly</span><strong>{fmt(cycleStats.started)} / {fmt(cycleStats.finished)}</strong></div>
   <div className="apiMetricRow"><span>Cyklus delší než 8 s</span><strong>{fmt(cycleStats.overruns)}</strong></div>
   <div className="apiMetricRow"><span>Poslední délka cyklu</span><strong>{cycleStats.running?'Probíhá':fmt(cycleStats.lastDurationMs)+' ms'}</strong></div>
   <div className="apiMetricRow"><span>Výjimky plánovače</span><strong>{fmt(cycleStats.failed)}</strong></div>
  </div>
  <p className="hint">Cykly nejsou HTTP požadavky. Délka zahrnuje vlastní vozidlo a odstupy, nikoli dokončení asynchronního panelu okolních spojů. Chyby HTTP jsou evidovány níže. Údaje cyklů jsou pouze v paměti aktuální relace.</p>
  <h3>Dnes · místní spotřeba</h3>
  <div className="apiHeadline">
   <div><small>HTTP pokusy</small><strong>{fmt(today.http)}</strong></div>
   <div><small>Úspěšnost HTTP</small><strong className={today.http>0&&today.successes===today.http?'apiPositive':undefined}>{percent(daily.successRate)}</strong><small>{fmt(today.successes)} úspěšných</small></div>
  </div>
  <div className="apiUsage">
   <div className="apiMetricRow"><span>Události HTTP / cache / sloučení</span><strong>{fmt(today.http+today.cache+today.coalesced)}</strong></div>
   {today.http+today.cache+today.coalesced>0&&<div className="apiUsageBar" aria-label={'HTTP '+today.http+', cache '+today.cache+', sloučeno '+today.coalesced}>
    {([{key:'http',value:today.http},{key:'cache',value:today.cache},{key:'coalesced',value:today.coalesced}]).map(part=>part.value>0&&<span key={part.key} className={'apiUsage-'+part.key} style={{flex:part.value}}/>)}
   </div>}
   <div className="apiUsageLegend"><span><i className="apiUsage-http"/>HTTP {fmt(today.http)}</span><span><i className="apiUsage-cache"/>Cache {fmt(today.cache)}</span><span><i className="apiUsage-coalesced"/>Sloučeno {fmt(today.coalesced)}</span></div>
   <div className="apiMetricRow"><span>Bez dalšího HTTP</span><strong>{fmt(daily.reused)} · {percent(daily.reuseRate)}</strong></div>
  </div>
  <div className="apiMetricList">
   <div className="apiMetricRow"><span>Chyby HTTP (z toho 429)</span><strong className={today.errors?'apiMetricWarning':undefined}>{fmt(today.errors)} ({fmt(today.rateLimited)})</strong></div>
   <div className="apiMetricRow"><span>Zrušené HTTP</span><strong>{fmt(today.aborted)}</strong></div>
   <div className="apiMetricRow"><span>Odmítnuté logické požadavky</span><strong>{fmt(today.rejected)}</strong></div>
   <div className="apiMetricRow"><span>Všechny evidované události</span><strong>{fmt(daily.events)}</strong></div>
  </div>
  <details className="apiMetricHelp"><summary>Jak se počítají statistiky</summary>
   <p className="hint">Úspěšnost = úspěšné / všechny HTTP pokusy. Podíl bez dalšího HTTP zahrnuje cache a sloučení mezi HTTP, cache a sloučenými událostmi; odmítnuté nezahrnuje. Opakované HTTP pokusy jsou zahrnuty; nejde o procento ušetřených logických požadavků.</p>
   <p className="hint">Skutečný HTTP pokus se eviduje po dokončení. Přerušení a timeout mohou již spotřebovat kvótu. Cache, sloučené a odmítnuté požadavky nejsou další HTTP pokusy.</p>
  </details>
  <h3>Odezva · posledních 24 h</h3>
  <div className="apiHeadline">
   <div><small>Průměr</small><strong>{fmt(recent.meanDurationMs)} <em>ms</em></strong></div>
   <div><small>P95</small><strong>{fmt(recent.p95)} <em>ms</em></strong></div>
  </div>
  <div className="apiMetricList">
   <div className="apiMetricRow"><span>Min / max</span><strong>{fmt(recent.minDurationMs)} / {fmt(recent.maxDurationMs)} ms</strong></div>
   <div className="apiMetricRow"><span>P50 / P99</span><strong>{fmt(recent.p50)} / {fmt(recent.p99)} ms</strong></div>
   <div className="apiMetricRow"><span>Platná měření odezvy</span><strong>{fmt(recent.timed)}</strong></div>
  </div>
  <p className="hint">Odezva nezahrnuje měření nad 60 s ani neplatné délky. Vyřazeno: {fmt(recent.excluded)}; bez měření: {fmt(recent.missing)}. Původní záznamy, počty HTTP a export zůstávají beze změny. Denní a skupinové souhrny používají nezkrácené hodnoty.</p>
  <h3>Denní spotřeba · posledních 7 zaznamenaných dní</h3>
  {lastWeek.length>0&&<div className="apiChart" aria-label="Denní HTTP pokusy, posledních sedm zaznamenaných dní">
   {lastWeek.map(day=><div key={day.day} className="apiBarRow"><span>{day.day.slice(5)}</span><div className="apiBarTrack"><span style={{width:100*day.http/maxDay+'%'}}/></div><b>{fmt(day.http)}</b></div>)}
  </div>}
  </>}
  {report&&page==='days'&&<section aria-label="Denní historie"><h3>Denní souhrny · 90 dní</h3>
   <div className="apiTableWrap"><table><thead><tr><th>Den</th><th>HTTP</th><th>OK</th><th>Chyby</th><th>429</th><th>Cache</th><th>Slouč.</th><th>Zruš. HTTP</th><th>Odmítn.</th><th>Ø ms</th></tr></thead><tbody>
    {report?.days.map(day=><tr key={day.day}><td>{day.day}</td><td>{fmt(day.http)}</td><td>{fmt(day.successes)}</td><td>{fmt(day.errors)}</td><td>{fmt(day.rateLimited)}</td><td>{fmt(day.cache)}</td><td>{fmt(day.coalesced)}</td><td>{fmt(day.aborted)}</td><td>{fmt(day.rejected)}</td><td>{fmt(day.timed?Math.round(day.totalMs/day.timed):null)}</td></tr>)}
   </tbody></table></div>
   {!report?.days.length&&<p className="hint">Zatím žádné záznamy.</p>}
  </section>}
  {report&&page==='groups'&&<section aria-label="Agregace"><h3>Agregace podle účelu a endpointu · 24 h</h3>
   <div className="apiTableWrap"><table><thead><tr><th>Účel / endpoint</th><th>HTTP</th><th>Chyby</th><th>Cache</th><th>Slouč.</th><th>P95 ms</th></tr></thead><tbody>
    {report?.summary.map(row=><tr key={row.scenario+'|'+row.source+'|'+row.endpoint}><td>{row.source}<small>{row.endpoint} · {row.scenario}</small></td><td>{fmt(row.http)}</td><td>{fmt(row.errors)}</td><td>{fmt(row.cache)}</td><td>{fmt(row.coalesced)}</td><td>{fmt(row.p95)}</td></tr>)}
   </tbody></table></div>
  </section>}
  {report&&page==='events'&&<section aria-label="Historie požadavků"><h3>Historie jednotlivých událostí · 24 h</h3>
   <div className="apiFilters">
    <label>Endpoint<select value={endpoint} onChange={e=>{setEndpoint(e.target.value);setLimit(50);}}><option value="all">Všechny</option>{endpointOptions.map(value=><option key={value}>{value}</option>)}</select></label>
    <label>Účel<select value={source} onChange={e=>{setSource(e.target.value);setLimit(50);}}><option value="all">Všechny</option>{sourceOptions.map(value=><option key={value}>{value}</option>)}</select></label>
    <label>Typ<select value={kind} onChange={e=>{setKind(e.target.value);setLimit(50);}}><option value="all">Všechny</option><option value="http">HTTP</option><option value="cache">Cache</option><option value="coalesced">Sloučené</option><option value="rejected">Odmítnuté</option></select></label>
    <label>Výsledek<select value={status} onChange={e=>{setStatus(e.target.value);setLimit(50);}}><option value="all">Všechny</option><option value="success">Úspěšné HTTP</option><option value="error">Chyby HTTP</option><option value="aborted">Zrušené HTTP</option><option value="429">429</option></select></label>
   </div>
   <button className="quiet" onClick={()=>{setSource('all');setEndpoint('all');setKind('all');setStatus('all');setLimit(50);}}>Zrušit filtry</button>
   <p className="hint">{fmt(filtered.length)} událostí</p>
   <div className="apiTableWrap"><table><thead><tr><th>Čas</th><th>Účel / endpoint</th><th>Typ / výsledek</th><th>HTTP</th><th>ms</th></tr></thead><tbody>
    {filtered.slice(0,limit).map((event,i)=><tr key={event.at+'|'+i}><td>{time(event.at)}</td><td>{event.source}<small>{event.endpoint}</small></td><td>{event.kind}<small>{event.outcome??''}</small></td><td>{event.status??'—'}</td><td>{fmt(event.durationMs)}</td></tr>)}
   </tbody></table></div>
   {filtered.length>limit&&<button className="quiet full" onClick={()=>setLimit(n=>n+50)}>Dalších 50</button>}
  </section>}
  <details><summary>Testovací nástroje a export historie</summary><p className="hint">Export obsahuje lokální síťové statistiky, nikoliv API klíč nebo těla odpovědí.</p>
  <label>Označení testovacího scénáře<select value={scenario} onChange={e=>{setScenario(e.target.value);setNetworkAuditScenario(e.target.value);}}>{auditScenarios.map((value,i)=><option key={value} value={value}>{scenarioLabels[i]}</option>)}</select></label>
  <div className="apiActions"><button className="quiet" onClick={()=>void downloadNetworkAudit()}>Export celé historie JSON</button>
   <button className="quiet" onClick={async()=>{if(!window.confirm('Vymazat lokální historii API a denní souhrny?'))return;
    const ok=await clearNetworkAudit();setMessage(ok?'Historie vymazána.':'Paměť vymazána, trvalé úložiště se nepodařilo ověřit.');await refresh();}}>Vymazat historii</button>
  </div>{message&&<p role="status" className="hint">{message}</p>}
 </details>
 </section>;
}
