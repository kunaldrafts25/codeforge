# Test-only identity admission experiment

Actual unchanged baseline: [run 51119735161](https://github.com/kunaldrafts25/codeforge/actions/runs/51119735161) measured 20 shared-peer users receiving 100/120 reads (20 throttled), 100 shared-peer users receiving 100/300 reads (all status and standings requests throttled), and 20 distinct-peer users receiving 120/120 reads. Sequential Fastify injection, real disposable PostgreSQL; no network/load or student testing.

This experiment is **not a production policy, deployable configuration or shared-store qualification**. Ordinary buildApp() callers remain unchanged even if an environment variable is set. Only explicit buildApp({natFixtureExperiment:true}) with NODE_ENV=test, disposable fixture opt-ins, disabled judge and fresh loopback random database naming guard can construct the alternate admission observer. The existing wrapper provisions and checks actual fresh migrated PostgreSQL before app construction and removes it on exit; it refuses a remote Docker context. The production server never passes the option. No live credentials or customer data.

Experimental admission on exactly three GET contest route templates:

1. Add a coarse per-transport-peer 1000/minute budget *before* JWT verification or DB; no forwarding header trust. Other routes retain unchanged baseline.
2. Cryptographically check signed access cookie, UUID actor/session, short-lived issued/expiry claims. The claimed actor is a **deny-only** key for a tentative 120/minute budget. Unknown/invalid cookies cannot obtain a bypass; they continue through the unchanged IP quota and normal auth.
3. Use the existing auth plugin's DB lookup and user ban/revocation/expiry checks. Only successful matching actor identity gets per-account, per-group budget (detail30, status60, standings12 per minute) and permission to skip the original IP100 quota for this narrow verified read. These numbers are hypotheses for the disposable fixture, not calibrated production settings.
4. Discard the early request user and require the ordinary fresh auth plugin again. If that second lookup does not establish the same actor, fail 401 before handlers. Keep all original route authorization and CSRF, mutation, auth and queue policies.
5. Bounded process-local HMAC keyed buckets, 4096 maximum, TTL with monotonic clock, synchronous check and consume. Capacity/error fails closed with 503; no raw IP, cookies, or account IDs in aggregate output. This is not an external/shared atomic store and does not claim distributed correctness. Repeated DB verification costs up to four session/user queries per admitted read instead of two; tentative and coarse budgets limit early invalid/revoked abuse but still allow expensive valid traffic. Actual concurrent request/DB latency and storage-fault experiments are still needed.

Run only `CODEFORGE_NAT_FIXTURE=1 CODEFORGE_NAT_EXPERIMENT=1 bash scripts/verify-identity-nat.sh`. The test measures 20/100 same-peer and distinct control with actual DB sessions; expected 120/120, 300/300, 120/120, respectively. A noisy identity uses a second session and two peers: expected 25 more accepted detail reads, 80 group denials, 45 tentative denials, and an unrelated verified status succeeds. Anonymous invalid cookies with spoofed X-Forwarded-For hit existing IP100; a separate anonymous cohort must also reach coarse denial at attempt1001. Real revoked, expired, banned and invalid sessions denied, no missing-CSRF withdrawal or judge mutation. These are **expected fixture assertions** until the experiment run completes. A green normal suite and synthetic fixture cannot clear the historical security block, establish real campus-scale fairness or authorize numeric production quota changes.

Next separate gate: implement approved shared atomic TTL budgets in an isolated real Redis/store fixture with fail-closed outage, partial-write/clock/restart and multi-instance tests; measure real concurrent mixed traffic, DB cost and p95, verify trust proxy deployment boundaries and CSRF/role/queue regressions. Do not ship until these results and release/security clearance exist.

## Actual fixture receipt — 22 December 2026

Exact candidate `6271bd85524f20036e4b662b2e143c5722fc9b1f`, [public test-only run 51120968374](https://github.com/kunaldrafts25/codeforge/actions/runs/51120968374): all five jobs green (lint, typecheck, test, build, and NAT experiment job 157866174865). Eleven migrations applied on fresh disposable PostgreSQL, fixture typechecked, no practice job or runtime and temporary container removed.

| Cohort | Attempts | HTTP 200 | HTTP 429 | Per-account accepts | Actual accepted detail/status/standings | Sequential fixture elapsed |
| --- | ---: | ---: | ---: | --- | --- | ---: |
| 20 shared peer | 120 | 120 | 0 | 6 each | 40/40/40 | 793ms |
| 100 shared peer | 300 | 300 | 0 | 3 each | 100/100/100 | 1802ms |
| 20 distinct peers | 120 | 120 | 0 | 6 each | 40/40/40 | 704ms |

Verified-shadow deltas were 120, 300 and 120 respectively. Noisy actor: 150 attempts across two sessions and two peers, 25 accepted, 80 group denials, 45 tentative denials; legitimate neighbor accepted. Invalid signed-cookie spoof attempt did not bypass anonymous IP100; separate 1001-attempt anonymous peer produced 900 ordinary throttles and one coarse throttle following first 100 unauthorized requests. Revoked, expired, banned and invalid sessions denied, missing CSRF denied, no participant or queue mutation. Actual fixture guard rejected production environment.

Compare baseline run 51119735161: 100/120, 100/300 and 120/120 accepted. This is a real controlled result, not production fairness or p95. The full experiment performs two fresh DB auth lookups per admitted read (up to four session/user queries versus two), and elapsed time includes different numbers of successful responses. There is no meaningful equal-work performance comparison, no network/concurrent/load test, no shared-store test, no deployment or security clearance. Main release remains separately blocked.
