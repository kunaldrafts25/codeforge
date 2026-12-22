# Personal progress contract — P3 foundation only

**Not live scoring, not a ranking system and not authorization.** This pure
server-side projection accepts a hypothetical, independently authorized,
complete, persisted snapshot for a single student. It never imports routes,
database clients, draft generation, executable code, or services; it writes
nothing and emits no notifications. The test fixtures are synthetic.

## Contract and policy

`projectProgress({subjectId, asOf, receipts, dailyAssignments})` requires
canonical lower-case nonzero UUID strings and canonical UTC ISO instants
(`YYYY-MM-DDTHH:mm:ss.sssZ`). The caller must establish subject ownership,
tenant and release eligibility, personnel authority to correct an outcome,
server clock, and snapshot completeness in a transaction before invoking it.
Do not accept the snapshot, IDs, timestamps, statuses, weights, or schedule
metadata from a browser, LLM, client request, or organizer-controlled text.

Each receipt contains subjectId, attemptId, canonicalActivityId,
immutableVersionId, kind (PRACTICE or OBJECTIVE_QUIZ), revision (positive
integer starting at 1), status, attemptCompletedAt, recordedAt. All revisions
for every supplied attempt must be contiguous, preserve immutable identity
and chronological recording order, and have no future times. Exact duplicate
rows are harmless. Conflicting revisions, mixed subjects, gaps, unknown
fields, inconsistent event identity or malformed timestamps fail closed.
A correction may replace the previous outcome; neither revision number nor
timestamp alone confers correction authority. A revoked activity contributes
nothing unless another independently qualified attempt still establishes it.
The authoritative store must supply the complete historical revision set;
completeness can't be independently proven from an array.

* Practice: ten personal progress points for a genuinely ACCEPTED coding
  attempt under an independently verified released package.
* Objective quiz: five points for an independently scored and qualified
  COMPLETED whole quiz, not per question or repeated attempt. The objective
  quiz scoring/completion criterion and trustworthy receipts are future
  integration work; "completed" is not a claim of perfect accuracy.
* Both credit once per kind + canonical activity, across immutable versions
  and retries; NOT_QUALIFIED and REVOKED don't qualify. Persisted canonical IDs
  must correspond to a stable release-bank identity, not an arbitrary UUID
  assigned anew per attempt, locale, version, or organizer.
* First qualifying attempt by authoritative completion time gets credit,
  with attempt ID as deterministic equal-time tie-breaker. Late correction
  reprojects against original server completion times, never wall-clock
  correction time or client-submitted dates. Receipt recording must occur
  at or after attempt completion and no later than server asOf. In a future
  durable ledger, distinguish the correction receipt from the original
  attempt completion and show an explanatory correction, not a silent
  new award or a punitive penalty.
* Points are lifetime personal achievement, never spendable currency,
  contest rating, or public rank. Existing contest rating stays authoritative.
  Nothing here recomputes or modifies ratings/ranks or invents points from
  content creation. No bonus for volume, repeat submissions, or payment.
* Calendar days use UTC consistently for everyone, no timezone manipulation.
  Current streak includes today or yesterday to allow today in progress;
  longest streak is historic, no punishment for resetting. One distinct
  newly earned activity qualifies a day. Repeat attempts don't pad streaks.
* Daily assignments must be actual independently authorized released
  versions, unique per UTC day, challenge ID and canonical activity,
  with a server publication instant no later than that day's UTC opening.
  Only a first earned completion matching the assignment's canonical ID,
  immutable version, and UTC day counts. Late corrections reproject factual
  results. No extra multiplier or second award for daily challenges.
* Maximum 10,000 revision rows and 3,660 schedule entries; guard malformed
  inputs and reject over-cap rather than silently truncate. Production
  would need indexed incremental projection + reconciled immutable snapshots
  for larger histories. Empty authorized history honestly projects zero.

Returns frozen personal totals, earliest earned assignment days, active days,
streaks, last activity date, UTC, policy version, explicit contest-ledger-only
marker and deterministic SHA256 checksum. The digest is reproducibility
evidence, not a signature. No raw attempts, student ID, scores per attempt,
answers, or hidden tests are emitted. Date pattern itself may be sensitive;
do not publish learner activity dates by default.

## Integration gates

1. Verify release-bank authority, judged submissions or objective grading,
   immutable canonical/version mappings, tenant and student ownership,
   access control and durable qualified receipts. AI drafts cannot qualify.
2. Enforce idempotency/uniqueness and authorized corrections atomically;
   ensure complete snapshot reads (including revision history and schedule).
   Use server UTC times, a pinned policy version, and transactional/audited
   reconciliation. Confirm initial migration and existing practice ledger
   compatibility separately; no schema migration here.
3. Make personal progress opt-in and private by default. Contest standings
   follow separate consent/pseudonym and competition rules; never publicly
   reveal private quiz/practice progress. No regression of privacy.
4. UI: show meaningful earned milestones, steady improvement, optional break
   days and accessible progress. No shame for gaps, streak-loss threats,
   pressure notifications, manufactured activity or dark patterns. Explain
   UTC cutoff and correction sources. Encourage mastery over point chasing.
5. Verify persisted score authorization, transaction retries/concurrency,
   duplicate ingestion, cross-tenant/forged requests, revocation/rejudge, clock
   changes and full end-to-end student journeys in isolated test data before
   activating any award or public ranking.
   
## Local check

```sh
node --test apps/async-worker/student-progress/progress-contract.test.mjs
```

Tests require native Node only. In the read-only review environment the
exact source and tests ran through native `node:test` with the local module
specifier relocated to a data URL (no package install, files written,
untrusted code or network-dependent tests). This is behavioral unit evidence;
not an installed workspace build, deployed route, database transaction,
live award, or student trial.
