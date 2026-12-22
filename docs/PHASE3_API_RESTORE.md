# Phase 3 API dataset restore and browser rate-limit fixture

The full isolated Phase 3 acceptance driver still requires actual execution
of 100 fixed synthetic contestant submissions across 20 competitors, four
languages, two modes, the expected verdict matrix and crash recovery. The
browser journey remains mandatory. There is no capacity reduction or
synthetic accepted verdict substituted for execution.

Runs 51078052868, 51085012858 and 51088266249 each passed the actual
Phase 3 API worker fixture, but their separate browser journeys failed
before the previous trailing restore step. The most recent run progressed
through staff draft authoring, sealing, Upcoming-tab discovery, registration
and competitor-one submission, then recorded HTTP 429 on competitor-two
first submission (test assertion expected 200).

The updated driver takes a real logical PostgreSQL dump/restore **after the
actual 100-submission API fixture and before the independent browser
journey**. The API driver has stopped its own workers and disconnected before
the snapshot. The existing Phase 3 fingerprint compares 23 relevant table
digests (contest, manifest, submitted jobs, ledger/disputes/settlement,
practice, common user/quiz/audit/runtime and migration records). The dump
contains the full database; matching these 23 fingerprints does not claim an
all-table nonempty lifecycle restore. The independent all-table
representative Phase 2 fixture covers the full 48-table set. The Phase 3
browser then runs against the original disposable database; its newly
created additional rows are **not** part of the restored API dataset.
Restore failure or browser failure still fails the combined job; each
observed pass is logged separately.

The browser registration/submission helper retries at most once only on an
observed HTTP 429 from the exact loopback POST endpoint with an explicit
integer Retry-After in 1–60 seconds. Account lock and domain judge capacity
are not automatic-retry conditions. It requires the scoped participant,
submission and contest-job counts to remain unchanged after rejection and
before retry; for submissions the exact admission key must not exist.
The retry uses the same UI input and the identical request body, including
the existing UI's pending idempotency key. A success requires HTTP 200,
exactly one expected new participant or submission/job, and the returned
submission ID to match its unique persisted admission. Any other error or
missing/malformed retry window fails with sanitized status/code; no
production rate-limiter, auth, CSRF, isolation or queue-capacity rule changes.
Other browser actions retain their existing expectations.

All fixtures remain local, synthetic and disposable, with no account
credentials, external mail, deployment or artifact upload. Source syntax
checks passed; actual updated restore/browser evidence is pending an
authorized standard-runner qualification.
