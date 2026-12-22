#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
# Focused full actual Phase 3 browser lifecycle. Prior independent
# 100-submission/restore qualification is separate and unchanged.
[[ $# == 0 && ${CODEFORGE_PHASE3_BROWSER_FIXTURE:-} == 1 ]] || {
  echo 'Explicit disposable Phase 3 browser fixture opt-in required' >&2; exit 1;
}
if [[ ${GITHUB_ACTIONS:-false} == true ]]; then
  [[ ${GITHUB_EVENT_NAME:-} == push && ${GITHUB_REPOSITORY:-} == kunaldrafts25/codeforge &&
     ${GITHUB_REF:-} == refs/heads/develop/codeforge-campus ]] || exit 1
fi
unset DOCKER_CONTEXT DOCKER_HOST DOCKER_TLS_VERIFY DOCKER_CERT_PATH
export DOCKER_HOST=unix:///var/run/docker.sock
[[ ${FORGE_JUDGE_ENGINE:-} =~ ^codeforge-p2-engine-[a-f0-9]{24}$ &&
   ${FORGE_TOOLCHAIN_IMAGE:-} =~ ^sha256:[a-f0-9]{64}$ ]] || {
  echo 'Fresh disposable judge and immutable toolchain required' >&2; exit 1;
}
[[ "$(docker inspect --format '{{index .Config.Labels "codeforge.disposable"}}' "$FORGE_JUDGE_ENGINE" 2>/dev/null)" == phase2-judge ]] || {
  echo 'Disposable judge label required' >&2; exit 1;
}
# Verify actual boundary before starting any fixture application or database.
pnpm --filter @codeforge/judge-worker run doctor
unset FORGE_TEST_FAULT FORGE_TEST_JOB FORGE_TEST_POSTGRES PLAYWRIGHT_TEST_MATCH
suffix="$(openssl rand -hex 16)"
project="codeforge-phase3-browser-$suffix"
database="phase2_$suffix"
export PHASE2_POSTGRES_PASSWORD="$(openssl rand -hex 32)"
compose=(docker compose -p "$project" -f docker-compose.phase2.yml)
worker_pid=''
worker_log=''
blob_root=''
stopWorker() {
  if [[ -n "$worker_pid" ]]; then
    kill "$worker_pid" 2>/dev/null || true
    for attempt in {1..15}; do
      kill -0 "$worker_pid" 2>/dev/null || break
      sleep 1
    done
    kill -KILL "$worker_pid" 2>/dev/null || true
    wait "$worker_pid" 2>/dev/null || true
    worker_pid=''
  fi
}
cleanup() {
  local rc=$?
  trap - EXIT
  stopWorker
  "${compose[@]}" down || rc=1
  # Only fixture-created temp files/directories, never inherited paths.
  if [[ "$worker_log" =~ ^/tmp/codeforge-browser-worker-[A-Za-z0-9]+\.log$ ]]; then
    rm -f -- "$worker_log" || rc=1
  fi
  if [[ "$blob_root" =~ ^/tmp/codeforge-browser-blobs-[A-Za-z0-9]+$ ]]; then
    rm -rf -- "$blob_root" || rc=1
  fi
  # The enclosing setup owns the disposable engine and must clean it up.
  exit "$rc"
}
trap cleanup EXIT
worker_log="$(mktemp /tmp/codeforge-browser-worker-XXXXXXXX.log)"
blob_root="$(mktemp -d /tmp/codeforge-browser-blobs-XXXXXXXX)"
"${compose[@]}" up -d --wait postgres
address="$("${compose[@]}" port postgres 5432)"
[[ $address =~ ^127\.0\.0\.1:([0-9]+)$ ]] || { echo 'Expected disposable loopback port' >&2; exit 1; }
printf -v DATABASE_URL 'postgresql://%s:%s@127.0.0.1:%s/%s' phase2 "$PHASE2_POSTGRES_PASSWORD" "${BASH_REMATCH[1]}" "$database"
export DATABASE_URL
export NODE_ENV=test COOKIE_SECURE=false COOKIE_DOMAIN=localhost SEED_DISPOSABLE_DATABASE=1 FORGE_PRACTICE_ENABLED=1 FORGE_CAPACITY=1000
export JWT_SECRET="$(openssl rand -hex 32)" JWT_REFRESH_SECRET="$(openssl rand -hex 32)" CSRF_SECRET="$(openssl rand -hex 32)"
export SEED_ADMIN_PASSWORD="$(openssl rand -hex 24)" SEED_REVIEWER_PASSWORD="$(openssl rand -hex 24)"
export SEED_BLOB_ROOT="$blob_root"
export FRONTEND_URL=http://localhost:3000 ADMIN_URL=http://localhost:3001 PUBLIC_API_URL=http://localhost:5000 NEXT_PUBLIC_API_URL=http://localhost:5000/api
export EMAIL_PROVIDER=sandbox MAIL_SANDBOX_URL=http://127.0.0.1:8025 RESEND_API_KEY='' SENTRY_DSN=''
"${compose[@]}" exec -T postgres createdb -U phase2 "$database"
pnpm --filter @codeforge/db db:generate
pnpm --filter @codeforge/db db:migrate:deploy
pnpm --filter @codeforge/db db:seed
export NODE_ENV=development
node --import ./apps/judge-worker/node_modules/tsx/dist/loader.mjs apps/judge-worker/src/service.ts > "$worker_log" 2>&1 &
worker_pid=$!
ready=0
for attempt in {1..90}; do
  kill -0 "$worker_pid" 2>/dev/null || { echo 'Fixture worker exited before readiness' >&2; exit 1; }
  if grep -q '"event":"judge.ready"' "$worker_log"; then ready=1; break; fi
  sleep 1
done
[[ $ready == 1 ]] || { echo 'Fixture worker readiness timed out' >&2; exit 1; }
# Full mandatory real Phase 3 browser lifecycle from a fresh seeded
# disposable DB; prior independent 100-submission/23-table API restore proof
# is not repeated or substituted. No browser test or judge policy reduction.
echo 'START: focused full Phase 3 real contest browser lifecycle'
PLAYWRIGHT_TEST_MATCH='**/phase3.spec.ts' pnpm exec playwright test tests/e2e/phase3.spec.ts
echo 'PASS: full real Phase 3 browser lifecycle from fresh disposable seed; API capacity/restore separate.'
