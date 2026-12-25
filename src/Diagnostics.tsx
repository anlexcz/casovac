import {advanceTelemetryStats} from './telemetryStats.ts';
import type {TelemetryStats} from './telemetryStats.ts';
import './diagnosticDashboard.css';
import type {useCoreDutyTracking} from './useCoreDutyTracking';
import type {TrackedService} from './trackedService';
import type {RemoteProgress} from './remoteProgress';
import type {ChainSnapshot,ChainTrip} from './chainDiagnostics';
import type {LastSeen} from './lastSeen';
import type {OnboardDecision} from './onboard';
import type {RemoteState} from './remoteTracking';
import type {useRecorder} from './recorder';
import type {DepartureTelemetry} from './departure';
import type {useStopNeighbours} from './useStopNeighbours';
import type {PeerPositionStatus} from './usePlannedPeerPositions.ts';
import type {DutyPhase} from './trackedDuty.ts';
import type {PeerLiveResolution} from './peerLiveResolve.ts';
import {observationQuality} from './telemetry.ts';
import {networkAuditReport,downloadNetworkAudit} from './networkAudit.ts';
import type {NetworkAuditReport} from './networkAudit.ts';
import {transitionCounts} from './cas19NetworkStats.ts';
import {useMemo,useState} from 'react';
import {useNeighbourDiagnostics,downloadNeighbourDiagnostics} from './neighbourDiagnostics';
import {auditStopIds,stopAuditReport} from './stopAudit';
import type {Stop,TripData} from './tripData';
import {formatStopTime} from './tripData';
import type {GpsFix} from './position';
type Feature={properties?:Record<string,unknown>;geometry?:{coordinates?:unknown}};
type Props={
 telemetryStats:TelemetryStats;
 trackedService:TrackedService|null;
 coreTracking:ReturnType<typeof useCoreDutyTracking>;
 active:[string,string]|null;features:Feature[];chosen:Feature|null;trip:TripData;
 gps:GpsFix|null;gpsError:string;gpsWanted:boolean;gpsAge:number|null;
 age:number|null;lastFetch:number|null;error:string;matchingCount:number;
 position:number|null;positionState:string;vehicleDistance:number|null;
 manual:number|null;setManual:(index:number|null)=>void;
 selectedTrip:string;setSelectedTrip:(id:string)=>void;
 startGps:()=>void;stopGps:()=>void;nextStopId:string;departure:DepartureTelemetry;
 remote:RemoteState;remoteProgress:RemoteProgress;onboard:boolean;onboardDecision:OnboardDecision;
 terminalWaiting:boolean;terminalName:string|null;queryMode:string;terminalCandidates:unknown[];
 lastSeen:LastSeen|null;relatedVehicle:{vehicle:string;route:string;order:string;state:string;time:number}|null;
 chainDiagnostic:ChainSnapshot|null;
 lastHandoff:{from:string;to:string;vehicle:string;tripId:string;reason:string;time:number}|null;
 plannedHandoff:ChainTrip|null;handoffContinuity:string;handoffDeparture:string;
 recorder:ReturnType<typeof useRecorder>;
 neighbourGate:ReturnType<typeof useStopNeighbours>['gate'];
 probeNeighbourBoard:()=>Promise<void>;
 peerPositionStatus:PeerPositionStatus;
 peerPhases:Record<'ahead'|'behind',DutyPhase>;
 peerReasons:Record<'ahead'|'behind',PeerLiveResolution['reason']|'none'>;
 peerLastKnown:Record<'ahead'|'behind',{vehicle:string;observedAt:number}|null>;
};
const value=(v:unknown)=>v===undefined||v===null?'—':String(v);
const path=(obj:unknown,p:string):unknown=>p.split('.').reduce<unknown>((v,k)=>v&&typeof v==='object'?(v as Record<string,unknown>)[k]:undefined,obj);
export default function Diagnostics({telemetryStats,trackedService,coreTracking,active,features,chosen,trip,gps,gpsError,gpsWanted,gpsAge,age,lastFetch,error,matchingCount,position,positionState,vehicleDistance,manual,setManual,selectedTrip,setSelectedTrip,startGps,stopGps,nextStopId,departure,remote,remoteProgress,onboard,onboardDecision,terminalWaiting,terminalName,queryMode,terminalCandidates,lastSeen,relatedVehicle,chainDiagnostic,lastHandoff,plannedHandoff,handoffContinuity,handoffDeparture,recorder,neighbourGate,probeNeighbourBoard,
 peerPositionStatus,peerPhases,peerReasons,peerLastKnown}:Props){
 const [networkReport,setNetworkReport]=useState<NetworkAuditReport|null>(null);
 const transitions=transitionCounts(recorder.session?.events??[]);
 const stops:Stop[]=trip.stops;
 const neighbourTrace=useNeighbourDiagnostics();
 const neighbourLast=neighbourTrace.events.at(-1)??null;
 const neighbourResponse=[...neighbourTrace.events].reverse().find(x=>x.kind==='response')??null;
 const neighbourError=[...neighbourTrace.events].reverse().find(x=>x.kind==='error')??null;
 const neighbourFilter=[...neighbourTrace.events].reverse().find(x=>x.kind==='filter')??null;
 const [copyState,setCopyState]=useState('');
 const [includePhone,setIncludePhone]=useState(false);
 const [scenario,setScenario]=useState<'gps-off'|'gps-remote'|'gps-onboard'>('gps-off');
 const [note,setNote]=useState('');
 const coordinates=chosen?.geometry?.coordinates;
 const vehicle:[number,number]|null=Array.isArray(coordinates)&&coordinates.length>=2&&Number.isFinite(Number(coordinates[0]))&&Number.isFinite(Number(coordinates[1]))?[Number(coordinates[0]),Number(coordinates[1])]:null;
 const stopAudit=useMemo(()=>auditStopIds(stops,nextStopId,vehicle),[stops,nextStopId,vehicle?.[0],vehicle?.[1]]);
 const report=()=>stopAuditReport(stopAudit,trip.tripId)+'\n'+stops.map(s=>s.sequence+' | '+s.name+' | '+(s.id||'(bez ID)')).join('\n');
 async function copyAudit(){try{await navigator.clipboard.writeText(report());setCopyState('Zkopírováno – bez tokenu a GPS telefonu.');}catch{setCopyState('Prohlížeč nepovolil kopírování. Otevři textový výpis níže.');}}

 const stats=advanceTelemetryStats(telemetryStats,Date.now());
 const total=stats.at-stats.since;
 const quality=observationQuality(remote.sourceTimestamp,Date.now());
 const qualityLabel={fresh:'Čerstvé měření', 'last-known':'Poslední známé měření',expired:'Zastaralé měření',unknown:'Neznámý čas měření'}[quality];
 const selectionDay=trackedService?.serviceDate;
 const tripDay=trip.serviceDate||(!chosen?trackedService?.tripDateEvidence?.date:'');
 const health=[
  {label:'Golemio',state:error?'Chyba požadavku':!active?'Nesleduje se':lastFetch===null?'Čeká na odpověď':age!==null&&age<=60?'Nedávná odpověď':'Starší odpověď',tone:error?'bad':active&&age!==null&&age<=60?'good':''},
  {label:'Telemetrie',state:!active?'Nesleduje se':qualityLabel,tone:active&&quality==='fresh'?'good':active&&quality==='expired'?'bad':''},
  {label:'Jízdní řád',state:trip.error?'Chyba JŘ':trip.loading?'Načítám':stops.length?(trip.source||'Načteno'):'Není načten',tone:trip.error?'bad':stops.length&&!trip.loading?'good':''},
  {label:'GPS telefonu',state:!gpsWanted?'Vypnuta':gpsError?'Chyba GPS':!gps?'Čeká na polohu':gpsAge===null||gpsAge< -10||gpsAge>15?'Nečerstvá poloha':gps.accuracy>35?'Nepřesná poloha':onboard?'Spárována s vozem':'Bez ověřeného párování',tone:gpsWanted&&gpsError?'bad':gpsWanted&&onboard&&gpsAge!==null&&gpsAge>=-10&&gpsAge<=15&&!!gps&&gps.accuracy<=35?'good':''},
  {label:'Identita výkonu',state:trackedService?.verified?'Ověřena':active?'Čeká na ověření':'Nesleduje se',tone:trackedService?.verified?'good':''},
  {label:'Okolní spoje',state:!neighbourGate.enabled?'Vypnuty':!neighbourGate.hasPlatform?'Bez vybrané hrany':'Hrana identifikována',tone:''}
 ];
 return <section className="diagnosticStack" aria-label="Provozní diagnostika">
 <div className="panel"><small>Build: {String(import.meta.env?.VITE_BUILD_ID??'development').slice(0,7)}</small></div>
 <section className="panel" aria-label="Skutečný síťový provoz"><details><summary>Skutečný síťový provoz · CAS-15</summary>
 <button className="quiet" onClick={()=>void networkAuditReport().then(setNetworkReport)}>Aktualizovat statistiky</button>
 <button className="quiet" onClick={()=>void downloadNetworkAudit()}>Stáhnout síťový JSON</button>
 {networkReport&&<div className="details">
 <div><small>Verze / build</small><strong>{networkReport.appVersion} / {networkReport.build}</strong></div>
 <div><small>Popředí / pozadí</small><strong>{(networkReport.exposure.activeMs/60000).toFixed(1)} / {(networkReport.exposure.backgroundMs/60000).toFixed(1)} min</strong></div>
 <div><small>HTTP za hodinu v popředí</small><strong>{networkReport.exposure.httpPerActiveHour?.toFixed(1)??'—'}</strong></div>
 {networkReport.cadence.map(c=><div key={c.source}><small>{c.source} · {c.http} HTTP</small><strong>{c.meanIntervalMs===null?'—':(c.meanIntervalMs/1000).toFixed(1)+' s průměr · '+(c.maxIntervalMs!/1000).toFixed(1)+' s max'}</strong></div>)}
 </div>}
 <p className="hint">Intervaly skutečných HTTP startů, nikoli plánovače. Popředí znamená viditelnou stránku. Pro srovnání CAS-15 použij stejně dlouhé relace ve stejném režimu.</p>
 <div className="details"><div><small>Rozhodnutí o tripu: potvrzeno / zachováno</small><strong>{transitions.tripConfirmed} / {transitions.tripRetained}</strong></div><div><small>Řetězení: potvrzeno / odmítnuto</small><strong>{transitions.chainConfirmed} / {transitions.chainRejected}</strong></div></div>
 <p className="hint">Počty rozhodnutí pocházejí z testovacího záznamu, nikoli z počtu skutečně provedených přepnutí.</p>
 </details></section>
 <section className="panel" aria-label="Souhrn systému"><h2>Stav systému</h2>
 <div className="apiKpis">
 <div><small>Stáří měření</small><strong>{remote.sourceAge===null?'—':remote.sourceAge+' s'}</strong></div>
 <div><small>Poslední odpověď</small><strong>{lastFetch?new Date(lastFetch).toLocaleTimeString('cs-CZ',{timeZone:'Europe/Prague'}):'—'}</strong></div>
 </div>
 <div className="details diagnosticHealth">{health.map(item=><div key={item.label}><small>{item.label}</small><strong><span className={'status '+item.tone}>{item.state}</span></strong></div>)}</div>
 <p className="hint">Stav odpovědi API není potvrzením čerstvosti měření.</p>
 {error&&<p className="warn">{error}</p>}{trip.error&&<p className="warn">{trip.error}</p>}{gpsWanted&&gpsError&&<p className="warn">{gpsError}</p>}
 </section>
 <section className="panel" aria-label="Identita sledovaného výkonu">
 <details><summary>Sledovaný výkon</summary>
  
  <p className="hint">Kmenové pořadí se ukládá nezávisle na aktuální lince, tripu a evidenčním čísle. Změny aktuální linky se ověřují podle čerstvých dat celého kmenového výkonu; samotné číslo vozu není kritériem.</p>
  <div className="details">
   <div><small>Kmenové pořadí</small><strong>{trackedService?.verified?trackedService.originRoute+'/'+trackedService.sequenceId:'Neověřeno'}</strong></div>
   <div><small>Aktuální linka/pořadí</small><strong>{active?active.join('/'):'—'}</strong></div>
   {selectionDay&&selectionDay===tripDay?<div><small>Kalendářní a provozní den</small><strong>{selectionDay}</strong></div>:<>
   <div><small>Kalendářní den výběru</small><strong>{selectionDay??'—'}</strong></div>
   <div><small>Provozní den tripu</small><strong>{tripDay||'Neověřeno'}</strong></div></>}
   <div><small>Zdroj provozního dne</small><strong>{trip.dateSource==='static-start'?'GTFS + začátek spoje z Golemia':trip.dateSource==='online-start'?'Online JŘ + začátek spoje':trip.dateSource==='verified-block'?'Ověřený blok':!chosen&&trackedService?.tripDateEvidence?'Uložené ověření posledního spoje (bez LIVE)':'Bez důkazu – pouze odhad času, pokud chybí začátek spoje'}</strong></div>
   <div><small>Kmenová identita</small><strong>{trackedService?.verified?'Ověřena z Golemia':'Čekám na živý záznam'}</strong></div>
   <div><small>Poslední GTFS trip</small><strong>{trackedService?.currentTripId??'—'}</strong></div>
   <div><small>Poslední vozidlo</small><strong>{trackedService?.vehicleId?'#'+trackedService.vehicleId:'—'}</strong></div>
   <div><small>Kmenové sledování</small><strong>{coreTracking.decision.reason==='active'?'Ověřená živá telemetrie':
    coreTracking.decision.reason==='ambiguous'?'Nejednoznačné – čekám':
    coreTracking.decision.reason==='stale'?'Zastaralá poloha – čekám':
    coreTracking.decision.reason==='no-live'?'Pouze připravované/ukončené spoje':
    coreTracking.decision.reason==='no-match'?'Výkon nenalezen v posledním přehledu':
    'Čekám na ověřenou identitu'}</strong></div>
   <div><small>Poslední ověřená linka</small><strong>{coreTracking.decision.candidate?
    coreTracking.decision.candidate.route+'/'+coreTracking.decision.candidate.order:'—'}</strong></div>
   {coreTracking.error&&<div><small>Poslední chyba kontroly</small><strong>{coreTracking.error}</strong></div>}
  </div>
 </details>
 </section>
 <section className="panel" aria-label="Diagnostika plánovaných rozestupů">
 <details><summary>Plánované rozestupy</summary>
  
  <p className="hint">Pevný JŘ určuje, který výkon patří před a za. Skrytí před výjezdem nebo při pobytu na konečné není ztráta LIVE. Zastaralý poslední údaj není považovaný za nové měření.</p>
  <div className="details">
   {(['ahead','behind'] as const).map(side=><div key={side}>
    <small>{side==='ahead'?'SPOJ PŘEDE MNOU':'SPOJ ZA MNOU'}</small>
    <strong>{'Fáze: '+peerPhases[side]+' · LIVE: '+peerPositionStatus[side]+
     ' · důvod: '+peerReasons[side]}</strong>
    <small>{peerLastKnown[side]?
     'Poslední vůz #'+peerLastKnown[side]!.vehicle+' · měření '+
      new Date(peerLastKnown[side]!.observedAt).toLocaleTimeString('cs-CZ',{timeZone:'Europe/Prague'}):
     'Poloha zatím nebyla potvrzena'}</small>
   </div>)}
  </div>
 </details>
 </section>
 <section className="panel" aria-label="Diagnostika okolních spojů">
 <details><summary>Okolní spoje</summary>
  <div className="row">
   
   <span className={'status '+(neighbourResponse&&!neighbourError?'good':'')}>
    {neighbourLast?.kind==='error'?'Chyba':neighbourTrace.events.length?'Zaznamenávám':'Bez požadavků'}
   </span>
  </div>
  <p className="hint">Stav zapnutí a dostupnosti vstupních údajů se ukazuje i tehdy, když se žádný požadavek nespustil. Tlačítkem můžeš ověřit Golemio ručně. Záznam zůstává v paměti jen do obnovení stránky.</p>
  <div className="details">
   <div><small>Okolní spoje zapnuté</small><strong>{neighbourGate.enabled?'Ano':'Ne'}</strong></div>
   <div><small>Api klíč k dispozici</small><strong>{neighbourGate.hasToken?'Ano (hodnota se nevypisuje)':'Ne'}</strong></div>
   <div><small>Živý trip sledován</small><strong>{neighbourGate.hasVehicle?'Ano':'Ne'}</strong></div>
   <div><small>Id vybrané hrany</small><strong>{neighbourGate.selectedStopId||'Chybí'} · {neighbourGate.stopName||'—'}</strong></div>
   <div><small>Index zastávky</small><strong>{neighbourGate.index===null?'Žádný':neighbourGate.index+1} / {neighbourGate.stopsCount}</strong></div>
   <div><small>Trip ID</small><strong>{neighbourGate.ownTripId||'Chybí'}</strong></div>
  </div>
  <div className="recorderActions"><button type="button" className="quiet" disabled={!neighbourGate.hasToken||!neighbourGate.hasPlatform} onClick={()=>void probeNeighbourBoard()}>Otestovat Golemio pro vybranou zastávku</button></div>
  <div className="details">
   <div><small>Zachycených událostí</small><strong>{neighbourTrace.events.length}</strong></div>
   <div><small>Poslední zastávka</small><strong>{neighbourLast?.stopName||'—'} · {neighbourLast?.stopId||'—'}</strong></div>
   <div><small>Poslední stav</small><strong>{neighbourLast?.kind??'—'}</strong></div>
   <div><small>Odezva požadavku</small><strong>{neighbourResponse?.elapsedMs===undefined?'—':neighbourResponse.elapsedMs+' ms'}</strong></div>
   <div><small>Formát odpovědi</small><strong>{neighbourResponse?.shape?.departuresType??'—'}</strong></div>
   <div><small>Vráceno / zobrazeno</small><strong>{neighbourFilter?.counts?.returned??'—'} / {neighbourFilter?.counts?.displayed??'—'}</strong></div>
   <div><small>Shodná hrana / tramvaje</small><strong>{neighbourFilter?.counts?.matchingPlatform??'—'} / {neighbourFilter?.counts?.matchingTram??'—'}</strong></div>
   <div><small>Poslední chyba</small><strong>{neighbourError?.note??'—'}</strong></div>
  </div>
  <div className="recorderActions">
   <button className="quiet" type="button" disabled={!neighbourTrace.events.length}
    onClick={downloadNeighbourDiagnostics}>↓ Stáhnout diagnostiku okolních spojů (JSON)</button>
  </div>
  <p className="hint">Export obsahuje časy požadavků, jejich parametry, chyby, počty a omezené ukázky struktury odpovědi. Neobsahuje API klíč, hlavičky požadavků, GPS telefonu ani kompletní surová data vozidel. Soubor můžeš přiložit přímo do chatu.</p>
  <details><summary>Poslední odpověď · struktura polí Golemia</summary>
   <pre>{JSON.stringify(neighbourResponse?.shape??null,null,2)}</pre>
  </details>
  <details><summary>Historie požadavků a vyřazených spojů ({neighbourTrace.events.length})</summary>
   <pre>{JSON.stringify([...neighbourTrace.events].reverse(),null,2)}</pre>
  </details>
 </details>
 </section>
 <section className="panel" aria-label="Statistiky telemetrie"><details><summary>Kvalita telemetrie · vlastní vůz</summary>
 <div className="details">
 <div><small>Nová / opakovaná / starší / chybějící měření</small><strong>{stats.unique} / {stats.repeated} / {stats.older} / {stats.missing}</strong></div>
 <div><small>Průměrný interval</small><strong>{stats.intervalCount?(stats.intervalSumMs/stats.intervalCount/1000).toFixed(1)+' s':'—'}</strong></div>
 <div><small>Nejdelší interval</small><strong>{stats.intervalCount?(stats.longestIntervalMs/1000).toFixed(1)+' s':'—'}</strong></div>
 {(['fresh','last-known','expired','unknown'] as const).map((q,i)=><div key={q}><small>{['Čerstvá','Stárnoucí','Zastaralá','Neznámá'][i]}</small><strong>{total>0?(100*stats.durations[q]/total).toFixed(1)+' %':'—'}</strong></div>)}
 </div></details></section>
 <section className="panel" aria-label="Historie rozhodování">
 <details><summary>Historie rozhodování ({recorder.session?.events.filter(e=>e.kind==='decision').length??0})</summary>
 <p className="hint">Posledních 100 rozhodnutí testovacího záznamu, od nejnovějšího. Kompletní záznam je v exportu JSON.</p>
 {!recorder.session&&<p className="hint">Pro sběr historie spusť záznam testovací jízdy.</p>}
 <div className="details">{(recorder.session?.events??[]).filter(e=>e.kind==='decision').slice(-100).reverse().map((e,i)=>{
 const d=e.data as Record<string,unknown>;
 const label=d.type==='trip-selection'?'Výběr spoje':d.type==='chain-handoff'?'Řetězení':d.type==='telemetry-quality'?'Kvalita telemetrie':'Poloha a zastávky';
 return <div key={e.receivedAtMs+'-'+i}><small>{new Date(e.receivedAtMs).toLocaleTimeString('cs-CZ',{timeZone:'Europe/Prague'})} · {label}</small>
 <strong>{[d.outcome==='confirmed'?'Potvrzeno':d.outcome==='rejected'?'Zamítnuto':d.outcome==='retained'?'Zachováno':null,d.reason,d.quality,d.stopName].filter(Boolean).map(String).join(' · ')||label}</strong>
 <details><summary>Podrobnosti</summary><pre>{JSON.stringify(e.data,null,2)}</pre></details></div>;
 })}</div>
 </details></section>
 <section className="panel recorderPanel" aria-label="Záznam diagnostiky">
 <details><summary>Záznam testovací jízdy</summary>
  <div className="row"><span className={'status '+(recorder.session?.state==='recording'?'good':'')}>{recorder.session?.state==='recording'?'Zaznamenávám':recorder.session?'Ukončeno':'Připraveno'}</span></div>
  <p className="hint">Ukládá každou odpověď Golemia pro sledované pořadí, včetně opakovaných identických hlášení, času požadavku a případných chyb. Interval 20 s. Zůstává pouze v tomto prohlížeči.</p>
  {recorder.session?<div className="details">
    <div><small>Sledované pořadí / test</small><strong>{recorder.session.target.line}/{recorder.session.target.order} · {recorder.session.options.testScenario??'nezadáno'}</strong></div>
    <div><small>Záznamů</small><strong>{recorder.session.events.length} / {recorder.session.limits.maxEvents}</strong></div>
    <div><small>Začátek</small><strong>{new Date(recorder.session.startedAt).toLocaleString('cs-CZ',{timeZone:'Europe/Prague'})}</strong></div>
    <div><small>Poslední vzorek</small><strong>{recorder.session.events.length?new Date(recorder.session.events[recorder.session.events.length-1].receivedAt).toLocaleTimeString('cs-CZ',{timeZone:'Europe/Prague'}):'—'}</strong></div>
   </div>:<div className="recorderSetup">
    <label htmlFor="testScenario">TESTOVACÍ SITUACE</label>
    <select id="testScenario" value={scenario} onChange={e=>setScenario(e.target.value as 'gps-off'|'gps-remote'|'gps-onboard')}>
     <option value="gps-off">1 · Vypnutá GPS telefonu</option>
     <option value="gps-remote">2 · GPS zapnutá, telefon mimo tramvaj</option>
     <option value="gps-onboard">3 · GPS zapnutá, telefon v tramvaji</option>
    </select>
    <label className="rememberOption"><input type="checkbox" checked={includePhone} onChange={e=>setIncludePhone(e.target.checked)}/><span>Do JSON zahrnout i souřadnice GPS telefonu (volitelné; může prozradit soukromá místa). Bez zaškrtnutí se ukládá pouze stav GPS a vzdálenost od tramvaje.</span></label>
   </div>}
  {recorder.session?.state==='recording'&&<>
   <p className="hint">Při obnovení stránky záznam zůstane uložený. Pro další sběr musí být aktivní sledování stejného pořadí. Při zablokování prohlížeče na pozadí mohou jednotlivé vzorky chybět.</p>
   <div className="search"><input aria-label="Poznámka do záznamu" placeholder="Poznámka: konečná, semafor, odklon…" value={note} onChange={e=>setNote(e.target.value)}/><button className="quiet" disabled={!note.trim()} onClick={()=>{recorder.note(note);setNote('');}}>Přidat</button></div>
  </>}
  <div className="recorderActions">
   {!recorder.session&&<button className="primary" disabled={!recorder.ready||!active} onClick={()=>{if(active)recorder.start(active[0],active[1],includePhone,scenario);}}>● Spustit záznam</button>}
   {recorder.session?.state==='recording'&&<button className="primary" onClick={recorder.stop}>■ Ukončit záznam</button>}
   {recorder.session&&<button className="quiet" onClick={()=>recorder.download(stats)}>↓ Stáhnout JSON ({recorder.session.events.length})</button>}
   {recorder.session?.state==='stopped'&&<button className="quiet" onClick={()=>{if(window.confirm('Smazat uložený záznam? Nejprve jej stáhni.'))recorder.discard();}}>Smazat záznam</button>}
  </div>
  {recorder.error&&<p className="warn" role="alert">{recorder.error}</p>}
  {recorder.session&&<p className="hint">Export JSON neobsahuje API token. {recorder.session.options.includePhoneCoordinates?'Souřadnice telefonu jsou součástí exportu.':'Souřadnice telefonu nejsou součástí exportu.'} Po stažení lze soubor rovnou nahrát do chatu.</p>}
 </details>
 </section>
 <section className="panel" aria-label="Diagnostika řetězení linek">
 <details><summary>Řetězení linek</summary>
  <div className="row">
   <span className={'status '+(chainDiagnostic&&!chainDiagnostic.error?'good':'')}>
    {chainDiagnostic?.loading?'Kontroluji':chainDiagnostic?.error?'Chyba':chainDiagnostic?.time?'Načteno':'Čekám'}
   </span>
  </div>
  <p className="hint">Automatické přepínání je aktivní: Časovač čeká na jednoznačnou návaznost
   a potvrzený odjezd z předposlední zastávky. Testovací záznam může pokračovat i po změně linky.</p>
  <div className="details">
   <div><small>Připravený následující trip</small><strong>{plannedHandoff?
    plannedHandoff.line+'/'+plannedHandoff.order+' · '+plannedHandoff.tripId:'Nenalezen'}</strong></div>
   <div><small>Ověření návaznosti</small><strong>{handoffContinuity}</strong></div>
   <div><small>Spínač přechodu</small><strong>{handoffDeparture}</strong></div>
   <div><small>Poslední přepnutí</small><strong>{lastHandoff?
    lastHandoff.from+' → '+lastHandoff.to+' · '+new Date(lastHandoff.time).toLocaleTimeString('cs-CZ',{timeZone:'Europe/Prague'}):'—'}</strong></div>
  </div>
  {lastHandoff&&<details><summary>Zdůvodnění posledního přepnutí</summary><pre>{JSON.stringify(lastHandoff,null,2)}</pre></details>}
  <p className="hint">Pokud denní GTFS potvrdí změnu linky, kontroluje každých 40 s
   také příslušnou navazující linku a hledá tripy se <strong>stejným pořadím nebo evidenčním číslem</strong>.
   Používá includeNotTracking=true, takže lze zachytit i trip před zahájením jízdy. Pokud zapneš
   „Záznam testovací jízdy“, každý výsledek se přidá do exportovaného JSON.</p>
  {!active?<p className="hint">Nejprve vyber linku a pořadí.</p>:
   !chainDiagnostic?<p className="hint">Pro tento trip zatím není ověřená změna linky, nebo čekám na data.</p>:
   <>
    <div className="details">
     <div><small>Sledováno</small><strong>{chainDiagnostic.target} · #{chainDiagnostic.vehicle}</strong></div>
     <div><small>Návazná linka</small><strong>{chainDiagnostic.relatedLine}</strong></div>
     <div><small>Poslední kontrola</small><strong>{chainDiagnostic.time?new Date(chainDiagnostic.time).toLocaleTimeString('cs-CZ',{timeZone:'Europe/Prague'}):'—'}</strong></div>
     <div><small>Záznamů druhé linky celkem</small><strong>{chainDiagnostic.relatedTotal}</strong></div>
     <div><small>KANDIDÁTI NÁVAZNÉ LINKY (POŘADÍ NEBO VŮZ)</small><strong>{chainDiagnostic.related.length} záznamů</strong></div>
     <div><small>Shodné vozidlo na původní lince</small><strong>{chainDiagnostic.primary.length} záznamů</strong></div>
    </div>
    {chainDiagnostic.error&&<p className="warn" role="status">{chainDiagnostic.error}</p>}
    {chainDiagnostic.related.length===0&&!chainDiagnostic.loading&&!chainDiagnostic.error&&
     <p className="hint">Na druhé lince nebyl ve vzorku nalezen kandidát návaznosti.
     Neznamená to, že nemá plánovaný další trip – Golemio jej nemusí posílat dopředu.</p>}
    {[...chainDiagnostic.primary,...chainDiagnostic.related].map((f,i)=>
     <div key={f.source+'-'+f.tripId+'-'+i} className="details">
      <div><small>Linka / pořadí</small><strong>{f.line}/{f.order||'—'}</strong></div>
      <div><small>Stav tripu</small><strong>{f.state||'—'}</strong></div>
      <div><small>Trip ID</small><strong>{f.tripId||'—'}</strong></div>
      <div><small>Start</small><strong>{value(f.start)}</strong></div>
      <div><small>Zdroj</small><strong>{f.source}</strong></div>
      <div><small>Vozidlo</small><strong>#{f.vehicle}</strong></div>
     </div>
    )}
    <details><summary>Kompletní odpovědi tripů sledovaného vozu (bez API klíče)</summary>
     <pre>{JSON.stringify(chainDiagnostic,null,2)}</pre>
    </details>
   </>}
 </details>
 </section>
 <section className="panel remotePanel" aria-label="Vzdálené sledování">
 <details><summary>Poloha a predikce</summary>
  <div className="row"><span className={'status '+(onboard?'good':'')}>{onboard?'GPS na palubě':'Vzdálený režim'}</span></div>
  <p className="hint">{onboard?'Telefon je spárovaný s tramvají.':'GPS telefonu není ověřená na palubě; řídí se údaji Golemia.'} {onboardDecision.reason}</p>
  <div className="details">
   <div><small>Gps / vozidlo</small><strong>{onboardDecision.gap===null?'—':Math.round(onboardDecision.gap)+' m'}</strong></div>
   <div><small>Gps / plánovaná trasa</small><strong>{onboardDecision.routeGap===null?'—':Math.round(onboardDecision.routeGap)+' m'}</strong></div>
   <div><small>Poslední spárování</small><strong>{onboardDecision.lastPairedAt===null?'—':new Date(onboardDecision.lastPairedAt).toLocaleTimeString('cs-CZ',{timeZone:'Europe/Prague'})}</strong></div>
   <div><small>Režim dotazu</small><strong>{queryMode}</strong></div>
   <div><small>Stav na konečné</small><strong>{terminalWaiting?'Čeká · '+(terminalName??'—'):'Nepotvrzeno'}</strong></div>
   <div><small>Počet kandidátů</small><strong>{terminalCandidates.length}</strong></div>
   <div><small>Poslední známý vůz</small><strong>{lastSeen?.vehicle??'—'}</strong></div>
   <div><small>Poslední výskyt</small><strong>{lastSeen?new Date(lastSeen.lastSeenAt).toLocaleString('cs-CZ',{timeZone:'Europe/Prague'}):'—'}</strong></div>
   <div><small>Vozidlo na jiném tripu</small><strong>{relatedVehicle?relatedVehicle.route+'/'+relatedVehicle.order+' · '+relatedVehicle.state:'Neověřeno'}</strong></div>
  </div>
  <details><summary>Kandidáti z posledního dotazu</summary><pre>{JSON.stringify(terminalCandidates,null,2)}</pre></details>
  <div className="details">
   <div><small>Stav predikce</small><strong>{remote.status}</strong></div>
   <div><small>Výběr bez GPS</small><strong>{{confirmed:'Potvrzený stav',predicted:'Predikovaný odjezd',estimated:'Odhad polohy',retained:'Poslední potvrzený stav',terminal:'Pobyt na konečné',unknown:'Nedostupný stav'}[remoteProgress.confidence]}</strong></div>
   <div><small>Potvrzený index bez GPS</small><strong>{remoteProgress.confirmedIndex===null?'—':remoteProgress.confirmedIndex+1}</strong></div>
   <div><small>Od posledního hlášení v zastávce</small><strong>{remoteProgress.atStopAge===null?'—':Math.round(remoteProgress.atStopAge)+' s'}</strong></div>
   <div><small>Práh predikce</small><strong>{remoteProgress.threshold===null?'—':remoteProgress.threshold+' s'}</strong></div>
   <div><small>Zobrazený index bez GPS</small><strong>{remoteProgress.index===null?'—':remoteProgress.index+1}</strong></div>
   <div><small>Stav vozidla</small><strong>{remote.vehicleState}</strong></div>
   <div><small>Zdroj určení zastávky</small><strong>{remote.source}</strong></div>
   <div><small>Poslední / další zastávka</small><strong>{remote.previousIndex===null?'—':stops[remote.previousIndex]?.name??'—'} / {remote.nextIndex===null?'—':stops[remote.nextIndex]?.name??'—'}</strong></div>
   <div><small>Odhadovaná zastávka</small><strong>{remote.index===null?'—':(stops[remote.index]?.name??'—')}</strong></div>
   <div><small>Stáří polohy vozidla</small><strong>{remote.sourceAge===null?'Čas měření není k dispozici':remote.sourceAge+' s'}</strong></div>
   <div><small>Stáří API odpovědi</small><strong>{remote.apiAge===null?'—':remote.apiAge+' s'}</strong></div>
   <div><small>Poloha na trase</small><strong>{remote.vehicleProgress===null?'—':Math.round(remote.vehicleProgress)+' m'}</strong></div>
   <div><small>Odchylka od trasy</small><strong>{remote.crossTrack===null?'—':Math.round(remote.crossTrack)+' m'}</strong></div>
   <div><small>Predikovaná poloha</small><strong>{remote.predictedProgress===null?'—':Math.round(remote.predictedProgress)+' m'}</strong></div>
   <div><small>Odhad rychlosti</small><strong>{remote.estimatedSpeed===null?'—':remote.estimatedSpeed.toFixed(1)+' km/h'}</strong></div>
  </div>
  <p className="hint">{remoteProgress.reason}</p>
 </details>
 </section>
 <div className="panel"><details><summary>Živá data vozidla</summary><div className="row"><span className={'status '+(quality==='fresh'?'good':quality==='expired'?'bad':'')}>{qualityLabel}</span></div>
 <p className="hint">Aktualizace: {lastFetch?new Date(lastFetch).toLocaleTimeString('cs-CZ',{timeZone:'Europe/Prague'}):'—'} · stáří {age??'—'} s</p>
 <p>Na lince nalezeno {features.length} vozidel. Shody pořadí: {matchingCount}.</p>
 {error&&<p className="warn">{error}</p>}
 {chosen&&<div className="details">
 <div><small>Trip ID</small><strong>{trip.tripId}</strong></div>
 <div><small>Vozidlo</small><strong>{value(path(chosen,'properties.trip.vehicle_registration_number'))}</strong></div>
 <div><small>Zpoždění</small><strong>{value(path(chosen,'properties.last_position.delay.actual'))} s</strong></div>
 <div><small>Další zastávka – ID</small><strong>{nextStopId}</strong></div>
 <div><small>Sequence ID</small><strong>{value(path(chosen,'properties.trip.sequence_id'))}</strong></div>
 <div><small>Poloha golemio</small><strong>{JSON.stringify(chosen.geometry?.coordinates??null)}</strong></div>
 </div>}
 <details><summary>Surová data vozidla</summary><pre>{JSON.stringify(chosen??null,null,2)}</pre></details></details></div>
 <div className="panel"><details><summary>GTFS a detekce odjezdu</summary><div className="row"><span className={'status '+(stops.length?'good':'')}>{trip.loading?'Načítám':stops.length+' zastávek'}</span></div>
 <p className="hint">Zdroj: {trip.source||'—'} · Trip: {trip.tripId}</p>
 {trip.error&&<p className="warn">{trip.error}</p>}
 <div className="details">
 <div><small>Následující zastávka – ID</small><strong>{nextStopId}</strong></div>
 <div><small>Stav polohy</small><strong>{positionState}</strong></div>
 <div><small>Gps / vozidlo</small><strong>{vehicleDistance??'—'} m</strong></div>
 <div><small>Aktuální index</small><strong>{position===null?'—':position+1}</strong></div>
 </div>
 <section className="departureAudit" aria-label="Detekce opuštění zastávky">
 <div className="row"><h3>Detekce odjezdu</h3><span className={'status '+(departure.phase==='left'?'good':'')}>{departure.phase}</span></div>
 <p className="hint">{departure.reason}</p>
 <div className="details">
 <div><small>Monitorovaná zastávka</small><strong>{departure.stopIndex===null?'—':(stops[departure.stopIndex]?.name??'—')}</strong></div>
 <div><small>Zobrazený index</small><strong>{departure.displayIndex===null?'—':departure.displayIndex+1}</strong></div>
 <div><small>Vzdálenost od zastávky</small><strong>{departure.distance===null?'—':departure.distance+' m'} / 50 m</strong></div>
 <div><small>Postup po trase</small><strong>{departure.along===null?'—':departure.along.toFixed(1)+' m'} / 50 m</strong></div>
 <div><small>Rychlost</small><strong>{departure.speed===null?'—':departure.speed.toFixed(1)+' km/h'} / 9 km/h</strong></div>
 <div><small>Potvrzení GPS</small><strong>{departure.samples}/3 měření · {departure.seconds.toFixed(1)}/4 s</strong></div>
 <div><small>Nárůst vzdálenosti</small><strong>{departure.increase===null?'—':departure.increase+' m'} / 15 m</strong></div>
 <div><small>Odchylka od trasy</small><strong>{departure.crossTrack===null?'—':departure.crossTrack.toFixed(1)+' m'}</strong></div>
 <div><small>Gtfs shape</small><strong>{departure.routeReady?'Načtená':'Není použitelná'}</strong></div>
 <div><small>Poslední přepnutí</small><strong>{departure.lastSwitch??'—'}</strong></div>
 </div>
 <p className="hint">Přepnutí se provádí až po potvrzeném odjezdu z prostoru zastávky. Rychlost, postup po trase i vzdálenost musejí odpovídat. Po obnovení webu se detekce z bezpečnostních důvodů znovu inicializuje.</p>
 </section>
 <section className="stopAudit" aria-label="Audit párování identifikátorů">
 <div className="row"><h3>Audit ID zastávek</h3><span className={'status '+(['exact','normalized'].includes(stopAudit.status)?'good':stopAudit.status==='missing'?'':'bad')}>{stopAudit.status}</span></div>
 <p className="hint">{stopAudit.message}</p>
 <div className="details">
 <div><small>Živé ID</small><strong>{stopAudit.liveId}</strong></div>
 <div><small>Základ kódu</small><strong>{stopAudit.liveBase??'—'}</strong></div>
 <div><small>Gtfs ID / unikátní</small><strong>{stopAudit.stopCount} / {stopAudit.uniqueGtfsIds}</strong></div>
 <div><small>Chybějící ID / duplicitní výskyty</small><strong>{stopAudit.missingGtfsIds} / {stopAudit.duplicateGtfsIds}</strong></div>
 </div>
 <h4>Stejný identifikátor</h4>
 {stopAudit.exact.length?stopAudit.exact.map(s=><p className="auditRow" key={s.index}>{s.sequence}. {s.name} · <code>{s.id}</code></p>):<p className="hint">Žádná přesná ani normalizovaná shoda.</p>}
 <h4>Stejný základ kódu – pouze kandidáti</h4>
 {stopAudit.sameBase.length?stopAudit.sameBase.map(s=><p className="auditRow" key={s.index}>{s.sequence}. {s.name} · <code>{s.id}</code></p>):<p className="hint">Žádná shoda.</p>}
 <h4>Nejbližší k poloze vozidla</h4>
 {stopAudit.nearest.length?stopAudit.nearest.map(s=><p className="auditRow" key={s.index}>{s.sequence}. {s.name} · <code>{s.id||'bez ID'}</code> · {s.meters} m</p>):<p className="hint">Chybí souřadnice zastávek či vozidla.</p>}
 <p className="hint">Poloha slouží k diagnostice. Kandidát se automaticky nepovažuje za shodu ID.</p>
 <button className="quiet" onClick={()=>void copyAudit()}>Kopírovat anonymizovaný audit</button>
 {copyState&&<p className="hint" role="status">{copyState}</p>}
 <details><summary>Celý audit v textu</summary><pre>{report()}</pre></details>
 </section>
 <div className="stopList">{stops.map((stop,i)=><div className={'stopRow '+(position===i?'current':'')} key={i}>
 <span className="stopNum">{stop.sequence}</span><span className="stopName">{stop.name}<small>{stop.id}</small></span><span className="stopTime">{formatStopTime(stop.departure||stop.arrival)}</span>
 </div>)}</div>
 <details><summary>GTFS Lookup JSON</summary><pre>{JSON.stringify({tripId:trip.tripId,stopCount:stops.length,firstStops:stops.slice(0,3),tripFields:trip.raw&&typeof trip.raw==='object'?Object.keys(trip.raw):[],error:trip.error},null,2)}</pre></details></details></div>
 <div className="panel"><details><summary>GPS telefonu</summary><div className="row"><span className={'status '+(gpsWanted?'good':'')}>{gpsWanted?'Zapnuto':'Vypnuto'}</span></div>
 <button className="quiet" onClick={gpsWanted?stopGps:startGps}>{gpsWanted?'Vypnout GPS':'Zapnout GPS'}</button>
 {gpsError&&<p className="warn">{gpsError}</p>}
 <div className="details">
 <div><small>Poloha telefonu</small><strong>{gps?gps.lat.toFixed(6)+', '+gps.lon.toFixed(6):'—'}</strong></div>
 <div><small>Přesnost</small><strong>{gps?'±'+Math.round(gps.accuracy)+' m':'—'}</strong></div>
 <div><small>Rychlost</small><strong>{gps?.speed===null||gps?.speed===undefined?'—':(gps.speed*3.6).toFixed(1)+' km/h'}</strong></div>
 <div><small>Stáří polohy</small><strong>{gpsAge??'—'} s</strong></div>
 </div></details></div>
 <section className="panel"><details><summary>Ruční zásahy do sledování</summary><p className="warn">Pouze pro testování. Ruční výběr mění sledování; návrat na automatiku obnoví běžný režim.</p>
  <label htmlFor="debugTrip">RUČNÍ VÝBĚR TRIPU</label>
 <select id="debugTrip" value={selectedTrip} onChange={e=>setSelectedTrip(e.target.value)}>
 <option value="">Automaticky dle pořadí</option>
 {features.map((f,i)=>{const id=value(path(f,'properties.trip.gtfs.trip_id')??path(f,'properties.trip.trip_id'));return <option key={i} value={id}>{value(path(f,'properties.trip.vehicle_registration_number'))} · {id} · pořadí {value(path(f,'properties.trip.sequence_id'))}</option>;})}
 </select>
 <label htmlFor="debugStop">RUČNÍ KOREKCE ZASTÁVKY</label>
 <select id="debugStop" value={manual??''} onChange={e=>setManual(e.target.value===''?null:Number(e.target.value))}>
 <option value="">Automaticky GPS + Golemio</option>
 {stops.map((s,i)=><option key={i} value={i}>{s.sequence} · {s.name}</option>)}
 </select>
<p className="hint">Aktuální korekce: {manual===null?'Automaticky':stops[manual]?.name??'Neplatný index'} · výběr tripu: {selectedTrip||'Automaticky'}</p><button type="button" className="quiet" onClick={()=>{setSelectedTrip('');setManual(null);}}>Obnovit automatické sledování</button></details></section>
 </section>;
}
