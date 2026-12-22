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
redis_dir=''
case "${CODEFORGE_NAT_SHARED:-0}" in
  0) ;;
  1) [[ ${CODEFORGE_NAT_EXPERIMENT:-0} == 1 ]] || { echo 'Shared fixture requires experiment opt-in' >&2; exit 1; } ;;
  *) echo 'Invalid shared fixture option' >&2; exit 1 ;;
esac
cleanup() {
  local rc=$?
  trap - EXIT
  "${compose[@]}" down || rc=1
  if [[ "$redis_dir" =~ ^/tmp/codeforge-nat-redis-[A-Za-z0-9]+$ ]]; then rm -rf -- "$redis_dir" || rc=1; fi
  exit "$rc"
}
trap cleanup EXIT
if [[ ${CODEFORGE_NAT_SHARED:-0} == 1 ]]; then
  umask 077
  redis_dir="$(mktemp -d /tmp/codeforge-nat-redis-XXXXXXXX)"
  export CODEFORGE_NAT_REDIS_CONFIG="$redis_dir"
  export CODEFORGE_NAT_REDIS_CONTROL_PASSWORD="$(openssl rand -hex 32)"
  export CODEFORGE_NAT_REDIS_PASSWORD="$(openssl rand -hex 32)"
  fixture_digest="$(printf '%s' "$CODEFORGE_NAT_REDIS_PASSWORD" | sha256sum | cut -d' ' -f1)"
  control_digest="$(printf '%s' "$CODEFORGE_NAT_REDIS_CONTROL_PASSWORD" | sha256sum | cut -d' ' -f1)"
  cat >"$redis_dir/redis.conf" <<'CONF'
port 6379
bind 0.0.0.0
protected-mode yes
aclfile /etc/redis/users.acl
save ""
appendonly no
maxmemory 64mb
maxmemory-policy noeviction
CONF
  printf 'user default reset off\nuser fixture on #%s ~cf:nat-fixture:* +auth +hello +ping +client|setinfo +client|setname +eval +get +set +incr +pttl +time +zremrangebyscore +zscore +zcard +zadd\nuser control on #%s ~cf:nat-fixture:* +@all\n' \
    "$fixture_digest" "$control_digest" >"$redis_dir/users.acl"
  chmod 444 "$redis_dir/redis.conf" "$redis_dir/users.acl"
  compose+=(-f docker-compose.nat-shared.yml)
  "${compose[@]}" up -d --wait postgres redis
  redis_address="$("${compose[@]}" port redis 6379)"
  [[ $redis_address =~ ^127\.0\.0\.1:([0-9]+)$ ]] || { echo 'Expected disposable loopback Redis port' >&2; exit 1; }
  export CODEFORGE_NAT_REDIS_PORT="${BASH_REMATCH[1]}"
  export CODEFORGE_NAT_REDIS_PROJECT="$project"
else
  "${compose[@]}" up -d --wait postgres
fi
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
  1) if [[ ${CODEFORGE_NAT_SHARED:-0} == 1 ]]; then fixture=verify-identity-nat-shared.ts; else fixture=verify-identity-nat-experiment.ts; fi ;;
  *) echo 'Invalid fixture experiment option' >&2; exit 1 ;;
esac
pnpm --filter @codeforge/api exec tsx "scripts/$fixture"
[[ "$(readCounts)" == '11|0|0' ]] || { echo 'Fixture must not admit or run jobs' >&2; exit 1; }
echo 'PASS: guarded synthetic admission fixture; no live traffic or production policy change.'
