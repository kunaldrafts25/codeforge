# Representative actual Phase 2 browser and logical restore fixture

This isolated fixture addresses the browser/restore portion that did not
finish in acceptance run 51078052868. That run at commit
`363288e5caa68470f9f5bd647475b30cfe5d0bf4` did complete the actual
1000/1000 accepted isolated execution capacity test, worker recovery and
real practice browser. The disposable database was removed after the later
Phase 1 browser failure. A new representative fixture **cannot establish
restore of that exact 1000-job database**.

`scripts/verify-phase2-browser-restore.sh` deliberately does not reduce or
replace the original full acceptance script. It requires an explicitly
opted-in, freshly prepared disposable gVisor engine from the existing
`scripts/setup-judge.sh` and verifies the boundary via the existing doctor.
The enclosing test runner owns engine cleanup. Run only on an authorized
disposable test runner with the pinned dependencies and Playwright Chromium
installed, not on a production/host judge or a shared database:

    source scripts/setup-judge.sh
    CODEFORGE_PHASE2_BROWSER_RESTORE_FIXTURE=1 bash scripts/verify-phase2-browser-restore.sh

Use the qualification workflow's scoped engine/archive cleanup trap around
both commands. No production environment file, account credential, outbound
mail provider, artifact upload, or deployment is used.

The script creates a fresh random loopback PostgreSQL project/database and
local synthetic secrets, applies all 11 migrations, seeds original synthetic
fixtures, and waits for actual worker readiness. It runs the existing real
practice author/reviewer/candidate browser fixture, stops its own worker and
explicitly disables practice execution. It checks that actual accepted validation
and submission receipts exist before doing a logical pg_dump/pg_restore into
a second disposable database. The existing Phase 1 and disabled-practice
browser regressions then run against the original disposable database with
execution disabled. Both restore and legacy browser regression remain mandatory;
a legacy failure still fails the job but cannot erase the separately observed
restore result. The restore represents real-worker browser data before the
unrelated legacy browser adds its own records. No candidate source is run outside the
isolated judge.

The fingerprint enumerates exactly all 47 Prisma models plus the migration
ledger, requires all 11 migrations have completed, and hashes every row as
canonical PostgreSQL JSONB UTF-8 with stable settings. Each table's SHA-256
is calculated over sorted fixed-length row digests; duplicate rows still
contribute independently. It returns only table names, counts, sizes and
hashes. Oversized or missing tables fail closed (10,000 rows or 32 MiB per
table, 2 MiB per row, 100,000 rows/64 MiB across the fixture). It includes
Club, ClubMembership, DailyChallenge, DailyPracticeAssignment and
DailyPracticeWithdrawal even when empty: equality of empty fixture tables
does not itself certify nonempty club/daily lifecycle restoration. The
independent daily and club database fixtures remain separate evidence.

Source review confirmed the 48 expected table names exactly match tables
created by the 11 migrations and the Prisma models plus migration ledger.
The first representative run 51087874368 applied all 11 migrations and passed
real-worker and disabled-practice browsers, but the Phase 1 browser hit its
180-second overall timeout before restore. The test now logs fixed milestones
and observed bounded rate-limit windows and has a 360-second case budget,
without changing action deadlines, auth requirements or server rate limits.
Bash syntax passed; reordered restore and legacy-browser results remain
pending the authorized test-only run. No launch or production approval
is implied.


## Actual restore receipt and distinct legacy diagnosis

Exact restore-first source commit `3c84b798c29d91a3235587502ca63c2d3c431c35`,
Actions run 51091073164: all 11 migrations and actual live-worker browser
passed. There was 1 accepted reference-validation receipt and 1 accepted
submission receipt. All 48 deterministic SHA-256 table fingerprints matched
after actual logical dump/restore. The dump SHA-256 was
`66440a2664ad1627060ce9bc068fb3960eb5568babaf7d209595f321ccf7f56b`.
Club/ClubMembership/DailyChallenge/DailyPracticeAssignment/Withdrawal were
empty fixture tables and matched; PracticeJob had 5 rows, PracticeSolve
had 1 and migration ledger had 11. This is representative actual restore,
not the exact prior 1000-job capacity database or a nonempty club/daily
lifecycle restore.

The same run passed disabled-practice browser regression but Phase 1 timed
out after its replacement-login-begin milestone, with no captured exact
login POST result. A 360-second case budget did not establish the cause.
The next fixture therefore uses bounded 20-second navigation/action/response
diagnostics, and logs only exact loopback CSRF/login/me method, path and
status milestones, not credentials or payloads. An observed POST 429 can
still retry once only with explicit bounded Retry-After; account lock,
409, CSRF/auth failures and missing POST do not automatically retry.

Run the separate **legacy-only** browser fixture on a fresh disposable
loopback PostgreSQL project with the full 11-migration schema, original seed
and execution disabled throughout:

    CODEFORGE_PHASE1_LEGACY_BROWSER_FIXTURE=1 bash scripts/verify-phase1-legacy-browser.sh

Use pinned dependencies and Playwright Chromium. It creates its own random
test database, local synthetic credentials and mail sink configuration and
cleans only its own compose project/temp blobs. It requires exactly 11
completed migrations and zero runtime/practice job rows before and after
the one Phase 1 test. No judge setup, capacity rerun, restore, artifact
upload, external messaging or production credentials. The previously
observed worker, capacity and restore receipts remain separate; legacy
browser remains unresolved pending actual run.
