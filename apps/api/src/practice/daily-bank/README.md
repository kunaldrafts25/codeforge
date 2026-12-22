# Daily release-bank candidate planner

This is an isolated read-only internal planner, **not a published challenge,
a verified live bank, a scheduler, an API, or an award system**. Native Node
unit tests use synthetic metadata only; the Prisma adapter shape was
source-inspected, not generated-client/build or DB tested. It is not imported
by the API entry point.

Reviewed exact base `86982a5ce174ca3f5b93876fbe01cd188fb0991c`:

- `packages/db/prisma/schema.prisma`, blob
  `113f3f41fb36de6326b0f6d895ddcee4fc8a7e4d`.
- `apps/api/src/routes/practice.ts`, blob
  `1dc73f166ca15c22673696607a6657318f4e94af`.
- `apps/api/src/practice/package.ts`, blob
  `724062f88c759b5ddde9e954d96041bc6603a414`.
- `apps/api/src/routes/quiz/index.ts`, blob
  `0283e279216dcf30944d27572e6bdd7acfccbf74`.

Existing publication requires an independent reviewer, rights confirmation,
executed validation evidence for the exact package and current runtime
policy, accepted validation jobs for references, and writes a publication
audit event. Older versions become withdrawn. The planner only considers
actually persisted metadata from that workflow: current version,
PUBLISHED status, no withdrawal, approval/publication at or before UTC day
opening, independent reviewer, rights basis, matching package/policy hashes,
validation job identities and public global parent Problem. The query and
selector both enforce `ownerClubId: null`, never treating a club's public
flag as global permission. The separate existing public practice route
should independently receive a tenant access review; do not reuse it
without verifying global scope. The planner does not access the private
package, solutions, hidden tests, editorial, or answers at all.

`prepareDailyCandidate(tx, now, policyHash)` accepts only a trusted API
server's transaction client, server-derived UTC instant, and policy hash
from the existing verified execution-availability mechanism. The helper
reads exact schema model fields from `practiceVersion.findMany` and
`dailyChallenge.findMany`. The caller would need a serializable complete
read, genuine runtime authority, no client input, an independently
authenticated scheduler/operator, publish evidence verification (including
the underlying validation jobs and audit event), and transaction-level
recheck of current validity when scheduling. Those authority checks are
not simulated by the selector. A forged array can pass structural metadata
checks, which is why every result explicitly says private candidate only,
authority not verified and no public exposure. It cannot create records.
The candidate card is allowlisted metadata only; no reviewer or validation
evidence is returned.

One UTC day and deterministic rotating generic topic, SHA256 stable ordering,
unused canonical Problem IDs from complete past and reserved assignment
history, and an alternate generic topic only from another eligible public
release. Never use new AI drafts, a club's private version, a repeat,
unvalidated content, fake catalog data, or an invented fallback. Both the
store adapter and pure selector enforce bounded maximum bank (10,000) and
history (3,660), deliberately rejecting over-cap instead of truncating.
Existing assigned day returns unavailable; no silent replacement, no point
reward. If store is unavailable, the error propagates to a future safe
503 response, not a fake exception-free candidate.

## Existing schema blockers

The current DailyChallenge has only a date primary key and problemId, not a
version FK, policy/provenance receipt, immutable content hash, authorization
event, or assignment publication timestamp. A date row cannot prove which
immutable release was actually assigned. Therefore the planner refuses to
reinterpret it as a real current-day challenge.

QuizQuestion and QuizTest are mutable rows with club ownership; QuizTestItem
is a mutable association. QuizResponse's scoringSnapshot is frozen at an
attempt, not an independently published immutable test release bank. Even a
published test's reviewedAt does not give the required immutable shared
assignment. No objective quiz daily challenge is selected in this module.

## Before real user-facing daily functionality

1. Add a separately reviewed migration for immutable daily assignment
   identity, release version, global scope, UTC publication time, release
   policy and verified publication evidence. Use an idempotent single-day
   unique constraint plus canonical activity non-repeat uniqueness; transaction
   must verify all current release conditions and rights before committing.
   Do not retrofit old rows into version-bound evidence without real audit.
2. Complete judge worker/sandbox verification and the authorized release
   bank; use current validated versions only. Recheck the execution policy
   and release status, including revocation, before exposing play actions.
3. Build immutable authorized objective quiz releases with quiz/test item
   snapshots, rights and ownership checks; public preview is allowlisted.
4. Capability endpoint should truthfully distinguish disabled runtime,
   no qualified unused bank, and verified persisted assignment. A server
   GET for today reads only a verified global version-bound assignment;
   never generates a draft or writes schedule state. For missing or revoked
   assignment, display an honest unavailable state, link to verified
   existing public practice only if safe and accessible, and do not label
   fallback as daily award. Avoid exposing private reason metadata
   or untrusted content through route responses. Sanitize Markdown at
   display boundaries and verify the public practice route's scope and
   projection before linking.
