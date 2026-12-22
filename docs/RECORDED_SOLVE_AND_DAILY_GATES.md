# Private recorded solve and future daily practice

`GET /api/practice/recorded-solve/:id` is a read-only authenticated canonical problem lookup.
The only successful body is `{status: "RECORDED_ACCEPTED" | "NO_RECORDED_SOLVE"}`.
It is an existing historical ledger observation, **not** a current revision solve,
new point, rating, completion award, streak, or today's challenge.
No-recorded-solve does not establish that a user never attempted a problem.

The current global/public/PUBLISHED canonical Problem is checked on every read;
club-owned, draft, hidden and missing problems use the same 404. The owner comes
only from existing authenticated request context. A bounded RepeatableRead
read-only transaction checks the existing PracticeSolve owner/canonical key,
then its referenced job and latest terminal logical generation. A newer pending
or failed-to-execute rejudge does not erase the old terminal verdict; a completed
retraction or inconsistent/dangling ledger fails opaque 503, not a guessed
success or silent repair. The API output contains no other owner, source, answer,
problem-version/job IDs, private evidence, or request-provided identity.
The existing global admission quota remains unchanged.

Auth source review: `apps/api/src/auth/plugin.ts` validates access-cookie
signature, session ID and user match, revocation and expiry, and current
unbanned user before assigning request.user; `requireAuth` then rejects
missing identity. `/login` in `apps/api/src/routes/auth.ts` independently
requires verified email before issuing a session; the existing auth plugin
does not recheck email verification on each read. This route preserves
that policy rather than introducing client-controlled identity. The actual
Fastify injection fixture supplies synthetic authentication, not a live
cookie/session proof.

The underlying `packages/db/src/practice-queue.ts` fenced completion transaction
maintains PracticeSolve from latest terminal practice SUBMIT generations only.
A future complete progress award should use an independently validated durable
receipt with canonical/version mapping, original authoritative completion time,
and explicit correction/retraction events; a snapshot of this historical ledger
is not enough to infer lifetime points or UTC streaks. The existing ledger jobId
is not an FK, so read validation is necessary. `apps/judge-worker/src/runner.ts`
returns `privateEvidence.executed: true` on completed sandbox evidence;
`service.ts` passes that result to `completePracticeJob`, which persists
`privateResult` and updates the solve ledger in the same fenced transaction.
The reader checks that stored boolean by JSON predicate without selecting
private evidence. This is a recorded provenance check, not independent
runtime attestation; fixture flags are intentionally synthetic.

## Daily assignment next gates

Existing immutable `DailyPracticeAssignment` schema and withdrawal tombstone
protect one canonical problem per UTC day and exact version mapping; current
private inspection/writer are not wired to a trusted independent qualifying
runtime verifier or any scheduler/public route. Legacy DailyChallenge is not
a version-bound authority. Read-only future today endpoint must first verify
actual DB UTC day, independent runtime certificate/evidence/policy not just
self hash, public current package/rights, independent reviewer and publication
audit/reference jobs, exact immutable assignment and absence of tombstone/legacy
conflict. Missing, stale, policy changed, withdrawn or unverifiable returns
unavailable without revealing private metadata; no auto replacement or draft.

The current writer accepts only today's UTC day, while
`apps/async-worker/student-progress/progress-contract.mjs` requires assignment
publication no later than that day's UTC opening. These contracts cannot be
silently combined for a newly assigned day after midnight. Before awards or
public activation, choose and verify one policy (e.g. explicit approved future
reservations with pre-opening publication and transactional revalidation at
opening), update writer/projection invariants together, test UTC boundary,
expiry, history conflicts, rejudge correction and withdrawal. Do not backdate or
infer a publication instant from earlier release approval. Keep objective quiz
daily release rights/immutable definitions separate from mutable QuizTest.
No daily route, schedule write, score or user-facing daily award is added here.

## Qualification

Fastify injection exercises actual route and existing authenticated prehandler
contract using synthetic store responses, including transaction options,
scope, stale generation and error projections. The isolated PostgreSQL fixture
creates only synthetic inert metadata on a fresh randomly named local database,
with judging disabled; it checks actual reader and rollback-free no-write
ledger observations, not worker qualification. No real students or provider
data. Actual gate run is required before claiming verification.
