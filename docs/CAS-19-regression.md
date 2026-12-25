# CAS-19 – provozní akceptace

Větev cas-19a-trip-continuity, PR #130. Automatické testy nenahrazují jízdu s reálnou telemetrií.

| Scénář | Očekávaný výsledek | Stav |
|---|---|---|
| Dlouhý mezizastávkový úsek / kolona | Potvrzený trip zůstává, čas měření se neobnovuje uměle | Čeká na provoz |
| Výpadek telemetrie při funkčním HTTP | Stavová tečka stárne, trip zůstává | Čeká na provoz |
| Výpadek internetu | Po třech neúspěšných primárních cyklech červená, bez skoku na připravený trip | Čeká na provoz |
| Obnovení internetu | Platná odpověď obnoví komunikaci, čerstvost podle origin timestamp | Čeká na provoz |
| Skutečná změna tripu | Přepnutí až po jednoznačném novějším důkazu | Čeká na provoz |
| Řetězení 5/6 nebo 9/10 | Ověřená návaznost, bez předčasného přepnutí | Čeká na provoz |
| Pozadí a návrat | Bez falešné čerstvosti; nové požadavky po návratu | Čeká na provoz |
| HTTP 404 okolního výkonu | Opakování nejdříve po 60 s; vlastní vůz nedotčen | Čeká na provoz |

## CAS-15
Pro každý build zaznamenat alespoň 15 minut srovnatelného sledování, stejné nastavení okolních spojů, GPS a rozestupů. Zaznamenat build, skutečné HTTP intervaly podle zdroje, HTTP za hodinu v popředí, 404/429, cache a coalesced, čas pozadí, kvalitu telemetrie a rozhodnutí. Exportovat síťový JSON i testovací záznam. Porovnat skutečné hodnoty, nikoli nominální osmivteřinový cyklus. Bez srovnatelného vzorku nelze potvrdit úsporu.

## Akceptace
CI musí projít. Provozní výsledky doložit exporty; neoznačovat neprovedené scénáře jako úspěšné. Android/Wear OS mimo rozsah.
