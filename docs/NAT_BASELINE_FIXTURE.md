# Synthetic shared-peer HTTP baseline

This opt-in fixture measures the **existing** global IP cap, unchanged at 100/minute. It does not enforce the optional identity observer or qualify campus-scale production fairness.

Run only in a disposable Docker environment: `CODEFORGE_NAT_FIXTURE=1 bash scripts/verify-identity-nat.sh`. The wrapper starts only the pinned PostgreSQL service from the existing Phase 2 Compose definition under a fresh random project name; loopback port and random database name are checked before application imports or writes. All 11 migrations must apply; no worker, runtime, seed content, real database, email or network application listener is started. The fixture creates 100 synthetic accounts with real persisted sessions and signs access cookies using newly generated fixture secrets. The application logger is disabled in this harness only. The wrapper removes its unique PostgreSQL container and ephemeral database on exit.

Sequential Fastify injection exercises actual auth middleware, DB queries, contest detail, own-submission status, and standings endpoints. A cohort has a single fixed documentation-only synthetic peer address; distinct-peer control uses 20 different addresses. Each attempt uses the actual unchanged global rate limiter, no forwarding-header trust, quota bypass, backoff or clock simulation. The fixture rejects elapsed cohort windows >=55 seconds rather than assuming a single limiter interval. Expected assertions (not measured results until CI runs):

| Cohort | Attempts | Expected HTTP 200 | Expected HTTP 429 |
| --- | ---: | ---: | ---: |
| 20 same peer, six round-robin reads/account | 120 | 100 | 20 |
| 100 same peer, three round-robin reads/account | 300 | 100 | 200 |
| 20 distinct peers, six reads/account | 120 | 120 | 0 |

Accepted reads are validated as registered synthetic contest detail, empty own submissions or computed standings with 100 participants. Every 429 must identify HTTP throttling and supply bounded Retry-After; no retry. Aggregate counts by route, min/max accepted per account, elapsed time and verified-shadow delta are emitted, not identifiers, tokens, bodies or IPs. Four real auth negatives (revoked, expired, banned and invalid) must receive 401 on protected status read; missing CSRF must receive 403 with no participant or queue mutation. Shadow observation must exclude early throttles, reject invalid actor identity allocation and remain non-enforcing.

This is actual in-process API plus disposable PostgreSQL, not network load, concurrent load, student testing, judge capacity, shared-store fault qualification or a remediation. Shared-peer exhaustion before authenticated per-account observation is the measurable risk. Identity-aware admission, shared-store atomicity and bounded abuse policy remain future reviewed stages. The separate historical security scanner and release block remain independent, even if this test-only lane passes.
