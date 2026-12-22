# Global staff scope qualification receipt

Exact production source and test fixture head:
`39a56fd58ac85b5146910dafc6748c38f060a7a5` (22 December 2026).
[Public test-only qualification run 51104322854](https://github.com/kunaldrafts25/codeforge/actions/runs/51104322854).

## Observed actual results on that exact head

- Lint and typecheck passed. The API unit suite had 142/143 passing; its sole
  failure expected the old scope-specific rejudge error message instead of the
  deliberately indistinguishable `Practice job not found`. Build was skipped
  by the failed dependency gate. This run is not an all-green normal suite.
- [Focused legacy browser job](https://github.com/kunaldrafts25/codeforge/actions/runs/51104322854/job/157807548668)
  passed on a fresh 11-migration database with practice disabled. The real
  SSR-disabled form observed CSRF 429, honored the explicit 34-second
  Retry-After, obtained fresh CSRF 200 and real credential POST 200, and
  completed session, reset/revocation, review, aptitude and withdrawal checks.
- [Full Phase3 scope/API/restore/browser job](https://github.com/kunaldrafts25/codeforge/actions/runs/51104322854/job/157807548088)
  passed. A separate fresh 11-migration loopback DB passed actual operation,
  retry and worker-claim club denial; global replay isolated from club prefix,
  suffix, rating ledger and settlement records; direct queue/rejudge no-write
  foreign checks and legitimate global persistence. It was discarded before
  primary Phase3, with no candidate execution in that scope fixture.
- Primary isolated gVisor fixture: 20 competitors, 100 worker submissions,
  four languages, two modes, 94 accepted and one each of six expected failure
  verdicts; crash fencing recovered from fence 1 to 3, attempt 2.
- Exact logical restore before browser matched all 23 Phase3 fingerprint tables
  including 100 ContestSubmission, 102 PracticeJob, 102 PracticeOutbox, and
  11 migrations. Dump SHA-256:
  `effbff7f1300ea5f65f011c7300d3a764195cf60baeb9667303c0b898e1ff27e`.
  This is not a claim that additional browser or capacity records were restored.
- Full browser completed contest authoring, registration, isolated submissions,
  real standings GET 200 with three rows unfrozen → frozen → unfrozen,
  finalization, ratings, disputes and replay. An observed HTTP submit 429
  included explicit 12-second Retry-After; no duplicate before identical retry.
  Full actual Phase3 browser/API/restore gate passed.

## Test-only correction and next normal gates

Child `92b5f1b972553ac89b6872ec59d106dd7af38b4d` changes only the P3-R2
test expectation. It asserts the intentionally identical direct denial for
contest-scope, club-owned practice, and nonexistent jobs, with no job/audit
writes and no change to legitimate existing work. Production files, disposable
DB fixture, Phase1/Phase3 browser harness and isolated judge drivers are unchanged.

The subsequent dedicated normal-only qualification re-runs lint, typecheck,
unit tests and build. The prior actual DB/browser/restore evidence is bound to
the earlier exact commit with identical production and integration-test source;
it is not re-labeled as a fresh execution on a test-only child. Prior separate
capacity and 48-table restore receipts remain distinct. No cache, artifact,
deployment, publishing or paid services are authorized by this test record.

## Remaining gates

Campus-scale shared-IP fairness and abuse resistance, a production deployment
with verified isolation, backup/restore and operations, legal content rights,
and real campus adoption are not established by these synthetic fixtures.
No club activation, live learner data, historical rating rewrite, or production
release is implied.
