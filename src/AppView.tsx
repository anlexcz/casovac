import './settingsDisplay.css';
import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import StopNeighbourSheet from './StopNeighbourSheet';
import Diagnostics from './Diagnostics';
import StopBoard from './StopBoard';
import {formatHeadway} from './lineHeadways';
import HeadwayDetails from './HeadwayDetails.tsx';
import {chooserStop} from './chooserStops';
import {useAppController,vehicleId} from './useAppController';
import {LIVE_TICK_MS} from './liveScheduler.ts';
import {OWN_VEHICLE_RETAIN_MS} from './pollingCadence.ts';
import {neighbourStopIdentity,neighbourResultMatchesStop} from './neighbourStopIdentity';
import {onlyPreviouslySharedPeers} from './autoNeighbourNovelty.ts';
import ApiDashboard from './ApiDashboard.tsx';
import {retainedBoard} from './retainedBoard.ts';
import type {BoardSnapshot} from './retainedBoard.ts';
import type {Stop} from './tripData';

type Props=ReturnType<typeof useAppController>;
export default function AppView({trackedService,coreTracking,neighbourSettings,updateNeighbourSettings,neighbourIndex,setNeighbourIndex,autoNeighbourIndex,autoNeighbourReady,autoTargetIndex,autoPhysicalStopMap,autoTransfer,pinnedStillActive,pinnedAutoNeighbour,setPinnedAutoNeighbour,stopNeighbours,showHeadways,setShowHeadways,submitLookup,resetLookup,lookupConfirmed,plannedHeadways,plannedLiveHeadways,peerFeatures,peerSideFeatures,peerTripIds,peerPhases,peerReasons,peerLastKnown,peerDutyIds,ownHeadwayDutyId,planDate,now,peerPositionStatus,visualLine,visualOrder,visualDestination,atChainBoundary,token,setToken,rememberToken,setRememberToken,tokenVisible,setTokenVisible,settings,setSettings,query,setQuery,active,diagnostics,setDiagnostics,debugEnabled,setDebugEnabled,dataState,selectedTrip,manual,setManual,expanded,setExpanded,editing,setEditing,features,lookup,lastFetch,queryMode,lastSeen,relatedVehicle,lastHandoff,terminalCandidates,loading,pollStartedAt,cycleStats,telemetryStats,error,setError,gpsWanted,setGpsWanted,gps,gpsError,gpsAge,pos,toggleGPS,lookupLine,lookupOrder,queryKind,queryVehicle,results,lookupReady,searchingAcrossRoutes,stopNames,start,forget,chooseTrip,matches,chosen,trip,tripId,nextTrip,previousTrip,previousPartner,plannedHandoff,continuity,previousContinuity,age,nextStopId,departureDetection,remote,onboard,compatible,position,terminalWaiting,terminalRegistered,terminalName,displayedIndex,highlightedStop,highlightedRemaining,statusColor,statusDescription,chainDiagnostic,departureEvidence,remoteProgress,recorder}:Props){
 const boardScope=active&&token.trim()?JSON.stringify([active,selectedTrip,token]):'';
 const boardMemory=useRef<BoardSnapshot<Stop>|null>(null);
 const boardValid=!!boardScope&&!!tripId&&trip.tripId===tripId&&displayedIndex!==null&&!!highlightedStop;
 const fallbackBoard=boardValid?null:retainedBoard(boardMemory.current,boardScope,tripId,trip.serviceDate,now);
 useLayoutEffect(()=>{
  if(!boardScope||boardMemory.current&&boardMemory.current.scope!==boardScope||
    tripId&&boardMemory.current&&boardMemory.current.tripId!==tripId||
    trip.serviceDate&&boardMemory.current?.date&&boardMemory.current.date!==trip.serviceDate)boardMemory.current=null;
  if(boardValid&&displayedIndex!==null)boardMemory.current={scope:boardScope,tripId,date:trip.serviceDate,index:displayedIndex,stops:trip.stops,destination:trip.headsign||visualDestination,at:now};
 },[boardScope,boardValid,tripId,trip.serviceDate,trip.stops,trip.headsign,displayedIndex,visualDestination,now]);
 const [dismissedStop,setDismissedStop]=useState('');
 const [menuOpen,setMenuOpen]=useState(false);
 const menuRef=useRef<HTMLDivElement>(null);
 const menuButtonRef=useRef<HTMLButtonElement>(null);
 const settingsRef=useRef<HTMLDivElement>(null);
 const chooserRef=useRef<HTMLElement>(null);
 useEffect(()=>{if(!editing||settings)return;const previous=document.activeElement;const root=chooserRef.current;const key=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();setEditing(false);return;}if(e.key!=='Tab')return;const nodes=Array.from(root?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),a[href]')??[]);if(!nodes.length)return;const first=nodes[0],last=nodes[nodes.length-1];if(e.shiftKey&&(document.activeElement===first||!root?.contains(document.activeElement))){e.preventDefault();last.focus();}else if(!e.shiftKey&&(document.activeElement===last||!root?.contains(document.activeElement))){e.preventDefault();first.focus();}};window.addEventListener('keydown',key);return()=>{window.removeEventListener('keydown',key);if(previous instanceof HTMLElement&&previous.isConnected&&!root?.contains(previous))previous.focus();else menuButtonRef.current?.focus();};},[editing,settings,setEditing]);
 useEffect(()=>{if(!settings){setTokenVisible(false);return;}const previous=document.activeElement;settingsRef.current?.focus();const key=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();setTokenVisible(false);setSettings(false);return;}if(e.key!=='Tab')return;const nodes=Array.from(settingsRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),a[href],summary')??[]).filter(node=>node.getClientRects().length>0);if(!nodes.length)return;const first=nodes[0],last=nodes[nodes.length-1];if(e.shiftKey&&(document.activeElement===first||document.activeElement===settingsRef.current)){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}};window.addEventListener('keydown',key);return()=>{window.removeEventListener('keydown',key);if(previous instanceof HTMLElement&&previous.isConnected)previous.focus();else menuButtonRef.current?.focus();};},[settings,setSettings,setTokenVisible]);
 useEffect(()=>{if(!menuOpen)return;if(!debugEnabled){setMenuOpen(false);return;}const close=(e:KeyboardEvent)=>{if(e.key==='Escape'){setMenuOpen(false);menuButtonRef.current?.focus();}};const outside=(e:PointerEvent)=>{if(e.target instanceof Node&&!menuRef.current?.contains(e.target))setMenuOpen(false);};window.addEventListener('keydown',close);window.addEventListener('pointerdown',outside);return()=>{window.removeEventListener('keydown',close);window.removeEventListener('pointerdown',outside);};},[menuOpen,debugEnabled]);
 useEffect(()=>{if(!debugEnabled)setMenuOpen(false);},[debugEnabled]);
 const refreshAge=lastFetch===null?null:Math.max(0,now-lastFetch);
 const refreshPercent=pollStartedAt===null?0:Math.max(0,Math.min(100,(now-pollStartedAt)/LIVE_TICK_MS*100));
 const refreshState=error||refreshAge!==null&&refreshAge>OWN_VEHICLE_RETAIN_MS?'error':
  loading?'loading':refreshAge!==null&&refreshAge>LIVE_TICK_MS*2?'stale':'ok';
 const plannedReady=plannedHeadways.data.status==='ready';
 const front=plannedReady?plannedHeadways.data.ahead:null;
 const rear=plannedReady?plannedHeadways.data.behind:null;
 const frontLive=plannedReady?plannedLiveHeadways.ahead?.seconds??null:null;
 const rearLive=plannedReady?plannedLiveHeadways.behind?.seconds??null:null;
 // Mobile keyboards change the visual viewport without necessarily changing
 // 100dvh. Keep the chooser anchored to the actual visible viewport.
 const [chooserViewport,setChooserViewport]=useState<{height:number;top:number}|null>(null);
 useEffect(()=>{
  if(!editing)return;
  const viewport=window.visualViewport;
  if(!viewport)return;
  const update=()=>setChooserViewport({height:viewport.height,top:viewport.offsetTop});
  update();
  viewport.addEventListener('resize',update);
  viewport.addEventListener('scroll',update);
  return()=>{
   viewport.removeEventListener('resize',update);
   viewport.removeEventListener('scroll',update);
  };
 },[editing]);
 const sheetIndex=neighbourIndex??autoNeighbourIndex;
 const sheetStop=sheetIndex===null?null:trip.stops[sheetIndex]??null;
 const sheetKey=neighbourStopIdentity(planDate+'|'+tripId,sheetIndex,sheetStop);
 const verifiedNeighbourData=neighbourResultMatchesStop(stopNeighbours.result,
  sheetStop&&stopNeighbours.gate.selectedStopId?{...sheetStop,id:stopNeighbours.gate.selectedStopId}:sheetStop)?stopNeighbours.result:null;
 // Open only on precomputed, verified physical boarding edges. An empty
 // completed board is informative; no near-by departure is NOT a trigger
 // on an ordinary (unmarked) stop. LIVE losses never unpin an open sheet.
 // The automatic mode should not repeat peers already encountered on the
 // preceding boarding edge. Wait for a complete, stop-matched board so a
 // transient partial refresh never opens a panel that should stay closed.
 // Manual tapping bypasses this filter entirely.
 const repeatedOnly=onlyPreviouslySharedPeers(
  verifiedNeighbourData,
  autoTargetIndex===null?undefined:trip.stops[autoTargetIndex-1],
  autoPhysicalStopMap
 );
 const pinnedActive=neighbourSettings.mode!=='off'&&!!pinnedAutoNeighbour&&pinnedStillActive;
 const eligibleAuto=neighbourSettings.enabled&&neighbourSettings.mode!=='off'&&
  neighbourIndex===null&&autoNeighbourReady&&autoTargetIndex!==null&&
  sheetIndex===autoTargetIndex&&sheetStop!==null&&dismissedStop!==sheetKey&&
  (neighbourSettings.mode==='all'||(!!verifiedNeighbourData&&verifiedNeighbourData.rows.length>0&&!repeatedOnly&&(stopNeighbours.complete||verifiedNeighbourData.rows.some(row=>!!row.previousId&&row.previousScheduledSeconds!=null&&!onlyPreviouslySharedPeers({...verifiedNeighbourData,rows:[row]},trip.stops[autoTargetIndex-1],autoPhysicalStopMap)))));
 const autoOpen=neighbourSettings.mode!=='off'&&neighbourIndex===null&&dismissedStop!==sheetKey&&
  (pinnedActive||eligibleAuto);
 const sheetOpen=neighbourSettings.enabled&&!diagnostics&&!settings&&
  (neighbourIndex!==null||autoOpen);
 useEffect(()=>{
  if(!eligibleAuto||settings||diagnostics||sheetIndex===null||neighbourIndex!==null)return;
  if(pinnedActive&&!autoTransfer)return;
  setPinnedAutoNeighbour({tripId,index:sheetIndex});
 },[eligibleAuto,settings,diagnostics,sheetIndex,neighbourIndex,tripId,pinnedActive,autoTransfer,setPinnedAutoNeighbour]);
 useEffect(()=>{
  // Only verified departure beyond the target (or a changed trip) ends it;
  // a predicted display index, delayed API refresh or lost LIVE cannot.
  if(!pinnedAutoNeighbour||pinnedStillActive)return;
  setPinnedAutoNeighbour(null);
 },[pinnedAutoNeighbour,pinnedStillActive,setPinnedAutoNeighbour]);
 const closeNeighbourSheet=()=>{
  setDismissedStop(sheetKey);
  setNeighbourIndex(null);
  setPinnedAutoNeighbour(null);
 };
 const openStopSheet=(i:number)=>{
  if(!neighbourSettings.enabled||!trip.stops[i])return;
  if(sheetOpen&&sheetIndex===i){closeNeighbourSheet();return;}
  // A deliberate manual selection supersedes the previous automatic pin.
  if(pinnedAutoNeighbour)setPinnedAutoNeighbour(null);
  if(sheetOpen&&sheetIndex!==null)setDismissedStop(sheetKey);
  setNeighbourIndex(i);
 };
 return <main className="appShell">
  <header className="topbar mainHeader">
   <div className="mainBrand"><h1>ČASOVAČ<span className="dot">.</span></h1></div>
   <div className="headActions">
    <button className="headButton" type="button" onClick={()=>{resetLookup();setQuery(active?.[0]??'');setEditing(true);setError('');}} aria-label="Vybrat sledovaný spoj" title="Vybrat sledovaný spoj"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="m15 5 4 4M4 20l4.8-1 10-10a2.8 2.8 0 0 0-4-4l-10 10L4 20Z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></svg></button>
    <button className={'headButton gpsControl '+(gpsWanted&&!gpsError&&gpsAge!==null&&gpsAge<=20?'gpsActive':gpsWanted?'gpsPending':'')} onClick={toggleGPS} aria-pressed={gpsWanted} aria-label={gpsWanted?'Vypnout GPS':'Zapnout GPS'} title={gpsError||pos.status}><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M12 1v4m0 14v4M1 12h4m14 0h4"/></svg><span>GPS</span></button>
    <div className="overflowWrap" ref={menuRef}>
     <button ref={menuButtonRef} className="headButton overflowButton" type="button" aria-label="Nastavení" title="Nastavení" aria-expanded={debugEnabled?menuOpen:undefined} aria-controls={debugEnabled&&menuOpen?'mainOverflowMenu':undefined} onClick={()=>{if(debugEnabled)setMenuOpen(v=>!v);else{setMenuOpen(false);setSettings(true);}}}><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" aria-hidden="true"><path d="M9.5 3h5l.6 2.7 1.8 1 2.7-.8 2 3.5-2 2v2.2l2 2-2 3.5-2.7-.8-1.8 1-.6 2.7h-5l-.6-2.7-1.8-1-2.7.8-2-3.5 2-2v-2.2l-2-2 2-3.5 2.7.8 1.8-1z"/><circle cx="12" cy="12" r="3"/></svg></button>
     {debugEnabled&&menuOpen&&<nav id="mainOverflowMenu" className="overflowMenu settingsOverflow" aria-label="Hlavní menu">
      <button type="button" onClick={()=>{setMenuOpen(false);setSettings(true);}}><strong>Nastavení</strong><small>Vzhled, sledování a data</small></button>
      {debugEnabled&&<><div className="overflowSectionLabel">Technické nástroje</div><button type="button" onClick={()=>{setMenuOpen(false);setDiagnostics(true);}}><strong>Diagnostika</strong><small>Stav systému a statistiky API</small></button>
      <a href={import.meta.env.BASE_URL+'rawdebug/'} onClick={()=>setMenuOpen(false)}><strong>RAWDEBUG</strong><small>Surová provozní data</small></a></>}
     </nav>}
    </div>
   </div>
   {active&&<div className={'refreshTrack refreshTrack-'+refreshState}
    title="Obnova živých dat" role="progressbar" aria-label="Průběh obnovy živých dat"
    aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(refreshPercent)}>
    <span className="refreshTrackFill" style={{width:refreshPercent+'%'}}/>
   </div>}
  </header>

  {!active&&!editing&&<section className="panel searchPanel compactSearch"><button className="primary full" onClick={()=>{resetLookup();setEditing(true);}}>Vybrat sledovaný spoj</button></section>}
  {editing&&<div className="overlay chooserOverlay"
   style={chooserViewport?{height:chooserViewport.height,top:chooserViewport.top}:undefined}
   onMouseDown={e=>{if(e.target===e.currentTarget)setEditing(false);}}>
   <section ref={chooserRef} className="modal chooserModal" role="dialog" aria-modal="true" aria-label="Vybrat sledovaný spoj">
    <div className="row chooserHeading"><div><h2>Vybrat spoj</h2></div><button className="iconButton" onClick={()=>setEditing(false)} aria-label="Zavřít">✕</button></div>
    <input id="orderInput" autoFocus aria-label="Linka, pořadí nebo evidenční číslo" placeholder="Např. 7, 91/71 nebo #8266" value={query} onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){
      if(lookupConfirmed&&lookupReady&&!searchingAcrossRoutes&&results.length===1&&!results[0].ambiguous)start(results[0].line+'/'+results[0].order);
      else submitLookup();
     }}}/>
    <button className="quiet" type="button" disabled={!token.trim()||!query.trim()}
     onClick={submitLookup}>Vyhledat</button>
    <p className="chooserCaption" role="status" aria-live="polite">
     {!token.trim()?'API KLÍČ NENÍ ZADANÝ':
      !lookupConfirmed?'POTVRĎ ENTER NEBO TLAČÍTKEM VYHLEDAT':
      queryKind==='invalid'?'ZADEJ LINKU, POŘADÍ NEBO # VOZU':
      !lookupReady&&!results.length?'NAČÍTÁM DOSTUPNÁ POŘADÍ…':
      queryKind==='vehicle'?'VOZIDLO #'+queryVehicle+' · '+results.length+' VÝSLEDKŮ':
      lookupOrder?'POŘADÍ '+lookupOrder[0]+'/'+lookupOrder[1]+' · '+results.length+' VÝSLEDKŮ':
      'LINKA '+lookupLine+' · '+results.length+' POŘADÍ'}
    </p>
    <div className="chooserResults">
     {!token.trim()?<p className="hint">Pro vyhledávání je potřeba API klíč Golemio v nastavení.</p>:
      !lookupConfirmed?<p className="hint">Vyhledávání se spustí až po potvrzení, během psaní neposílá LIVE dotazy.</p>:
      queryKind==='invalid'?<p className="hint">Zadej linku, aktuální či kmenové pořadí nebo #evidenční číslo.</p>:<>
       {searchingAcrossRoutes&&<p className="hint" role="status">Dohledávám také kmenová pořadí na ostatních linkách…</p>}
       {lookup.error&&<p className="hint" role="status">{lookup.error}</p>}
       {lookupReady&&results.map(item=><button type="button" className="chooserRow" key={item.line+'/'+item.order} disabled={item.ambiguous} title={item.ambiguous?'Nejednoznačné přiřazení vozu; vyber až po ověření':undefined} onClick={()=>start(item.line+'/'+item.order)}>
        <span className="chooserId"><span>{item.line}/</span><strong>{item.order}</strong>
         {item.originRoute&&item.originRoute!==item.line&&<span className="chooserOrigin">({item.originRoute}/{item.order})</span>}
        </span><span className="chooserVehicle">{item.ambiguous?'Nejednoznačné':item.car!=='—'?'#'+item.car:'—'}</span><span className="chooserStop"><svg className="chooserStopIcon" viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><rect x="5" y="3" width="14" height="16" rx="3" fill="none" stroke="currentColor" strokeWidth="1.8"/><path d="M5 10h14M8 7h2m4 0h2M8 19l-2 3m10-3 2 3" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/></svg><span>{chooserStop(item.target,stopNames)}</span></span>
       </button>)}
       {lookupReady&&!lookup.error&&!searchingAcrossRoutes&&lookupOrder&&results.length===0&&
        <div className="chooserMissing"><strong>Pro zadání {lookupOrder[0]}/{lookupOrder[1]} nebylo nalezeno pořadí.</strong>
         <p className="hint">Hledají se i delší pořadí začínající zadanými číslicemi a kmenová pořadí napříč linkami. Bez ověření nenabízíme sledování jiné linky.</p>
        </div>}
       {lookupReady&&!lookup.error&&queryKind==='vehicle'&&!searchingAcrossRoutes&&results.length===0&&<p className="hint">Vozidlo #{queryVehicle} není v dostupných datech Golemia.</p>}
       {lookupReady&&!lookup.error&&queryKind==='route'&&results.length===0&&<p className="hint">Aktuálně nejsou dostupná žádná pořadí. Konkrétní pořadí můžeš zadat ručně.</p>}
      </>}
    </div>
   </section>
  </div>}
  {error&&<div className="alert" role="status">{error}</div>}
  {active&&<section className="panel journeyPanel compactJourney">
    <div className="compactIdentity mainIdentity" role="group" aria-label="Sledovaný spoj">
      <div className={'serviceBadge '+(visualLine.length>=3?'serviceBadgeThree':'')} aria-label={'Linka '+visualLine+', pořadí '+visualOrder}>
       <div className="routeTile">{visualLine}</div>
       <div className={'orderTile '+(visualOrder.length>=2?'orderTileTwo':'')}>{visualOrder}</div>
      </div>
      <div className="identityDetails">
       <div className="routeDirection">
        <svg viewBox="0 0 24 24" aria-hidden="true" className="identityIcon"><path d="M4 12h16m-7-7 7 7-7 7" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round"/></svg>
        <span className="identityDestination">{fallbackBoard?.destination||visualDestination||"Směr neznámý"}</span>
       </div>
       <div className="vehicleNumber">
        <svg viewBox="0 0 24 24" aria-hidden="true" className="identityIcon"><rect x="5" y="3.5" width="14" height="15" rx="3" fill="none" stroke="currentColor" strokeWidth="1.9"/><path d="M5 11h14M8 7.5h2m4 0h2M8 18.5l-2 3m10-3 2 3M9 21h6" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round"/></svg>
        <span aria-label={'Evidenční číslo '+(chosen?vehicleId(chosen):lastSeen?.vehicle??'neznámé')}>#{chosen?vehicleId(chosen):lastSeen?.vehicle??'—'}</span>{!chosen&&lastSeen?.vehicle&&<small className="identityLastKnown">Poslední známý</small>}
       </div>
       {showHeadways&&<HeadwayDetails planned={plannedHeadways.data}
        loading={plannedHeadways.loading} live={plannedLiveHeadways}
        features={peerFeatures} sideFeatures={peerSideFeatures} selected={chosen??null}
        date={planDate} now={now} tripId={tripId} peerTripIds={peerTripIds}
         ownDutyId={ownHeadwayDutyId} peerDutyIds={peerDutyIds}
        phases={peerPhases} peerStatus={peerPositionStatus}/>}

      </div>
    </div>
    <div className={'mainTracking mainTracking-'+dataState.kind}>
     <div className={'trackingState '+statusColor} title={statusDescription} aria-label={dataState.label+' · '+statusDescription}>
      <span className="statusDot" aria-hidden="true"/><span className="trackingAge">{remote.sourceAge===null?'—':Math.max(0,Math.floor(remote.sourceAge))+' s'}</span>
     </div>
     <span className={'trackingConnection '+(dataState.connection==='API dostupné'?'trackingConnectionOk':'trackingConnectionNotice')} title={dataState.connection}>
      {dataState.connection==='API dostupné'?<><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M3 9a14 14 0 0 1 18 0M6 13a9 9 0 0 1 12 0m-9 4a4 4 0 0 1 6 0"/><circle cx="12" cy="20" r="1" fill="currentColor"/></svg><span className="srOnly">API dostupné</span></>:dataState.connection==='Obnovuji data'?<span aria-label="Obnovuji data">↻</span>:dataState.connection}
     </span>
    </div>
    {boardValid?
     <StopBoard neighboursEnabled={neighbourSettings.enabled} stops={trip.stops} index={displayedIndex} tripId={tripId} remaining={highlightedRemaining} connectionMarkers={{}}
      terminalWaiting={terminalWaiting} terminalRegistered={terminalRegistered} expanded={expanded} onExpand={()=>setExpanded(v=>!v)}
      neighbourIndex={sheetOpen?sheetIndex:null} neighbourPlatformCode={stopNeighbours.gate.selectedPlatformCode||sheetStop?.platformCode||''} neighbourContent={sheetOpen?<StopNeighbourSheet open={sheetOpen}
   stopKey={sheetKey} name={sheetStop?.name??''} platformCode={stopNeighbours.gate.selectedPlatformCode||sheetStop?.platformCode||''}
   data={verifiedNeighbourData} updatedAt={verifiedNeighbourData?stopNeighbours.updatedAt:0}
   colourOrder={neighbourSettings.colourOrder} tolerance={neighbourSettings.orderToleranceSeconds}
   hysteresis={neighbourSettings.orderHysteresisSeconds}
   loading={stopNeighbours.loading||autoOpen&&!verifiedNeighbourData} error={stopNeighbours.error} onRefresh={stopNeighbours.refresh}
   liveIncomplete={stopNeighbours.liveIncomplete}
   ownLine={visualLine} ownOrder={visualOrder}
   ownVehicle={chosen?vehicleId(chosen):lastSeen?.vehicle??''}
   remainingSeconds={null}
   countdownTotalSeconds={0}
   onInteraction={()=>{}}
   onClose={closeNeighbourSheet}/>:null}
      onOpenStop={openStopSheet} animate={manual===null&&!diagnostics} neutralClock={dataState.neutralClock}
      activeLine={active[0]} visualBoundary={atChainBoundary}

      continuation={continuity.ok&&plannedHandoff&&nextTrip.tripId===plannedHandoff.next.tripId?
       {line:plannedHandoff.next.line,order:plannedHandoff.next.order,stops:nextTrip.stops}:null}
      predecessor={previousContinuity.ok&&previousPartner&&previousTrip.tripId===previousPartner.tripId?
       {line:previousPartner.line,order:previousPartner.order,stops:previousTrip.stops}:null}/>
     :fallbackBoard?<>
      <p className="hint" role="status">Poslední známý jízdní řád · poloha nepotvrzena</p>
      <StopBoard stops={fallbackBoard.stops} index={fallbackBoard.index} tripId={fallbackBoard.tripId} remaining={null} terminalWaiting={false} expanded={expanded} onExpand={()=>setExpanded(v=>!v)} onOpenStop={()=>{}} animate={false} neutralClock neighboursEnabled={false} continuation={null} predecessor={null} activeLine={active[0]} visualBoundary={false}/>
     </>:<div className="compactEmpty">
       {loading||trip.loading?'Načítání…':chosen?trip.error||'Jízdní řád nedostupný':lastSeen?
       'Poslední vůz #'+lastSeen.vehicle+' · '+(lastSeen.lastPositionAt!==null?new Date(lastSeen.lastPositionAt).toLocaleTimeString('cs-CZ',{timeZone:'Europe/Prague'}):'čas měření neznámý'):error?'Data jsou dočasně nedostupná':'Pořadí nenalezeno'}
      </div>}
    {highlightedStop&&!trip.serviceDate&&!trip.loading&&<p className="hint" role="status">{highlightedRemaining===null?'Provozní den spoje není ověřen – odpočet nedostupný.':'Provozní den spoje není ověřen – odpočet je odhad.'}</p>}
  </section>}

  {!active&&<section className="panel emptyWelcome"><h2>Připraveno ke sledování</h2><p>Vyplň linku a pořadí. Časovač potom načte živé vozidlo a jízdní řád bez stahování GTFS souborů.</p></section>}

  {debugEnabled&&diagnostics&&<div className="diagnosticVisible"><div className="diagHeading"><h2>Diagnostika</h2><button onClick={()=>setDiagnostics(false)} className="quiet">Zavřít</button></div>
   <details className="panel" open><summary>Golemio · provoz a spotřeba API</summary><ApiDashboard cycleStats={cycleStats}/></details>
   {showHeadways&&<details className="panel" aria-label="Diagnostika rozestupů spojů"><summary>Výběr sousedních spojů</summary>
    <h3>Výběr sousedních spojů</h3>
    <p className="hint">Rozhoduje plánovaný jízdní řád a společný úsek. Diagnostika zobrazuje pouze kandidáty s dostupnou čerstvou telemetrií.</p>
    <p className="hint">PID plán: {plannedHeadways.loading?'Načítám':plannedHeadways.data.reason} · před: {front?.tripId??'—'} · za: {rear?.tripId??'—'}</p>
    <p className="hint">Skutečný odstup: před {frontLive===null?'nedostupný':formatHeadway(frontLive)} · za {rearLive===null?'nedostupný':formatHeadway(rearLive)}. Přeškrtnuté kolečko značí neověřený odhad podle PID GTFS a tvého potvrzeného zpoždění; signál znamená ověřené LIVE souseda.</p>
    <p className="hint">Zdroj LIVE před: {peerPositionStatus.ahead==='existing'?'společný snapshot linky':peerPositionStatus.ahead==='direct'?'přímý dotaz podle trip ID':peerPositionStatus.ahead==='none'?'bez plánovaného souseda':'nenalezeno'} · za: {peerPositionStatus.behind==='existing'?'společný snapshot linky':peerPositionStatus.behind==='direct'?'přímý dotaz podle trip ID':peerPositionStatus.behind==='none'?'bez plánovaného souseda':'nenalezeno'}.</p>
    <p className="hint">Výběr před/za: pouze PID GTFS na společné trase, včetně ověřených návazností block_id. LIVE se přiřazuje výhradně přes přesné trip ID, bez procházení ostatních vozidel.</p>
   </details>}
   <Diagnostics telemetryStats={telemetryStats} trackedService={trackedService} coreTracking={coreTracking} active={active} features={features} chosen={chosen??null} trip={trip} gps={gps} gpsError={gpsError} gpsWanted={gpsWanted} gpsAge={gpsAge} age={age} lastFetch={lastFetch} error={error} matchingCount={matches.length} position={position} positionState={pos.status} vehicleDistance={pos.vehicleDistance} manual={manual} setManual={setManual} selectedTrip={selectedTrip} setSelectedTrip={chooseTrip} startGps={()=>setGpsWanted(true)} stopGps={()=>setGpsWanted(false)} nextStopId={nextStopId} departure={departureDetection} remote={remote} onboard={compatible} onboardDecision={onboard} terminalWaiting={terminalWaiting} terminalName={terminalName} queryMode={queryMode} terminalCandidates={terminalCandidates} remoteProgress={remoteProgress} lastSeen={lastSeen} relatedVehicle={relatedVehicle} chainDiagnostic={chainDiagnostic} lastHandoff={lastHandoff} plannedHandoff={plannedHandoff?.next??null} handoffContinuity={continuity.reason} handoffDeparture={departureEvidence.reason} recorder={recorder} neighbourGate={stopNeighbours.gate} probeNeighbourBoard={stopNeighbours.probeDepartureBoard}
   peerPositionStatus={peerPositionStatus} peerPhases={peerPhases}
   peerReasons={peerReasons} peerLastKnown={peerLastKnown}/>
  </div>}

  {settings&&<div className="overlay" onMouseDown={e=>{if(e.target===e.currentTarget){setTokenVisible(false);setSettings(false);}}}>
   <div ref={settingsRef} tabIndex={-1} className="modal settingsModal" role="dialog" aria-modal="true" aria-label="Nastavení">
    <div className="row settingsHeading"><h2>Nastavení</h2><button className="iconButton" onClick={()=>{setTokenVisible(false);setSettings(false);}} aria-label="Zavřít">✕</button></div>
    <section className="settingsGroup settingsDisplay" aria-label="Vzhled a zobrazení"><h3 className="settingsSectionHeading">Vzhled a zobrazení</h3>
    <label className="settingsToggle"><span><strong>Rozestupy spojů</strong><small>Odstup spojů na společné trase, pokud jsou dostupná spolehlivá data.</small></span><input type="checkbox" role="switch" checked={showHeadways} onChange={e=>setShowHeadways(e.target.checked)}/></label>
    <label className="settingsToggle"><span><strong>Barevné hodnocení pořadí</strong><small>Zvýrazní pravděpodobné změny pořadí. Nemění výběr ani řazení.</small></span><input type="checkbox" role="switch" checked={neighbourSettings.colourOrder} onChange={e=>updateNeighbourSettings({colourOrder:e.target.checked})}/></label>
    </section>
    <section className="settingsGroup" aria-label="Sledování"><h3 className="settingsSectionHeading">Sledování</h3>
    <label className="settingsToggle"><span><strong>Okolní spoje</strong><small>Zobrazovat spoje na stejné nástupní hraně v rozmezí ±2 minut od očekávaného průjezdu.</small></span><input type="checkbox" role="switch" checked={neighbourSettings.enabled} onChange={e=>updateNeighbourSettings({enabled:e.target.checked})}/></label>
    <fieldset className="settingsModes" disabled={!neighbourSettings.enabled}>
     <legend>Automatické rozbalení</legend>
     {([{mode:'off',title:'Pouze ručně',description:'Seznam otevřeš klepnutím na zastávku.'},{mode:'important',title:'Významné zastávky',description:'Automaticky při očekávaném novém setkání s jiným spojem.'},{mode:'all',title:'Všechny sdílené zastávky',description:'Automaticky na sdílených nástupních hranách.'}] as const).map(option=><label className="settingsToggle" key={option.mode}><span><strong>{option.title}</strong><small>{option.description}</small></span><input type="radio" name="neighbourAutoMode" checked={neighbourSettings.mode===option.mode} onChange={()=>updateNeighbourSettings({mode:option.mode})}/></label>)}
    </fieldset>
    {!neighbourSettings.enabled&&<p className="hint">Režim rozbalování zůstane uložený a použije se po opětovném zapnutí okolních spojů.</p>}
    <p className="hint">Automatické rozbalení závisí na dostupných datech a potvrzeném postupu spoje.</p>
    </section>
    <section className="settingsGroup" aria-label="Data a úložiště"><h3 className="settingsSectionHeading">Data a úložiště</h3>
    <div className="row"><label htmlFor="token">Golemio API klíč</label><span className="status">{token.trim()?'Zadán · platnost neověřena':'Nezadán'}</span></div>
    <div className="search"><input id="token" type={tokenVisible?'text':'password'} value={token} onChange={e=>setToken(e.target.value)} autoComplete="off" spellCheck={false} placeholder="X-Access-Token"/><button type="button" aria-pressed={tokenVisible} onClick={()=>setTokenVisible(v=>!v)}>{tokenVisible?'Skrýt':'Ukázat'}</button></div>
    <label className="settingsToggle"><span><strong>Zapamatovat API klíč</strong><small>Uložit nešifrovaně v tomto prohlížeči. Klíč mohou číst skripty stránky a některá rozšíření.</small></span><input type="checkbox" role="switch" checked={rememberToken} onChange={e=>setRememberToken(e.target.checked)}/></label>
    <button type="button" className="quiet full" disabled={!token} onClick={()=>{if(window.confirm('Zapomenout API klíč a ukončit aktuální sledování? Pro další živé sledování jej bude potřeba znovu zadat.')){setTokenVisible(false);forget();}}}>Zapomenout API klíč</button>
    <details className="settingsStorageInfo"><summary>Lokální data</summary><p className="hint">Uživatelské preference zůstávají v tomto prohlížeči. Síťová diagnostika uchovává detailní historii 24 hodin a denní souhrny 90 dní. Sběr probíhá i při vypnutém debug režimu.</p><p className="hint">Podrobnosti, export a mazání síťové historie jsou dostupné v diagnostice. Data se nesynchronizují mezi zařízeními.</p></details>
    </section>
    <section className="settingsGroup" aria-label="Pokročilé"><h3 className="settingsSectionHeading">Pokročilé</h3>
    <label className="settingsToggle"><span><strong>Režim diagnostiky</strong><small>Zpřístupní diagnostiku a RAWDEBUG pod ozubeným kolem.</small></span><input type="checkbox" role="switch" checked={debugEnabled} onChange={e=>{const enabled=e.target.checked;if(!enabled){const corrected=manual!==null||!!selectedTrip;const recording=recorder.session?.state==='recording';if((corrected||recording)&&!window.confirm('Vypnutím diagnostiky ukončíš aktivní ruční korekci a případný probíhající diagnostický záznam. Pokračovat?'))return;if(corrected){chooseTrip('');setManual(null);}if(recording)recorder.stop();setDiagnostics(false);}setDebugEnabled(enabled);}}/></label>
    <p className="hint">Nemění sledování spojů, intervaly aktualizací ani sběr síťových statistik. Ruční korekce a exporty jsou dostupné v diagnostice.</p>
    </section>
    <section className="settingsGroup" aria-label="O aplikaci"><h3 className="settingsSectionHeading">O aplikaci</h3>
    <p className="hint">Časovač · sledování spojů PID. Jízdní řády GTFS a provozní údaje Golemio.</p>
    </section>
    <button className="primary full" onClick={()=>{setTokenVisible(false);setSettings(false);}}>Hotovo</button>
   </div>
  </div>}
 </main>;
}