5. Connect independently authorized accepted attempt and completed objective
   receipts to the personal progress contract in a transaction; no points
   for generation, presentation, retry or fake completion, preserve real
   contest rating ledger. Test cross-tenant, forged metadata, exhausted bank,
   policy changes, scheduler concurrency, clock cutoff, withdrawn version,
   database outages, read-only capabilities, UI and accessibility.

Local command: `node --test apps/api/src/practice/daily-bank/daily-bank.test.mjs`.
The local review ran native Node tests from read-only in-memory exact source
with local import relocated to a data URL, using synthetic store mocks only.
No database connection, paid resources, deployment or hosted CI.


## Integrated-schema private inspection gate

`daily-inspection.mjs` is an internal source-only inspection module, not
imported by the API, worker, scheduler or public frontend. It opens a short
Serializable PostgreSQL transaction with `SET TRANSACTION READ ONLY` before
other queries, uses database statement time for the UTC day, and reads
fresh server-held operator/reviewer records (verified, unbanned, global
role). Never pass request-provided identity, time, history, policy or
dependencies. Authentication of the operator remains the trusted enclosing
server's responsibility. No public caller is implemented.

The gate requires both a reviewed package/reference validator and an
**independent runtime binding verifier** supplied by trusted server code.
`daily-inspection-adapter.ts` merely exports the existing shared package
hash/parser/reference-job validation implementation; it cannot attest
runtime isolation. No runtime verifier is wired in this development branch.
A self-consistent runtime database hash alone is insufficient. A future
verifier must independently authenticate the actual qualification
certificate, binding to the runtime and policy/evidence hashes, expiry and
revocation. The gate rechecks exact binding fields and expires at the
earlier runtime/binding bound. It remains unavailable without that verifier.
The synthetic test callback is not production authority and is not loaded by
any serving module.

The read gate reserves all legacy and new history, including withdrawn
assignments; legacy canonical duplicates are reserved once, duplicate day or
new cross-history conflicts fail unavailable. Oversized reads fail closed
rather than truncate. A current reservation or tombstone cannot be replaced.
The existing deterministic selector is then followed by exact version,
current global scope, publication audit, independent reviewer and actual
durable accepted reference-job verification with the reviewed adapter.
Only private allowlisted candidate metadata returns. Internal private package
and worker evidence are read solely for hash and schema verification, never
executed/logged/returned. Re-check statement clock and binding expiry after
inspection.

Even a successful result explicitly says `READY_FOR_OPERATOR_REVIEW`,
`canSchedule: false`, `publicExposure: false`. It is not a candidate
publication, proof of judge isolation, write authorization or a scheduling
receipt. A later, separately approved scheduler must perform new checks
inside its own serializable writer transaction; it may not rely on this
result. No writes, network or actual judging occur.

Tests use synthetic in-memory store delegates with the real package and
reference validation adapter; no database or isolation service. Run from
`apps/api` with installed locked deps:

    pnpm exec tsx --test src/practice/daily-bank/daily-inspection.test.mjs

The existing pure planner still runs with native Node. This inspection source
is not yet integrated into production build output; integration will need a
reviewed module build/entry point, explicit independent authority receiver and
real PostgreSQL read-only transaction test before any scheduler work.


Source-bound local receipt: the seven grouped tests passed using exact
proposed planner/gate/test/adapter source loaded via in-memory URLs, with
the repository's installed TypeScript and tsx tooling and the exact
blob-verified shared PracticePackage schema. The existing canonical hash and
contest reference validation sources were fetched at the immutable base;
only their imports were relocated. The unused Prisma instance and error
constructor were replaced by local inert stand-ins, so no Prisma client,
database, external service or judge was initialized. This is not equivalent
to a full build or the normal checkout-based command above. Actual local
Prisma query execution and runtime certification remain unverified.


## Internal exact-approved assignment writer (development only)

`writeDailyAssignment(db, actorId, { day, problemId, immutableVersionId }, dependencies)`
shares the inspection evaluator, but runs in a new Serializable read-write
transaction. It cannot use a previous inspection as authorization. Only an
operator authenticated by trusted enclosing server code can call it; the
exact UTC day and candidate must have been explicitly approved. Dependencies
must be server-owned; the supplied actor ID is never a request identity
claim. No real verifier, route, scheduler, public assignment, or worker is
wired. Default dependencies fail unavailable.

