# CAS-04 · Plánové řetězení změn linky

Časovač neudržuje pevný seznam dvojic linek. Rozhoduje vždy konkrétní trip, jeho provozní den, aktuální verze PID GTFS a block_id.

- Denní block index je autoritativní: přímý soused musí být ve stejném bloku, jednoznačně časově seřazený a musí sdílet ověřenou přechodovou zastávku v přípustném časovém rozmezí. Mezilehlý trip se nesmí přeskočit. Běžné pokračování na stejné lince se jako změna linky nezobrazuje.
- Pokud denní index existuje a návaznost nepotvrdí (nebo jsou jeho data nekonzistentní), stará dvojice ani online fallback ji nesmí obnovit.
- Je-li statický index skutečně nedostupný, online fallback zkoumá kandidáty stejného bloku na obou koncových zastávkách pro dané datum, včetně spojů stejné linky. Neúplný, oříznutý nebo nejednoznačný výsledek se odmítne. Jde pouze o sousední známé tripy, nikoli důkaz úplnosti celého denního bloku.
- Předchozí a následující změna linky se ověřují nezávisle. Model zastávek drží kontext obou sousedů, každou společnou hranu reprezentuje jednou a zachovává vlastní JŘ časy i lokální indexy aktivního tripu. Opakované průjezdy jinými zastávkami nemizí.
- LIVE pořadí se nesmí přenést z předchozího či neověřeného tripu. Kandidát následujícího tripu musí odpovídat přesné lince, trip_id a datovanému plánovému začátku. Neznámé pořadí zůstane neznámé.

Plánové řetězení není totožné s potvrzením fyzického vozu. Výsledek online fallbacku nelze považovat za úplný oběh a čerstvě stažený snapshot sám o sobě nedokazuje čerstvost jednotlivých LIVE měření. Telemetrie a potvrzení skutečného handoffu mají vlastní navazující auditní kroky.

Regresní testy: `tests/chainBoardBothSides.test.mjs`, mj. 5 → 6 → 5 v modelovém GTFS, oddělené bloky 9 a 10 po skončení výluky, libovolné další linky, běžný obrat, mezilehlý trip, opakované zastávky, provozní časy nad 24:00, změna dne, chybějící či nekonzistentní data a přesná datovaná identita LIVE kandidáta. Příklady jsou syntetické, nenahrazují provozní zkoušku s aktuálním feedem.
