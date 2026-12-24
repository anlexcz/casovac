# CAS-13i – acceptance
CAS-13h CI passed (51616997027). Integration review added shared-store writes from exact peer and neighbour producers, with captured generation guards and token-scoped peer anchors.
## Economics (theoretical, not measured)
Own route: 180 requests/hour at 20s versus 450/hour at 8s, before cache, retries or skipped cycles. Each additional continuously requested route at 8s can add 450/hour; 16s 225/hour; 32s 112.5/hour; 64s 56.25/hour. Static GTFS reads are not Golemio HTTP. Actual request totals depend on overlap, cache, fallback and transport limits.
## Outstanding gates
- Verify final CI and authenticated 15-minute comparison against production, including actual HTTP counts by source, 429, P95, cycle overruns, peer availability and origin ages.
- Shared scheduler currently triggers neighbour effects asynchronously; it does not await or globally budget their requests. Exact peer jobs may extend the cycle; line and trip requests are not universally interchangeable. Legacy caches remain.
- Verify no stale cross-token legacy cache reuse, no repeated warmup cancellation, and stable peer identity across handoffs.
- Verify mobile row motion, reduced motion and panel opening/closing.
- No authenticated benchmark or browser runtime test performed in this review. Do not merge/deploy until these gates are addressed or explicitly accepted.
