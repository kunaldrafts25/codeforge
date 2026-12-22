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


## Stage 2 candidate: authenticated identity shadow only

`CODEFORGE_IDENTITY_RATE_SHADOW` is an explicit `0` / `1` setting,
default **0**. It does not enforce anything: enabling the observer does not
modify the existing IP 100/minute, route-specific authentication ceilings,
account lock, CSRF, authorization, queue cap, idempotency, request/response
headers, error code, or `skipOnError` behavior. Do not turn it on for a
production deployment without review.

The optional observer runs after the existing verified access-cookie / fresh
session and user preHandler, and after global CSRF protection, before
route-level authorization/mutation. No self-asserted identity, raw IP,
forwarded header, token, email, slug, request path/query or request payload is
read or retained. Only the verified user ID and Fastify-registered method/route
template select one fixed group (status poll, standings, general read, candidate
mutation, staff, auth or unmatched). The actor on an auth route is not the
target mailbox; auth and unmatched requests never allocate identity buckets.
No unauthenticated/invalid/expired/revoked/banned session can allocate them.

A fresh process-only random HMAC key generates the bucket identifier for a
verified account and group, across that account's sessions. There are at most
4,096 active buckets with 60-second monotonic windows, bounded periodic
expiration, saturating counters, and explicit untracked-capacity counts
rather than evicting another active window. No keys, per-person counters or
raw identity values are exported, and observer failures increment an aggregate
count without altering the request. The internal `identityRateShadowSnapshot()`
is not a public endpoint or durable/shared store. Existing application logs
are unchanged. Groups return aggregate verified/unverified arrivals, tracked
arrivals, capacity misses, bucket starts, active bucket counts and above-
hypothesis count. Bucket starts are **not** unique accounts.

Only two shadow-only evaluation hypotheses are represented: status polling
60/minute and standings 12/minute. They are not admission limits. The other
groups are counted without an invented quota. The stage is explicitly labelled
`after-auth-csrf-before-route`: it cannot see requests denied early by the
existing IP ceiling or failed CSRF, and an observed route request is not
necessarily authorized or successful. Use existing completed response telemetry
to distinguish actual HTTP outcomes. Do not infer campus fairness from shadow
counts with the unchanged 100/IP ceiling.

### Qualification after source review

1. Unit-test fixed groups, account aggregation across endpoints without raw
   identifiers, anonymous/auth exclusion, cap/expiry and non-enforcement.
   In-process actual app tests with synthetic session/user DB doubles verify
   signed-cookie hook order, revoked/invalid/banned denial, CSRF rejection
   before observer and unchanged real Fastify IP policy. These are not load
   measurements or a genuine PostgreSQL fairness experiment.
2. A separately approved, guarded disposable real PostgreSQL experiment with
   real auth sessions, only loopback, fixed synthetic cohort (initial 20, then
   100 only after measured capacity), starts with the unchanged IP policy.
   Use genuine server-signed cookie and fresh DB checks, not asserted auth
   headers; prepare synthetic sessions with the actual session contract and
   separately qualify the unchanged login/reset IP/account abuse gates.
   Measure legitimate accepted/throttled counts per synthetic cohort, p50/p95/p99
   wall latency, DB queries/latency, CPU, and actual queue metrics separately.
   No contestant source execution outside previously approved isolation.
3. Demonstrating shared-IP fairness requires a distinct **test-only** alternate
   coarse ingress / verified-account policy after review. Guard test override
   by NODE_ENV=test, explicit fixture flag, exact fresh loopback DB namespace,
   and no live network or secret. Choose numeric candidate budgets from
   measured safe capacity, not production guesswork. Keep independent coarse
   IP/service limits before authentication, route-specific sensitive auth
   controls, account lock, authorization, CSRF and transactional cap/idempotency.
   Test legitimate cohorts separately from bounded synthetic over-budget
   single-account requests, across actual sessions and route IDs, with
   invalid/revoked/expired/banned token, spoofed forwarded header, untrusted
   proxy, missing CSRF/role, quota/Retry-After semantics, HTTP denial no-write,
   identical idempotent retries and other accounts not penalized by a single
   account within the aggregate coarse budget.
4. Before distributed enforcement, separately qualify an atomic TTL quota
   store across two isolated instances with deliberate outage/restart tests.
   Existing REDIS_URL default is not evidence of provisioned infrastructure.
   No new paid resource without owner approval. New sensitive enforcement must
   fail closed with truthful temporary service unavailability when verification
   or shared enforcement cannot safely complete; maintain a coarse ingress
   guard. A bounded local read fallback requires its own review. HMAC scope
   and TTL keys shared only if a reviewed secret management/rotation plan
   exists; no raw identifiers in logs or persistent counters.
5. Require evidence and separate approval for production policy and trusted
   proxy topology (default trustProxy remains false). Shadow and future
   enforcement should be separate switches. Disabling future enforcement must
   restore only the previously reviewed legacy policy, not disable all quota
   or auth protection. No claims of production fairness, capacity, or adoption
   are justified by synthetic results alone.

Candidate source-bound acceptance: native Node 24 transformed the exact proposed
six TypeScript source/test files without syntax errors and executed the actual
pure HMAC/TTL/group/capacity observer successfully (including 4,097 synthetic
identities, overflow, expiry, fixed groups and no identity in snapshots). This
is not TypeScript typecheck, the actual app test suite, real PostgreSQL auth,
HTTP load, or a same-IP campus fairness measurement. Those remain separate
qualification gates. No production setting, quota or route was activated.
