# Daily practice assignment schema (internal foundation only)

This additive migration leaves `DailyChallenge` untouched. Historical rows
reserve dates and canonical problem IDs but are not inferred to be reviewed
version assignments. The API, planner, worker, points and public capabilities
are unchanged. Nothing is publicly enabled.

- One date in UTC and one canonical Problem per assignment history, including
  tombstoned assignments. Composite FK ensures the version belongs to the
  exact canonical problem. Restricted FKs protect history.
- The database supplies UTC assignment/withdrawal timestamps. A day must be
  today or later; approval/publication and audit receipt must precede its UTC
  opening and the assignment time. No future-stamped or backdated receipt.
- The insert trigger locks and matches current global/public Problem,
  current nonwithdrawn published PracticeVersion, package and policy hashes,
  rights basis, separate verified review author, verified global admin operator,
  and the exact existing practice.publish AuditLog payload.
- The recorded provenance is an independently reviewable snapshot. Audit rows
  linked to an assignment become immutable. Primary assignment and withdrawal
  rows are append-only. Later release withdrawal, replacement, loss of current
  execution policy, or an explicit withdrawal tombstone must make today's
  assignment unavailable; never reassign its day or canonical problem.
- Only a future authenticated, serializable server writer may use this table;
  the SQL guards cannot authenticate a DB session as a particular User, verify
  worker isolation, validate all actual reference execution jobs, or guarantee
  release authority. Privileged DB access is still a trust boundary. New
  application readers must check current release, current policy, audit and
  underlying validation evidence, tombstone and legacy conflicts. No public
  route or scheduler is present. Legacy writes must remain disabled; the old
  table is not a safe assignment writer. Locks may cause safe transaction
  retries under simultaneous publication and scheduling.

## Synthetic database check

Apply the full migration chain to a new isolated PostgreSQL database named
`codeforge_daily_fixture`, with no existing fixture/users. Run:

    psql -X -v ON_ERROR_STOP=1 -d codeforge_daily_fixture -f packages/db/prisma/tests/daily_assignment_foundation.sql

The fixture rolls back all rows and checks that rollback. It injects synthetic
metadata solely to exercise data constraints; it neither creates actual
reviewed packages nor proves any judge execution. Also run Prisma validation
and generation for the modified schema. No SQL execution, runtime, paid CI,
external DB or deployment is claimed by this source-only branch.

Before activation, introduce exact server transactions (including authenticated
authority, verified worker runtime and real accepted jobs), bounded complete
history including legacy and new rows, server-side public projection,
independent security review, and end-to-end tests of concurrent scheduling,
day boundaries, policy changes, revocation and outage behavior.
