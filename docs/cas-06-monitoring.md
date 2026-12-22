# CAS-06 + UX-03 / UX-06 – odolnost, monitoring a diagnostika

Navazuje na CAS-05. Jednotný stav vlastní polohy rozlišuje LIVE, odhad, poslední známou polohu, JŘ, nedostupnost, načítání a ruční korekci. Výpadek HTTP je samostatný stav. Při výpadku odpočet nad dosavadní zastávkou může běžet jen s jasným označením neověřené polohy či JŘ; karta nemá signalizovat potvrzený odjezd. Nemění se definice znamének JŘ. GPS nemůže založit nové párování ze starého hlášení; dříve potvrzené párování má omezenou platnost.

## Monitoring Golemio
- Jeden záznam na pokus koordinátoru po ukončení, včetně timeoutu, chyby JSON a přerušení. Cache/coalescing/odmítnutí jsou samostatné logické události, ne další HTTP pokusy. Jednotka je počet skutečně zahájených HTTP pokusů, ne počet účtovaných požadavků dle poskytovatele.
- Detail 24 hodin klouzavě, denní agregace 90 kalendářních dní (Europe/Prague). IndexedDB atomicky uloží detail i zvýší souhrn, současné taby v témže prohlížeči sdílejí data. Zpracování je asynchronní a neprovádí nové síťové dotazy.
- Min/max/průměr/percentily P50/P95/P99 z detailu; z denního souhrnu min/max/průměr. Denní agregace nezávisí na expiraci detailu.
- Endpointy a účely z allowlistu; žádné dynamické ID, hodnoty parametrů, tokeny, souřadnice ani těla odpovědí. Původní sessionStorage záznam v1 není migrován, protože jeho redakce ID ani výsledky HTTP nebyly dostatečně spolehlivé. Historie v2 začíná nasazením nové verze.
- Při nedostupném IndexedDB omezená paměťová historie a výslovná informace o neúplnosti. Zavření stránky uprostřed rozpracovaného požadavku nebo před commitnutím jeho záznamu může vést ke ztrátě tohoto záznamu. Lokální měření není globální kvóta klíče.
- Přehled v diagnostice: dnešní KPI, odezva, denní souhrny, rozpad dle účelu, filtrování detailu, lokální export a potvrzené vymazání.

## Diagnostika
Přepínač (výchozí off, uchován lokálně) pouze zpřístupňuje položky Diagnostika a RAWDEBUG v overflow. Není samostatné plovoucí tlačítko ani dlouhé podržení zastávky pro korekci mimo diagnostiku. Stávající ruční korekce zůstávají uvnitř diagnostiky. Záznam síťových událostí běží i při vypnutém debug režimu. Zpřístupnění/ukrytí menu samo o sobě nemění algoritmus.

Zatím jde o funkční základ dashboardu a nastavení; další balík přepracuje inline okolní spoje, adaptivní refresh a automatickou významnost. Vizuální sjednocení typografie a tokenů Anlex bude navazovat. Před nasazením ověřit na telefonu a reálných datech; bez produkčního merge/deploy.
