# CAS-13a — audit živých dat

24. 12. 2026

## Zjištění
- Own vehicle: 20 s, line snapshot TTL 12 s, fallback global scan 60 s.
- Planned peers: minute bucket, exact trip requests TTL 60 s; lower priority may be preempted. Existing line data can suppress exact fetch. Multiple copies of observations require deduplication by verified identity and timestamp.
- Neighbours: 15/30/60 s, three-stop prefetch, independent board/platform/vehicle caches.
- GolemioCoordinator: one active HTTP, 500 ms spacing, 8 s attempt timeout, priority preemption, retry, Retry-After, exact URL/token cache and Web Locks. Preserve transport safeguards.
- VehicleObservationStore: 450 records, date/trip identity, monotonic origin timestamps, 90/180 s quality. Preserve freshness independent of HTTP cadence.

## API evidence
2025 documentation: https://api.golemio.cz/docs/openapi/ ; https://operator-ict.gitlab.io/golemio/code/modules/vehicle-positions/classes/output_gateway_models_vehiclepositionstripsmodel.vehiclepositionstripsmodel.html . routeShortName is scalar; multi-route filtering unverified. updatedSince exists but semantics and completeness require authenticated experiment. Published general default 20 requests/s and max 10000 records are not proof of actual token quota. No live token or payload benchmark available in this audit.

## Migration contract
- One logical 8-second clock; demand periods 8/16/32/64 s, not a claim of one HTTP per cycle. Keep existing rate safeguards and bounded queue. No overlapping batches or catch-up burst; defer optional work when overloaded.
- Merge same-line demand and satisfy exact trip consumers from verified complete compatible line responses. Do not infer absence from partial responses; exact fallback only when needed. No assumed multi-line API filter.
- Shared token-scoped cache, original timestamps, verified service day and trip identity; retain on missing/failed responses, reject older observations, clear on scope changes. Retention independent of polling frequency.
- Own and peers and open panel 8 s; nearest significant stop 16 s; next 2–3 32 s; fourth–sixth 64 s; GTFS candidate prefetch, manual opening raises priority and displays cache immediately.
- Static GTFS and departure boards are distinct from position data. Preserve platform resolution, chain continuity, ±120 s predicted encounter selection, automatic open/close semantics. Do not mark missing as passed.
- Shared cycle indicator and diagnostics: logical cycle, real HTTP, cache, queue, incomplete coverage, origin age. Measure bytes when browser exposes them, otherwise unknown.
- Animate neighbour insertion/removal/reorder; no animation on numeric refresh; reduced motion respected.

## Stages
13b scheduler + deterministic tests; 13c shared store; 13d own; 13e peers; 13f neighbours; 13g diagnostics/UI; 13h animations; 13i integration and deployment. No runtime change in 13a. Exact cause of observed peer outage not proven. Authenticated API measurements remain acceptance work before enabling new cadence.
