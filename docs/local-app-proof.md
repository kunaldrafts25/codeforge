# CodeForge — local API proof receipt and rerun guide

**Scope:** genuine local API startup, synthetic migrated database, actual
Fastify/Socket.IO lifecycle. This is not a hosted CI, production, browser judge,
tenant-isolation, load, or real contestant execution sign-off.

Date: 2026-12-22. Integration source:
`develop/codeforge-campus` at `98d2e74c7750ae2873743eacbc29eee09ff4d12e`.
Its direct parent is `5ccec23974573cc65aaac1db7f6eca6f23cae262`.

## Observed results (parent's local run)

| Evidence | Result |
|---|---|
| Package manager | Pinned pnpm 9.0.0, 921-package lockfile installation |
| ORM | Prisma 5.22 client generation |
| Database | Fresh isolated PostgreSQL 16.16, SCRAM authentication, synthetic empty application database |
| Migration deployment | All 10 actual `prisma migrate deploy` migrations applied; `migrate status` up to date, journal count 10 |
| Full API baseline tests | 112/112 across 16 files, passed on pre-type-fix API source (base `86982a5` plus the three daily-bank files at `5ccec239`; independent web overlay was not imported by API) |
| API lint | Passed on the same pre-type-fix API source |
| Initial API typecheck/build | Failed on generic Fastify logger/provider mismatch; corrected rather than suppressed |
| Final API typecheck | Passed at exact `98d2e74c` lifecycle type fix |
| Final focused lifecycle suite | 6/6 passed at exact `98d2e74c` |
| Final `@codeforge/api` build | Exit 0 at exact `98d2e74c` |

The final application was built through `buildApp`, with the actual
`startServerLifecycle`, actual Socket.IO attachment and actual settlement worker.
The listener was bound on a random port on loopback, launched using Node with
the local `tsx` loader. Requests were real HTTP, not mocks or Fastify inject.
The judge stayed disabled. No contestant source ran, no user data or external
provider was used, and no submission was stored.

| Method and route | Observed |
|---|---:|
| GET /api/health | 200 |
| GET /api/problems | 200 |
| GET /api/contests | 200 |
| GET /api/leaderboard | 200 |
| GET /api/quiz/tests | 200 |
| GET /api/practice/capabilities | 200 |
| GET /api/auth/csrf | 200 |
| GET /api/auth/me (anonymous) | 401 |
| POST /api/submissions (synthetic body, no login/CSRF) | 403 |
| GET /socket.io/?EIO=4&transport=polling | 200; handshake starts `0{` |
| Lifecycle shutdown | Clean, no cleanup errors |

These are observed results from the parent task's actual local run, not newly
run hosted checks. Full baseline tests and lint were before the narrowly scoped
type fix; the final source was verified by typecheck, focused six-test real
lifecycle suite, build, and actual API startup as stated. Full suite on final
head and browser/campus end-to-end remain distinct checks and are not claimed
by this receipt.

## Reproduce in a local, isolated disposable environment only

Do not use a production database, cached application URL, shared development DB,
tunnel, port forward, container proxy forwarding another database, existing
real account, cloud provider, real secrets, or judge/runner. Use a fresh
secret-excluded checkout of the exact source and this harness. Supply your own
approved, isolated, local PostgreSQL instance with the required `pg_trgm` and
`vector` extensions available and a unique, non-superuser,
SCRAM-authenticated dedicated role and DB owned by that role. Both role and DB
must have the same name, matching `cfproof_[a-z0-9]{8,32}`. Bind PostgreSQL to an
explicit private loopback port above 1023, not an external interface. Do not
reuse any original account, database or environment file. No containers or
privilege escalation are required by this harness.

The harness refuses ambiguous/remote URLs, existing dotenv files (checked by
path existence only, not contents), wrong database/user/address/port, superuser
and standby connection, unconfirmed usage, wrong or failed migration journal,
and a nonempty workload. These checks supplement, not replace, the operator's
responsibility to use a **new dedicated local instance that no other process
shares**. No URL is printed in the harness receipt.

