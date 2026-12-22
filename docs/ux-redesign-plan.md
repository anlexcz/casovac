# Časovač – navazující UX redesign (schválený směr v1.1)

Pracovní implementační mapa, ne tvrzení o hotových funkcích. Zachovat sledování, GTFS-first identitu a pevný jízdní řád, znaménka odpočtu a ověřené rozestupy. CAS-05 a pracovní balík CAS-06 + monitoring / debug menu jsou implementovány ve větvích; dále inline okolní spoje. Detaily a akceptace v cas-06-monitoring.md. Pracovat ve vrstvách nad CAS-04/05, bez nasazení do produkce před akceptací.

## Anlex design
Zdroj vizuálních tokenů: TramStats assets/app.css. Barlow pro UI/data, Bebas Neue pro značku a výrazné číslo linky; tabulární číslice. #FF3636 primární, #28C7C7 sekundární; #222428 pozadí, #1A1C20 surface, #393C43 linky, #A5ABB5 ztišený text. Funkční role #47BE7E, #F2C94C, #DF7676, #FF5C5C. Jednotná typografie, 4px spacing scale, kompaktní ploché řádky, 44px dotykové cíle. Přizpůsobit radius/kontrast pracovnímu účelu Časovače; nelpět na detailech před funkční verzí. Nepřidávat externí požadavky na fonty během jízdy, pokud lze využít licencovanou self-host variantu.

## Pořadí realizace
1. Síťová evidence: opravit redakci ID, využít CAS-03 koordinátor, IndexedDB detail 24 h a agregace 90 dní. Rozlišit skutečné HTTP, cache, sloučení, chyby a účel; lokální spotřeba není globální kvóta. Měření i s vypnutou diagnostikou.
2. Okolní spoje: inline pod zastávkou, max. jedna otevřená, vlastní spoj jako reference. Predikovaný rozdíl ±120 s včetně hranic, zpoždění obou spojů, řazení podle predikce. Tram/bus/trolley jen přes ověřené fyzické nástupiště. Stavové řádky: načítání/obnova/neúplnost/chyba/ověřené prázdno, zachovat již dostupná data. Explicitně LIVE 0–90 s, poslední 90–180 s, následně JŘ.
3. Automatika: off/významné/všechny sdílené; významné = nové relevantní setkání, ne každá zastávka společného úseku. Prefetch až tři zastávky přes koordinátor; otevřít cca 20–30 s před příjezdem do předchozí zastávky, adaptovat krátké úseky, zavřít až po potvrzeném projetí místa setkání. Adaptivní obnova otevřeného přehledu 60/30/15 s podle času do příjezdu, sdílená cache. Ruční otevření vždy dostupné.
4. Diagnostika: dashboard Golemio a historie, identita, řetězení, GTFS, čas/poloha, cache, chyby, export bez přístupových údajů. Ruční korekce pouze debug; konkrétní ovládání zůstává otevřené. Přepínač v nastavení řídí viditelnost položky Diagnostika v overflow, nikoli sběr či algoritmy.
5. Nastavení: mobilní tematické sekce, odstranit duplicitní a mrtvé volby až po inventuře; audit v diagnostice. Hlavní obrazovka: identita, čitelné stavy, odpočet a kompaktní jízdní řád. Vizuální úpravy po funkčním zapojení, bez samostatného schvalování každého detailu.
6. Regrese: 320/360/390/430 px, dlouhé názvy a čísla, konečné, 24+ časy, výpadek, plán bez LIVE, reduced motion; ověřit lokální API spotřebu a mobilní provoz při bezpečném odstavení.

Otevřeno: přesná realizace ruční korekce; ověření globální Golemio kvóty; technická přednost ručního otevření při souběhu s automatikou. Terénní ověření je povinné před produkčním nasazením.
