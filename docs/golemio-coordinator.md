# Golemio request coordination (CAS-03)

All production Golemio JSON GET requests, including fallback GTFS trip and
stoptime details, pass through `src/golemioClient.ts`. Static PID shards are
a different data source and retain their own cache and fetch path.

## Scheduling

- **High:** selected vehicle position and exact-known-vehicle fallback.
- **Medium:** requested trip timetable, interactive selection, duty/line
  continuity and visible nearby services.
- **Low:** speculative stop/vehicle warmup, neighbouring trip details,
  block discovery and explicit RAW diagnostic probes.
- One active request per page/tab, at least 500 ms between HTTP starts
  (including retry and preemption). Priority is evaluated at execution time.
- Higher priority interrupts an active lower-priority request through
  AbortController; the interrupted request is requeued once if still needed.
  A second interruption rejects it rather than repeatedly wasting API calls.
- 8 s maximum per HTTP attempt, including JSON body decoding. Entire caller
  deadline: high 24 s, medium 35 s, low 45 s. A queue of 128 distinct jobs is
  bounded; higher-priority callers can evict lower-priority queued work.
- One retry for network errors, timeout and 500/502/503/504 responses, with
  jittered delay. Retry delay does not occupy the active HTTP slot. No retry
  for 401/403/404 or malformed JSON.
- 429 sets a shared per-tab cooldown. Honor Retry-After (seconds or HTTP-date),
  use 90 s default if absent, never shorten a long server cooldown. New/queued
  uncached calls receive a limit error, not another HTTP attempt.
- Canonical URL + token identify one flight; query keys are sorted without
  changing repeated-key order. Subscriber priority is promoted dynamically;
  each caller can cancel or expire independently. HTTP is canceled when the
  last subscriber leaves. Only successful, still-relevant responses enter
  the bounded cache. Cache TTL is individual to the requesting caller.
- Changing active line/order, trip, visible stop or relevant effect scope
  cancels obsolete subscribers. The own-vehicle poll refreshes on browser
  network reconnection as well as its normal cadence.

## Validation / limits

`tests/golemioClient.test.mjs` uses synthetic responses, fake stalled fetches
and abort signals. It does not issue real Golemio requests or require a token.
The same module is compiled into both the main and RAW pages; each document
has its own singleton. Rate budgets are not coordinated across separate tabs,
devices or other API clients using the same token; 429 is respected within
the current document. Browser suspension can delay JavaScript timers.

Remaining live validation: normal tracking, changing the monitored order,
opening the neighbour board, toggling airplane mode/reconnecting, and a
real server rate-limit response if one naturally occurs. Do not deliberately
exhaust the real API quota. The separate CAS-05/CAS-06 issues cover interpreting
telemetry freshness and UI behaviour during a prolonged outage.