The writer requires the approved day to equal database UTC statement time.
It repeats all current eligibility, history, reviewer, package, immutable
release, independent runtime binding, audit and accepted reference job
checks. A new assignment must still be the deterministic candidate.
Existing matching day/problem/version is an idempotent internal receipt
only after revalidating exact stored provenance, current runtime and release;
an existing conflicting row, legacy day, tombstone or invalid provenance
remains unavailable. No replacement, upsert, backfill or withdrawal.
The implemented writer only accepts today, not future reservations or prior
day assignments. Idempotent receipts can be requested by any independently
verified global operator; the original assignee and timestamp are immutable.

A second independent runtime binding check and a new statement clock precede
the write. The database trigger chooses assignment time and enforces
provenance and uniqueness. A final clock and returned immutable metadata
check run inside the transaction; an expiry, midnight crossing or incorrect
receipt throws to roll back rather than committing an unavailable result.
The only mutation is one `DailyPracticeAssignment.create` call. A unique or
Serializable conflict returns `ASSIGNMENT_RACE_RETRY_REQUIRED`, not a silent
retry or new candidate; the enclosing operator may explicitly retry the
same day/problem/version. Other errors return opaque unavailability.
The transaction snapshot and checks do not turn an expired or withdrawn
release into current serving authority; future public readers must recheck
live conditions independently.

The eleven grouped synthetic fixture tests retain all seven inspection
regressions and add a staged transaction mock covering one append,
idempotent replay, authorization/approval/history conflicts, false runtime
binding, post-insert rollback and unique/serializable failures (including
commit-time failure). All eleven passed using source-bound exact candidate
gate/test/planner and exact shared package schema/reference validator with
in-memory imports, the installed TypeScript/Zod runtime, exact canonical/hash
functions extracted from the package module, and an inert conflict
constructor. No actual database, worker, real source execution, network or
credential access occurred. A local checkout test and isolated PostgreSQL
writer/actual concurrent transactions remain mandatory before integrating
any production entry point. Real independent gVisor qualification is still
unavailable; this module does not certify it.


## Guarded actual PostgreSQL writer fixture

After applying all migrations and generating the Prisma client, use an
**empty disposable loopback database named exactly
`codeforge_daily_writer_fixture`**. The test deliberately commits synthetic
rows in that database to test genuine independent transactions and
append-only behavior. It does not drop/reset/delete data; discard the
disposable database separately after reviewing the results. Never point
this fixture at a production, shared or customer database.

From `apps/api`, for example (replace only the local test login/port):

    CODEFORGE_DAILY_WRITER_FIXTURE=1 DATABASE_URL='postgresql://fixture:fixture@127.0.0.1:55432/codeforge_daily_writer_fixture?connection_limit=4' pnpm exec tsx src/practice/daily-bank/daily-writer-postgres-fixture.mjs

The fixture rejects missing explicit opt-in, non-loopback hosts, any other
database name or unapproved URL options before importing the database client.
It separately verifies PostgreSQL reports the exact database/public schema
and a loopback TCP address, locks all touched tables during seed, and checks
they are empty before creating generated synthetic IDs and data. A bounded
runtime binding callback matches only the generated synthetic fixture
receipt; no actual judge execution, qualification, network service beyond
local PostgreSQL, or public route is started. It checks actual parser and
reference validation receipts, invalid operator/authority/approval/rights
and private release, real rollback after a successful insert whose fixture
binding expires (bounded database sleep, not a fabricated clock), racing
Serializable writes with a two-party bounded barrier, exact immutable
replay, withdrawn release and tombstone. The UTC midnight transition is
tested in the pure source tests, not by changing an actual database clock.
Run at least 30 seconds away from midnight.

Source syntax check passed with Node 24.24.0; negative name guard exited 1
before importing Prisma using a deliberately incorrect test-only DSN.
Actual local verification receipt (exact source commit
`cd092498f58f2063063a263004b07fc4a413a88f`): all 11 Prisma migrations
applied to the fresh disposable `codeforge_daily_writer_fixture` PostgreSQL
16 database. With the pinned local dependency installation and generated
client, the fixture was run from `apps/api` using the Node tsx loader
(the CLI's IPC was unavailable in the sandbox):

    CODEFORGE_DAILY_WRITER_FIXTURE=1 DATABASE_URL='<loopback-disposable-test-DSN>' node --import tsx src/practice/daily-bank/daily-writer-postgres-fixture.mjs

Exit code **0**. Observed output:

- PASS actual guard, parser/reference receipt and denied writer cases
- PASS real post-insert expiry rollback
- Expected Prisma transaction conflict/deadlock during simultaneous writers
- PASS actual concurrent writers, exact immutable assignment and replay
- PASS actual tombstone preserves assignment; no legacy writes
- Daily writer PostgreSQL fixture passed; disposable synthetic rows retained

The local disposable cluster was stopped after the run. This proves the
guarded synthetic PostgreSQL transaction behavior, not actual judge execution,
gVisor qualification, a production verifier, a public route or scheduler.
UTC midnight transition remains a source-level synthetic clock test.
