#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
[[ $# == 0 && ${CODEFORGE_NAT_FIXTURE:-} == 1 ]] || {
  echo 'Explicit disposable NAT fixture opt-in required' >&2; exit 1;
}
if [[ ${GITHUB_ACTIONS:-} == true ]]; then
  [[ ${GITHUB_EVENT_NAME:-} == push && ${GITHUB_REPOSITORY:-} == kunaldrafts25/codeforge &&
     ${GITHUB_REF:-} == refs/heads/develop/codeforge-campus ]] || {
    echo 'Expected exact CodeForge development push context' >&2; exit 1;
  }
fi
# Never provision a fixture through a remotely configured Docker daemon.
unset DOCKER_CONTEXT DOCKER_HOST DOCKER_TLS_VERIFY DOCKER_CERT_PATH
export DOCKER_HOST=unix:///var/run/docker.sock
[[ -S /var/run/docker.sock ]] || { echo 'Local Docker socket required' >&2; exit 1; }
unset FORGE_JUDGE_ENGINE FORGE_TOOLCHAIN_IMAGE FORGE_TEST_FAULT FORGE_TEST_JOB FORGE_TEST_POSTGRES
suffix="$(openssl rand -hex 16)"
project="codeforge-nat-$suffix"
database="nat_$suffix"
export PHASE2_POSTGRES_PASSWORD="$(openssl rand -hex 32)"
compose=(docker compose -p "$project" -f docker-compose.phase2.yml)
cleanup() {
  local rc=$?
  trap - EXIT
  "${compose[@]}" down || rc=1
  exit "$rc"
}
trap cleanup EXIT
"${compose[@]}" up -d --wait postgres
address="$("${compose[@]}" port postgres 5432)"
[[ $address =~ ^127\.0\.0\.1:([0-9]+)$ ]] || { echo 'Expected disposable loopback port' >&2; exit 1; }
printf -v DATABASE_URL 'postgresql://%s:%s@127.0.0.1:%s/%s' phase2 "$PHASE2_POSTGRES_PASSWORD" "${BASH_REMATCH[1]}" "$database"
export DATABASE_URL
export NODE_ENV=test COOKIE_SECURE=false COOKIE_DOMAIN=localhost SEED_DISPOSABLE_DATABASE=1 FORGE_PRACTICE_ENABLED=0
export CODEFORGE_IDENTITY_RATE_SHADOW=1
export JWT_SECRET="$(openssl rand -hex 32)" JWT_REFRESH_SECRET="$(openssl rand -hex 32)" CSRF_SECRET="$(openssl rand -hex 32)"
export FRONTEND_URL=http://localhost:3000 ADMIN_URL=http://localhost:3001 PUBLIC_API_URL=http://localhost:5000
export EMAIL_PROVIDER=sandbox MAIL_SANDBOX_URL=http://127.0.0.1:8025 RESEND_API_KEY='' SENTRY_DSN=''
"${compose[@]}" exec -T postgres createdb -U phase2 "$database"
pnpm --filter @codeforge/db db:generate
pnpm --filter @codeforge/db db:migrate:deploy
readCounts() {
  "${compose[@]}" exec -T postgres psql -qAt -U phase2 -d "$database" -v ON_ERROR_STOP=1 <<'SQL'
SELECT
 (SELECT count(*) FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL),
 (SELECT count(*) FROM "PracticeJudgeRuntime"),
 (SELECT count(*) FROM "PracticeJob");
SQL
}
[[ "$(readCounts)" == '11|0|0' ]] || { echo 'Expected 11 migrated, no runtime or job fixtures' >&2; exit 1; }
pnpm --filter @codeforge/api typecheck
case "${CODEFORGE_NAT_EXPERIMENT:-0}" in
  0) fixture=verify-identity-nat.ts ;;
  1) fixture=verify-identity-nat-experiment.ts ;;
  *) echo 'Invalid fixture experiment option' >&2; exit 1 ;;
esac
pnpm --filter @codeforge/api exec tsx "scripts/$fixture"
[[ "$(readCounts)" == '11|0|0' ]] || { echo 'Fixture must not admit or run jobs' >&2; exit 1; }
echo 'PASS: guarded synthetic admission fixture; no live traffic or production policy change.'
