#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
# Focused legacy browser diagnostic. No judge, worker, capacity or restore;
# those are separately qualified on their own disposable fixture receipts.
[[ $# == 0 && ${CODEFORGE_PHASE1_LEGACY_BROWSER_FIXTURE:-} == 1 ]] || {
  echo 'Explicit disposable legacy browser fixture opt-in required' >&2; exit 1;
}
unset FORGE_JUDGE_ENGINE FORGE_TOOLCHAIN_IMAGE FORGE_TEST_FAULT FORGE_TEST_JOB FORGE_TEST_POSTGRES
suffix="$(openssl rand -hex 16)"
project="codeforge-phase1-browser-$suffix"
database="phase1_$suffix"
export PHASE2_POSTGRES_PASSWORD="$(openssl rand -hex 32)"
compose=(docker compose -p "$project" -f docker-compose.phase2.yml)
blob_root=''
cleanup() {
  local rc=$?
  trap - EXIT
  "${compose[@]}" down || rc=1
  if [[ "$blob_root" =~ ^/tmp/codeforge-legacy-browser-blobs-[A-Za-z0-9]+$ ]]; then
    rm -rf -- "$blob_root" || rc=1
  fi
  exit "$rc"
}
trap cleanup EXIT
blob_root="$(mktemp -d /tmp/codeforge-legacy-browser-blobs-XXXXXXXX)"
"${compose[@]}" up -d --wait postgres
address="$("${compose[@]}" port postgres 5432)"
[[ $address =~ ^127\.0\.0\.1:([0-9]+)$ ]] || { echo 'Expected disposable loopback port' >&2; exit 1; }
printf -v DATABASE_URL 'postgresql://%s:%s@127.0.0.1:%s/%s' phase2 "$PHASE2_POSTGRES_PASSWORD" "${BASH_REMATCH[1]}" "$database"
export DATABASE_URL
export NODE_ENV=test COOKIE_SECURE=false COOKIE_DOMAIN=localhost SEED_DISPOSABLE_DATABASE=1 FORGE_PRACTICE_ENABLED=0
export JWT_SECRET="$(openssl rand -hex 32)" JWT_REFRESH_SECRET="$(openssl rand -hex 32)" CSRF_SECRET="$(openssl rand -hex 32)"
export SEED_ADMIN_PASSWORD="$(openssl rand -hex 24)" SEED_REVIEWER_PASSWORD="$(openssl rand -hex 24)"
export SEED_BLOB_ROOT="$blob_root"
export FRONTEND_URL=http://localhost:3000 ADMIN_URL=http://localhost:3001 PUBLIC_API_URL=http://localhost:5000 NEXT_PUBLIC_API_URL=http://localhost:5000/api
export EMAIL_PROVIDER=sandbox MAIL_SANDBOX_URL=http://127.0.0.1:8025 RESEND_API_KEY='' SENTRY_DSN=''
"${compose[@]}" exec -T postgres createdb -U phase2 "$database"
pnpm --filter @codeforge/db db:generate
pnpm --filter @codeforge/db db:migrate:deploy
pnpm --filter @codeforge/db db:seed
readCounts() {
  "${compose[@]}" exec -T postgres psql -qAt -U phase2 -d "$database" -v ON_ERROR_STOP=1 <<'SQL'
SELECT
  (SELECT count(*) FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL),
  (SELECT count(*) FROM "PracticeJudgeRuntime"),
  (SELECT count(*) FROM "PracticeJob");
SQL
}
[[ "$(readCounts)" == '11|0|0' ]] || { echo 'Expected 11 migrated, no runtime/job fixtures' >&2; exit 1; }
echo 'PASS: fresh full migration chain and explicitly disabled judge (no runtime or practice jobs).'
export NODE_ENV=development
PLAYWRIGHT_TEST_MATCH='**/phase1.spec.ts' pnpm exec playwright test tests/e2e/phase1.spec.ts
[[ "$(readCounts)" == '11|0|0' ]] || { echo 'Legacy browser must not run or admit practice jobs' >&2; exit 1; }
echo 'PASS: focused actual legacy browser with 11 migrations and disabled practice; prior judge/restore evidence separate.'
