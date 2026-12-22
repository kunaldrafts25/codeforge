# Club authority foundation — not activated

This additive candidate adds scope primitives, not a complete club SaaS. Do **not**
activate clubs, create club-owned resources, or offer a hosted tenant workspace
until the full migration rehearsal, API membership/ownership rollout and native
browser/judge release gates have passed. Existing auth/session/contest APIs do
not accept a club identifier and are not yet scoped; only legacy public contest
discovery now filters out drafts and club-owned rows. Other legacy detail,
search, staff, practice and quiz endpoints are not a safe club-data boundary.
No new API, default club, invitations, accounts, signup or billing is enabled.

## Ownership and migration

- Club defaults DISABLED; ClubMembership defaults INVITED. Explicit active
  membership by exact clubId/userId required. User.organization is profile text,
  never a key, a backfill input or authority. No owner guessing.
- ClubMembership roles: OWNER (manage memberships/organize club, not reviewer),
  ORGANIZER (contest management and approved publication), SETTER (own content
  drafts), REVIEWER (independent exact-content/manifest review; no publication),
  MODERATOR (contest moderation), PARTICIPANT (candidate registration/view).
  Permission matrix is minimum scope/role only, not a lifecycle/entitlement.
- Root Contest, Problem, QuizTest, QuizQuestion gain immutable nullable
  ownerClubId. All existing records stay NULL and explicitly remain legacy
  platform content; they are never authorized via the club contract. Existing
  child versions/manifests inherit ownership through their parent. No cross-club,
  legacy↔club mixing in ContestProblem and QuizTestItem junctions. Scoped JSON
  manifest assignments still require server-side ownership checks; no DB claim
  covers every JSON reference. Future curated platform library grants require a
  separate versioned explicit access design, not NULL fallback.
- Club deletion and root owner changes restricted by FK and triggers; normal
  updates cannot transfer legacy NULL or existing owner. Membership key and
  invitation timestamps cannot be moved, joined timestamp cannot be overwritten
  after activation, revocation terminal and membership deletion denied in this foundation (prevents silent delete/reinsert). Future audited
  reinvitation/account-erasure/last-owner transfer workflow needs explicit design.
- Prisma migrate deploy only against a verified isolated full-schema rehearsal
  before any release; do not use db push. No production migration is authorized.
  The native test in prisma/tests applies this migration against a minimal
  synthetic stand-in schema in a new disposable DB transaction and rolls back;
  it does not establish existing full baseline/migration-chain compatibility.

## Authority contract and required rollout gates

apps/api/src/clubs/authority.ts accepts only database-loaded, fresh authenticated
principal, explicit club, exact membership, resource scope and server evaluation
time. Unknown/missing, disabled/archived, unverified/banned, not-yet-active or
revoked membership, invalid timestamps, mismatched club/user, legacy NULL and
global ADMIN/SUPER_ADMIN fail closed. Separate reviewer cannot be any persisted
author; setter reads/edits only own draft. Caller must derive IDs from
session/database, never body, headers or organization text. Verify fresh membership
inside the transaction for protected writes and cancel/reject stale entitlement;
no client role override, no caching authorization across revocation.

This helper does not enforce contest lifecycle, privacy projections, quota
reservations, worker job policy or approval digest. Integrate every list/detail/
search/export/create/edit/post/review/seal/scoreboard/register/participant/judge/
retry/dispute path with explicit owner/membership checks, relationship scopes and
audit. Add a migration-safe fail-closed rollout where scoped rows never reach
legacy paths. Last-owner and role changes need independent policy and audit.
Enforce transactional quotas and participant/organizer role separation; per-user
and global queue caps remain. Browser UI is not an authorization boundary.

Legacy public contest discovery now excludes DRAFT and ownerClubId != NULL
before returning metadata. Fresh embargoed contest policy also has a pure,
fail-closed helper: requires known never-published same-club content and private
review approval. It is not connected to existing manifests; current synthetic
rated fixtures deliberately use previously published practice content. Integrate
an explicit contest-only visibility/approved-version policy, immutable evidence
and update affected fixtures before enabling it. No claim of global embargo
enforcement.

## Local synthetic tests

- Authority contract: Node >=22 runs
  node --experimental-strip-types apps/api/scripts/verify-club-authority.mjs
  (normal project Node 20 can use pnpm --filter @codeforge/api exec tsx
  scripts/verify-club-authority.mjs). No application server, dependencies or execution
  of untrusted candidate code.
- Native migration: initialize one's own new loopback-only disposable PostgreSQL
  database **codeforge_club_fixture**, then run psql with ON_ERROR_STOP and
  packages/db/prisma/tests/club_authority_foundation.sql. It verifies additive
  scope/timestamps, ownership immutability, revoked membership, relational scope
  guards and no legacy backfill; all fixture changes roll back. Never point this
  at a shared/production DB.

Required before activation: full schema/migration-chain and restore rehearsal,
Prisma validation/generated client/full typecheck, route/e2e tenant cross-product,
concurrent membership revocation and quota tests, hidden content projections
and embargo, approval/publishing invariants, independent native judge/browser
suite, operating/secret incident closure, and owner-authorized release. No hosted
CI/deployment requested or performed by foundation work.

## Observed local receipt (2026-12-22 UTC)

On Node 24.24.0, the dependency-free contract reported 9 passed, 0 failed.
On official locally extracted PostgreSQL 16.16, a new SCRAM-authenticated
cluster bound to 127.0.0.1 only executed the final SQL migration fixture.
Default disabled/invited, unchanged legacy ownership, foreign keys, unique
membership, immutable roots, state timestamps, revocation/reopening and
deletion rejection, same-club relational joins, cross-club/legacy joins denied,
and legacy public discovery predicate passed. ROLLBACK was verified by zero
remaining public tables. An interim malformed SQL delimiter in a new delete
trigger was detected by the database and corrected before publication; the
final fixture passed. No system packages installed, production data used, or
external DB service accessed. This proves the minimal native DDL and fixture
checks only, not Prisma client generation, whole application migrations,
concurrent tenant access, activation or deployment. Hosted CI was not invoked.
