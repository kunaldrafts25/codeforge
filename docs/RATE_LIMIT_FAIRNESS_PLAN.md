# Campus rate-limit fairness: staged qualification

## Stage 1: observability (no admission changes)

The exact existing HTTP boundary remains IP-keyed, 100 requests/minute,
with the existing route-specific limits, account locks, cookie/session
authentication, CSRF checks, and transactional contest job caps (3 active
per user, 1000 global). No quota, hook order, trust-proxy, storage or
fail-open/fail-closed behavior is changed here.

The `@fastify/rate-limit` onExceeded callback marks an actual HTTP throttle
without retaining its IP/key. Domain `JUDGE_CAPACITY` and `ACCOUNT_LOCKED`
remain distinct; existing HTTP status and error body/code are unchanged.
An additive `X-CodeForge-Rate-Limit-Source` response header on 429 is one of
`http-rate-limit`, `judge-capacity`, `account-locked`, or `other`.
Existing Retry-After/rate headers and this additive source are exposed to
the already allowed credentialed Web/Admin CORS origins; origin policy and
CSRF are unchanged.

The in-process `app.rateTelemetrySnapshot()` diagnostic is not a public
endpoint, logging sink, user profile or rate enforcement store. It returns
completed response counts keyed by server-registered HTTP method/route
template, exact status counts, overflow count and 429-source counts.
There are at most 256 registered buckets plus one unmatched/untracked bucket,
32 distinct status codes per bucket, and saturating counters. Snapshots are
copies. Request URL/path parameter, IP, user, email, headers, credentials and
body are not accessed or retained by this telemetry. A transient weak
request marker carries only the 429 source and is removed when recorded.
Counters are local to one process and reset on restart; there is no persistent
or shared store, automatic export, raw-identifier log or paid resource.
Existing application logging behavior is separate and not changed by this
stage.

The focused tests cover actual legacy 100/minute HTTP and route-specific
login throttles, compatibility of the existing 429 error code, additive
trusted CORS headers, template-only recording, bucket bounds and separation
of domain and HTTP throttles. Source-bound pure classification/bounds were
checked; full app tests and TypeScript verification require the approved
qualification environment.

## Why review fairness before campus launch

A campus or reverse proxy can put many authenticated students behind one IP.
The current contest interface polls submission state every 1.5 seconds
during a pending job (about 40 requests/minute per active contestant) and
standings every 15 seconds (about four/minute). Three simultaneously
polling contestants can exhaust the shared HTTP window even when each is
within their own transactional judge quota. The actual 1000-job worker
capacity fixture is not a measurement of public HTTP capacity.

The next changes require separate implementation review and measured
qualification; they are **not enabled** by this stage.

1. **Baseline and trusted network topology.** Observe completed status,
   route and throttle source counts under fixed same-IP synthetic cohorts
   at 20 and 100 contestants, with controlled higher cohorts only if the
   measured environment can support them. Record success/legitimate
   throttles/abuse rejections, API p50/p95/p99, database latency/CPU and judge
   queue latency separately. Default trusted-proxy behavior remains false;
   only configure explicit owner-verified proxy CIDRs/topology, never trust
   arbitrary forwarded headers or assume hosting configuration. A coarse
   ingress/IP layer must remain before authentication to protect parsing
   and database access. Canonicalize the actual trusted IP/network prefix.
2. **Identity and route groups, shadow first.** The existing auth plugin
   validates the signed access cookie and fresh database session/user in
   a preHandler. A later authenticated limiter must run strictly after
   that verification and before any route mutation, using the verified
   user ID across sessions, not an asserted header, unverified claim,
   session token or client-supplied contest ID. Missing, invalid, revoked,
   expired or banned users remain anonymous and subject to the ingress/IP
   and auth constraints. Stable route groups must not be multiplied by
   dynamic IDs. Candidate polling group starting hypotheses: 60/minute per
   verified user for submission status (current 40/minute plus headroom),
   12/minute standings (current four), a measured aggregate read budget,
   lower request budgets for submit/registration/dispute/staff mutations.
   These are hypotheses, not configured thresholds. Preserve actual
   per-user active jobs=3 and global active jobs=1000 transactionally
   independent of HTTP rate control. A coarse authenticated IP aggregate
   must support measured legitimate campus NAT traffic while retaining
   abuse protection; 100 active pollers alone can produce ~4000/minute.
   Do not raise an IP threshold to that scale without real API and storage
   load evidence. Keep existing login/register/reset/resend/verification
   and account-lock protections until a dual per-IP + normalized-account
   abuse/fairness policy is independently tested; never exempt a campus
   wholesale. Keep CSRF, role/tenant authorization, idempotency and
   session revocation intact.
3. **Shared atomic quotas and failure behavior.** The current process-local
   limiter is not a global multi-instance counter. Require a separately
   approved and benchmarked shared atomic store before distributed quota
   claims (for a small pilot consider bounded TTL counters using existing
   infrastructure; do not add a paid service or naive per-request database
   bottleneck). Maintain independent coarse ingress protection. Sensitive
   auth and mutation paths must fail closed with truthful service
   unavailability if verified shared enforcement is unavailable; a
   read-only route may degrade only to a bounded local policy with explicit
   health diagnostics, no unbounded fail-open. Do not enable a new store or
   change current behavior without failing-over and multi-instance tests.
4. **Abuse/fairness tests and rollout.** Synthetic same-IP real verified
   sessions for many accounts; a single user across sessions/IPs must share
   their budget, while different verified users are not rejected merely
   for sharing an IP. Test forged identity/forwarded header, untrusted
   proxy, stale/revoked/banned sessions, route-template grouping across
   slugs, account login/reset abuse, CSRF, correct 429 source/header,
   legitimate retries and exact idempotency/no duplicate rows, concurrent
   queue limits, atomic counts across two instances and store failure.
   Re-run normal checks, actual browser and isolated judge acceptance.
   Shadow measure bounded aggregate results before any policy activation;
   require measured fairness and bounded abuse/latency criteria, an
   explicit review and rollback path. Do not publish production fairness or
   capacity guarantees from synthetic tests alone.

Relevant primary plugin docs: https://github.com/fastify/fastify-rate-limit
(custom hook/key/group/store and retry headers).