1. Inspect dependency lock and scripts in the secret-free checkout. Install the
   exact pnpm 9.0.0 lock with lifecycle scripts disabled (for example
   `corepack pnpm install --frozen-lockfile --ignore-scripts` from workspace
   root, with required package manager/runtime already available). Use only
   approved local package cache or official artifact sources; do not invoke
   CI or paid services. Audit the Prisma generation command separately; Prisma
   engine files and native dependencies must already be available or obtained
   through approved pinned packages. Never copy real .env files.
2. Enter the synthetic connection URL without printing or committing it.
   The database/role names and password are generated in your own throwaway
   instance. The URL must be `postgresql://<same-name>:<synthetic-password>@127.0.0.1:<explicit-port>/<same-name>?schema=public`.
   The shell confirmation is explicit and scoped to that empty DB:

   ```sh
   # Bash; enter only the newly created local synthetic URI.
   set -e
   read -rs -p "Disposable local PostgreSQL URI: " CODEFORGE_LOCAL_PROOF_DATABASE_URL
   printf '\\n'
   export CODEFORGE_LOCAL_PROOF_DATABASE_URL
   export CODEFORGE_LOCAL_PROOF_CONFIRM=disposable-empty-db
   # Guard before even setting the Prisma input environment variable.
   cd apps/api
   node --input-type=module -e 'import {validateProofDatabaseUrl} from "./scripts/local-proof-guard.mjs"; validateProofDatabaseUrl(process.env.CODEFORGE_LOCAL_PROOF_DATABASE_URL,process.env.CODEFORGE_LOCAL_PROOF_CONFIRM)'
   ```

   Stop on any failure. Use a shell with `set -e` for the commands below.
3. Generate Prisma (no migration yet), then verify the dedicated database
   identity and **zero base tables** before any migration. Execute migrations
   only if the probe passes, using the same locally supplied URI and a
   secret-free checkout with no environment files:

   ```sh
   set -e
   DATABASE_URL="$CODEFORGE_LOCAL_PROOF_DATABASE_URL" corepack pnpm --filter @codeforge/db db:generate
   node --import tsx scripts/local-app-proof.mjs --check-unmigrated &&
     DATABASE_URL="$CODEFORGE_LOCAL_PROOF_DATABASE_URL" corepack pnpm --filter @codeforge/db db:migrate:deploy
   DATABASE_URL="$CODEFORGE_LOCAL_PROOF_DATABASE_URL" corepack pnpm --filter @codeforge/db exec prisma migrate status
   ```

   Do not seed. A pre-migrated database should not be passed through the
   pristine-database probe; the smoke runner separately verifies the exact
   successful 10-migration journal and empty workload before starting.
4. Run the guard tests and smoke proof:

   ```sh
   node --test scripts/local-proof-guard.test.mjs
   node --import tsx scripts/local-app-proof.mjs
   ```

   The smoke runner creates its own temporary working directory so the API's
   dotenv initialization cannot read the checkout's file, creates only ephemeral
   auth secrets, forces console email, rejects external telemetry/mail/proxy
   configuration, disables practice execution, uses loopback-only HTTP and no
   redirect, checks actual DB identity and critical workload before worker
   startup, tests the routes and real Socket.IO handshake, waits briefly for
   the empty settlement loop, rechecks workload, then closes HTTP/socket/worker
   and DB. It never migrates, seeds, starts an execution worker or contacts a
   provider. It removes only its own temporary directory and does not drop the
   database. Stop the owned synthetic cluster separately and clear URI variables.
5. For separate final-source checks, run API typecheck/build/lint and the
   reviewed API tests from the same secret-free local environment using synthetic
   test settings; inspect database tests before invocation. Do not call an
   execution-verification script, judge worker, or generic multi-app build
   that starts an external service.

## Harness verification boundary

The newly persisted runner strengthens the original local ad hoc proof with
an explicit dedicated database and user naming guard, database identity check,
pristine probe mode, migration journal and empty workload checks, isolated
working directory, and bounded request timeouts. It is not the exact original
ad hoc command. The new guard's 4 synthetic tests passed using Node v24.24.0
in-memory because the agent workspace was read-only; the runner was source
syntax checked, but its complete stronger variant has **not** been re-executed
against PostgreSQL by this agent. The actual local app evidence above remains
the parent's independently observed exact-source run. No new public rollout,
GitHub-hosted CI, fees, live service, or account changes occurred.
