# Full migration chain and native restore receipt

Source: CodeForge campus integration commit `a860c41f70e1b0155321879c98a85337398b7b7f`.
Executed 2026-12-22 UTC on a new, disposable, authenticated loopback-only
PostgreSQL cluster containing synthetic records only. This is exact migration SQL
execution and native database recovery verification, not Prisma migration
tracking or API/judge/browser production acceptance. No real user account,
production data, external database, deployed service, paid resource or hosted
CI used. No source migration files modified.

## Verified toolchain

The official PGDG PostgreSQL 16.16 server and client packages had already
been verified against the signed package index and extracted without system
installation. The signing key fingerprint matches the [official PostgreSQL
Debian repository](https://www.postgresql.org/download/linux/debian/):
B97B0AFCAA1A47F044F244A07FCC7D46ACCC4CF8; signed InRelease dated
2026-12-21 19:51:19 UTC, package index SHA-256
`854ec227af8279f12fbe347fa22287a0d5287a40b1827efcfa9e79455db37533`.
The PostgreSQL 16-specific pgvector package
postgresql-16-pgvector 0.8.7-2.pgdg13+1 amd64 matched signed index SHA-256
`b76d5fdaa4d17e9b9389ed1c8fc2b1f4d6fbac710657d79ae5a815c20cd363db`.
Extracted only extension library and SQL/control files to local runtime;
pg_trgm already included by the server package. Actual extension versions:
pg_trgm 1.6 and vector 0.8.7; native distance/similarity probes passed.
This differs from project's CI pinned pgvector 0.8.6/PG16 Bookworm, so
not evidence of the exact CI image.

PostgreSQL server/client/pg_dump/pg_restore all reported 16.16. Fresh SCRAM
credentials used privately on 127.0.0.1 only and ephemeral port; filesystem
Unix sockets disabled due sandbox restriction. Server stopped after each run;
generated authentication files removed. No cluster archive, raw logs or
credential files committed.

## Exact migration blobs

All ten files fetched at the exact campus SHA; local Git blob hash verified
before applying each unchanged SQL file with `psql -X -v ON_ERROR_STOP=1
--single-transaction -f` in chronological order. This intentionally tests
SQL DDL and data evolution, not Prisma migration journal/engine.

| Migration | Git blob SHA |
|---|---|
| 20261001000100_baseline | 20f7db70746a9bfab1e913e363bc8efbc5e5a7d6 |
| 20261001000200_phase1_quiz_integrity | 9373552a71f37514c0f4767041251c22c85be70d |
| 20261001000300_phase2_practice | 0590e0f889d79a2a264153503f7e57e578f181d0 |
| 20261002000100_phase2_judge_runtime | 141a71c0e1690c8ef5239c4cbfdf8794d04c8b16 |
| 20261002000200_phase3_contests | 2caffc95c20fac1b76c38b6de05df66c0a65926d |
| 20261003000100_phase3_repair | c99193f82e5c18d70170213748b974d77ee7bbe3 |
| 20261003000200_phase3_prevent_manifest_delete | 104492e530bc059d07a875c755804afc64f28919 |
| 20261016000100_phase3_durable_settlement | fe81e9e88536c4f044dd340f842f69cbdb800371 |
| 20261016000200_phase3_manifest_history | 818c53d006ea8294e561ffbb23d74bb8847d9fb4 |
| 20261016000300_club_authority_foundation | 463f4bc34b802fdda5a75f126c94ed94a719c6fa |

## Synthetic evidence / reproducible method

Use only a new privately owned isolated PostgreSQL cluster containing no real
accounts. Create empty database `codeforge_full_fixture_src` and apply the
above exact migrations in order. After baseline (migration 1), run
`packages/db/prisma/tests/full_chain_legacy_fixture.sql`. After migration 7
(prevent manifest deletion, before durable settlement migration), run
`full_chain_legacy_settlement.sql` from same test directory. After migration
10, run `full_chain_club_fixture.sql` and `full_chain_invariant_probe.sql`.
These SQL fixtures require precise disposable database names, not shared
application databases. The dummy version/manifest JSON and hashes are
database trigger probes only, not validated programming content or approvals.

Positive migration/probe checks: source records already present before club
migration remain legacy NULL-owned, free-text organization unchanged; legacy
contest/problem/quiz links and participant preserved; existing quiz attempt
gains expected activeKey, deadline and frozen response snapshot; prior old
settlement without durable request is retained and moved DEAD_LETTER;
membership defaults disabled/invited, explicit club/owner rows scoped; true
PostgreSQL vector and pg_trgm functions execute.

Negative probes: foreign club and duplicate membership rejected by FK/unique
constraints; invalid active state timestamp rejected; owner and legacy
ownership edits rejected; revoked membership cannot reopen/delete; foreign
or legacy-to-club junction links rejected; previously frozen practice
package and approved manifest cannot be silently changed/deleted; duplicate
active quiz attempt rejected. Probes run in transaction and roll back.

Create a custom-format archive with native pg_dump --format=custom --no-owner
--no-acl, inspect pg_restore --list, restore with pg_restore --no-owner
--no-acl --exit-on-error into a separate freshly created
`codeforge_full_fixture_restored` DB. Run identical invariant probe on
restored DB. Compare native schema-only dumps (remove only exact psql random
guard nonce lines) and canonical per-public-table count/ordered JSON row
SHA-256. If PostgreSQL re-parses a logically equivalent constraint expression,
never drop the differing constraint or broadly rewrite schema text: independently
replay the original source-only schema DDL into a fresh reference database,
re-dump, and compare to the restored archive schema. The fixture has no real credentials or personal data. Do not use
these commands against an existing database. This is logical custom archive
consistency, not authenticated backup provenance, production RTO/RPO or
application health.

## Results

- **10/10 migration SQL files applied successfully** on actual PostgreSQL,
  twice in new synthetic clusters; required extension execution passed.
- Both real custom archives restored successfully into separate fresh
  databases; source and restored invariant probes passed. The first overall
  harness stopped at its supplemental fingerprint query due an omitted table
  alias; this was a harness error, not a migration or restore failure.
- Corrected rerun produced 45 public tables and 33 total synthetic rows.
  Every source/restored table count and SHA-256 of deterministically ordered
  JSON row content matched. Aggregate fingerprint SHA-256:
  `caa29c810e8fb8e7e595c29e402942bd92154875de5a26396d7d57d88f31f64e`.
  Actual custom archive SHA-256:
  `3c58d81d5c45a079a6bab464078665eedceedaa2c730020624169b5a57cf6729`.
- Raw schema-only source/restored dumps, excluding random guard nonces, were
  **not initially byte-identical**. Exactly one expression differed:
  Club_slug_valid used nested AND parentheses in the directly migrated
  source, and flattened AND grouping after restore. The constraints
  themselves were present in both. Source normalized schema SHA-256
  `19234670b9163ecf807b8e9a81adefff90dfe7be77ac75076e7e7cfa2d1bb7d6`;
  restored normalized schema SHA-256
  `445de396a363e2ce68326e86a514f98706255962b73dc7ff3845ccb75f94b5b3`.
  The second overall harness reported this mismatch and stopped; no
  expression text was discarded or rewritten to make it pass. The row
  fingerprints already produced in that run were separately compared
  byte-for-byte offline and matched.
- **Independent source DDL replay succeeded:** a third newly initialized
  isolated PostgreSQL cluster replayed the original source-only schema
  dump, independently of the custom archive. Its re-dumped schema
  then matched the restored archive schema byte-for-byte, stripping only
  random guard nonce lines. Both yielded SHA-256
  `445de396a363e2ce68326e86a514f98706255962b73dc7ff3845ccb75f94b5b3`.
  Native slug predicate on the independently canonicalized schema accepted
  valid slug and rejected malformed, empty and overlong values; transaction
  rolled back. These results establish canonical recovered schema equivalence
  without hiding the initial raw expression-grouping difference.
- All servers shut down cleanly, generated test authentication files removed.
  Three actual fixture/probe sets (source, restored and canonical replay)
  were isolated. No package/system install, hosted workflow, API traffic,
  production credentials, real member data or external database.

**Conclusion:** exact campus migration SQL chain with nonempty synthetic
legacy data and native logical restore, canonical schema and all public-table
data invariants are verified locally. Preserve prior harness failures and
historical CI failures in evidence. Prisma deploy journal, client
generation and schema drift checks, production data migration/backfill
conditions, fully scoped protected API routes/authorization/concurrency,
application/judge/browser lifecycle, exact hosted CI image, owner/ACL,
and production recovery acceptance remain separate release gates. No
club activation or production authority was introduced by this receipt.
