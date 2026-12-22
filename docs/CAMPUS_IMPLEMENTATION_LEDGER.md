# CodeForge Campus — development acceptance ledger

Source baseline: 4aec9cce950d7473dfe159d4cd55c92261a42a2c (stage1/p3-operational-contests). Preserve this branch and main. Development uses independent branches, benign fixtures and source-bound evidence. No credentials, student data, hidden production test cases or private planning documents in Git.

Goal: a polished, free campus coding and aptitude platform with fair contests, trusted judge, daily independently validated challenges, objective scores, real rankings, streaks and student progress, and self-service club event workflows. Core student and bounded verified club features remain free. No proprietary question scraping or placement guarantees; original or licensed material, answer provenance and hidden case validation.

Baseline:
- P2 operational judge CI run 37013547194 passed for exact 335de057dbe5eee4481a4a699006c60921a04c27.
- P3 run 38898310132 passed lint/typecheck/test/build/data checks but failed three operational jobs (phase2/3 judge, E2E). Fastify lifecycle error must be reproduced and fixed; do not inflate timeout or assume full release readiness.
- P3 already implements versioned practice, restricted judge runtime, fixed-form aptitude, contest scoring/rating/settlement, evidence and recovery foundations. No genuine club ownership or AI problem factory established.

| Workstream | Development branch | Initial state |
|---|---|---|
| Startup lifecycle repair | develop/codeforge-startup-recovery | underway |
| Club authority and tenant foundation | develop/codeforge-club-tenancy | underway |
| Validated deterministic content factory | develop/codeforge-content-factory | underway |
| Student-first experience and honest UI | develop/codeforge-student-experience | underway |
| Integration | develop/codeforge-campus | separate review branch |

Release gates: real judge isolation and application startup, immutable package + independent verified oracle and hidden test quality, tenant-scoped ownership and embargo, authoritative server timing/scoring and rejudge recovery, source-bound accessibility/E2E, actual capacity and restore, provider terms and approved campus infrastructure, consented pilot. All remain open until independently evidenced. Unsupported features show unavailable, never fake scores or public "success". Daily challenges come from prevalidated bank, points/streak/rank computed from authoritative real results, no addictive or misleading mechanics. Model outputs untrusted drafts; no automatic publish until qualified deterministic approval policy. Infrastructure and funding capped; no paid/hosted CI without separate verified authorization. No deployment or official customer claim by committing this file.


## Development integration checkpoint — 22 December 2026 UTC

- 65abdd06c6d03e615bbad214a85b5d233974e875 — real Fastify 5.8.5 and Socket.IO 4.8.3 focused startup/shutdown, 6/6 tests. Old lifecycle error reproduced; correct hook order and partial cleanup pass. Top-level package integrity matches pinned lock; full monorepo/judge not yet verified.
- fd37b93a9cb1bed3b8df2d0a7a868cdb4d04ba08 — 13 native Node tests, bounded original coding and aptitude templates, independent deterministic oracles, known mutation coverage, daily candidate selector, DRAFT_ONLY.
- a50d605aac9819c4ab4df5baaad9003e2864b19d — 12 tests with actual locked Zod 3.25.76 and shared schema source. Public-shaped review projection excludes hidden answers and release-bank authority remains unverified.
- 8a2e4d25b208c9348c7a236c07475904cfb4b5d9 — 9 pure authority tests and native PG16 synthetic migration constraints. Immutable roots and scope, revoked membership, draft/scoped listing; clubs disabled. Full API scope/embargo/quotas and activation gates remain.
- 6688cc8e8c1e0374dad4899b91af261376b05629 — all ten exact migration SQL files on PG16.16, vector 0.8.7 and pg_trgm 1.6, two native restore rehearsals; 45 tables / 33 synthetic row fingerprints matched, canonical schema matched independently. All disposable clusters stopped. Not proof of Prisma migration journal, full app runtime or production judge.
- 36632f031f43553c397cf4ae4f79ac41c7f1872b — 12 native tests of bounded personal earned-progress projection: once per qualifying activity, UTC daily assignments/streak, corrections/revoked attempts/retries. No live award or rank inferred; existing contest rating ledger stays authoritative.
- UI candidate 8661194a588e14ed64630866fdcead75f1a07c86 separate branch; real UI projection and contrast checks, full Next browser validation pending pinned dependency install. Not integrated yet.

Integrated head before this note: 8ed8fc0471014d8a47b37c944f830e15433ce8b3. Each integration retained exact candidate parent, source metadata comparison and no path conflicts; full combined-source tests remain pending. No hosted CI, live code execution, student accounts, public launch or paid resources. Source repository remains public; keep safe synthetic fixtures only.
