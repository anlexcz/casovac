# CAS-05 – společný čas živé telemetrie

Vychází z CAS-04. Měřený čas je absolutní ISO s časovým pásmem, Unix sekundy či milisekundy (číslo nebo číselný řetězec). Jediný parser sdílí existující ServiceClock; explicitně chybný origin_timestamp se neobchází novějším pomocným polem. Pokud chybí, zůstávají podporovány známé alternativy Golemio; jejich skutečný původ je třeba ověřit v terénu.

- 0–90 s: čerstvé; nad 90 do 180 s: poslední známé; nad 180 s: expirované. Maximální tolerovaný posun hodin do budoucna je 10 s. Bez platného timestampu nelze potvrdit LIVE.
- Výběr aktivního vozu a core handoff upřednostňují čerstvé měření, ne plánovaný začátek či čas HTTP. Stará poloha může zůstat jako poslední známá identita/plán.
- Legacy handoff vyžaduje čerstvé individuální údaje obou tripů a dřívější kontrolu hranice/dne. Statický GTFS partner bez telemetrie není potvrzený handoff.
- Stejný nebo starší zdrojový čas nepřepisuje poslední pozorování; čas HTTP se nepoužívá místo měření.

Záměr: funkční oprava před UX redesignem, žádná změna barev či provozního významu odpočtu. Reálné snapshoty, výměny vozu, noční hraniční případy a mobilní provoz vyžadují terénní akceptaci. CAS-06 (UI stav dlouhých výpadků) následuje samostatně.
