// Run via Node --import tsx from apps/api after dependencies and Prisma
// generation. This smoke harness NEVER migrates/seeds a database itself.
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { validateProofDatabaseUrl } from './local-proof-guard.mjs'

const migrations = Object.freeze([
  "20261001000100_baseline",
  "20261001000200_phase1_quiz_integrity",
  "20261001000300_phase2_practice",
  "20261002000100_phase2_judge_runtime",
  "20261002000200_phase3_contests",
  "20261003000100_phase3_repair",
  "20261003000200_phase3_prevent_manifest_delete",
  "20261016000100_phase3_durable_settlement",
  "20261016000200_phase3_manifest_history",
  "20261016000300_club_authority_foundation"
])

async function main() {
  // Ignore DATABASE_URL inherited from a workspace or production environment.
  // The operator must explicitly supply a dedicated disposable *local* DB.
  const db = validateProofDatabaseUrl(
    process.env.CODEFORGE_LOCAL_PROOF_DATABASE_URL,
    process.env.CODEFORGE_LOCAL_PROOF_CONFIRM
  )
  const mode = process.argv[2] ?? 'smoke'
  if (!['smoke', '--check-unmigrated'].includes(mode) || process.argv.length > 3)
    throw new Error('Local app proof failed at stage: unsupported argument')
  // Reject candidate checkout dotenv files by path existence only; never open
  // their contents. Prisma generation/migration must also use a secret-free
  // checkout. .env.example is not loaded and is intentionally not inspected.
  const repoRoot = fileURLToPath(new URL('../../../', import.meta.url))
  for (const directory of ['', 'apps/api', 'apps/api/prisma', 'packages/db', 'packages/db/prisma']) {
    for (const file of ['.env', '.env.local']) {
      if (existsSync(path.join(repoRoot, directory, file)))
        throw new Error('Local app proof failed at stage: dotenv file present; use a secret-free checkout')
    }
  }
  let stage = 'create isolated process directory'
  let prisma
  let app
  const originalCwd = process.cwd()
  let scratch
  const errors = []
  try {
    scratch = await mkdtemp(path.join(tmpdir(), 'codeforge-local-proof-'))
    // config.ts invokes dotenv.config(); do not run in a checkout containing
    // any dotenv file, and never load or print a real application credential.
    process.chdir(scratch)
    for (const key of [
      'DOTENV_CONFIG_PATH', 'DOTENV_CONFIG_OVERRIDE', 'DOTENV_KEY',
      'SENTRY_DSN', 'SENTRY_AUTH_TOKEN', 'RESEND_API_KEY', 'MAIL_SANDBOX_URL',
      'HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'http_proxy', 'https_proxy', 'all_proxy',
      'NODE_USE_ENV_PROXY', 'NO_PROXY', 'no_proxy',
    ]) delete process.env[key]
    Object.assign(process.env, {
      NODE_ENV: 'test',
      DATABASE_URL: db.databaseUrl,
      REDIS_URL: 'redis://127.0.0.1:1',
      JWT_SECRET: randomBytes(32).toString('hex'),
      JWT_REFRESH_SECRET: randomBytes(32).toString('hex'),
      CSRF_SECRET: randomBytes(32).toString('hex'),
      COOKIE_DOMAIN: '127.0.0.1',
      COOKIE_SECURE: 'false',
      PORT: '5000', // config requires positive; actual listener uses ephemeral port 0.
      FRONTEND_URL: 'http://127.0.0.1:3000',
      ADMIN_URL: 'http://127.0.0.1:3001',
      PUBLIC_API_URL: 'http://127.0.0.1:5000',
      EMAIL_PROVIDER: 'console',
      EMAIL_FROM: 'CodeForge proof <no-reply@example.invalid>',
      SEED_BLOB_ROOT: path.join(scratch, 'local-blobs'),
      FORGE_PRACTICE_ENABLED: '0',
    })
    stage = 'verify database identity, migrations and empty workload'
    ;({ prisma } = await import('@codeforge/db'))
    const [identity] = await prisma.$queryRaw`
      SELECT current_database() AS db, current_user AS role, session_user AS session_role,
             host(inet_server_addr()) AS host, inet_server_port() AS port,
             pg_is_in_recovery() AS recovery,
             (SELECT rolsuper FROM pg_roles WHERE rolname=current_user) AS superuser
    `
    assert(identity && identity.db === db.name && identity.role === db.name &&
      identity.session_role === db.name && identity.host === '127.0.0.1' &&
      identity.port === db.port && identity.recovery === false && identity.superuser === false,
    'Local DB identity mismatch')

    if (mode === '--check-unmigrated') {
      const tables = await prisma.$queryRaw`
        SELECT count(*)::int AS count FROM information_schema.tables
        WHERE table_schema NOT IN ('pg_catalog', 'information_schema')
          AND table_type = 'BASE TABLE'
      `
      assert.equal(tables[0].count, 0, 'Refusing nonempty database')
      console.log('PASS pristine dedicated loopback database; no migration executed')
      return
    }

    const journal = await prisma.$queryRaw`
      SELECT migration_name FROM "_prisma_migrations"
      WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL
      ORDER BY migration_name
    `
    assert.deepEqual(journal.map(row => row.migration_name), migrations)
    const failed = await prisma.$queryRaw`
      SELECT count(*)::int AS count FROM "_prisma_migrations"
      WHERE finished_at IS NULL OR rolled_back_at IS NOT NULL
    `
    assert.equal(failed[0].count, 0)

    // Fail before starting a settlement worker if any critical fixture tables
    // contain domain records. Never run against a local tunnel/proxy or a
    // database used by another process, even if these counts happen to be zero.
    async function assertEmptyWorkload() {
      const counts = await Promise.all([
        prisma.user.count(), prisma.club.count(), prisma.problem.count(),
        prisma.contest.count(), prisma.quizTest.count(), prisma.quizQuestion.count(),
        prisma.submission.count(), prisma.practiceJob.count(), prisma.practiceJudgeRuntime.count(),
        prisma.contestSettlementJob.count(),
      ])
      assert(counts.every(count => count === 0), 'Database contains nonempty proof workload')
    }
    await assertEmptyWorkload()
    console.log('PASS dedicated non-superuser loopback DB, 10 migrations, empty workload')

    stage = 'build real Fastify app and start local server lifecycle'
    // Dynamic imports are mandatory: config and Prisma are initialized at import
    // time. Existing production server.ts binds 0.0.0.0; never import it.
    const { buildApp } = await import('../src/app.ts')
    const { attachSockets } = await import('../src/sockets.ts')
    const { startSettlementWorker } = await import('../src/contests/operations.ts')
    const { startServerLifecycle } = await import('../src/server-lifecycle.ts')
    app = await buildApp()
    app.addHook('onClose', async () => { await prisma.$disconnect() })
    const address = await startServerLifecycle(app, {host: '127.0.0.1', port: 0}, {
      attachSockets: server => {
        const sockets = attachSockets(server)
        return () => { sockets.disconnectSockets(true); sockets.engine.close() }
      },
      startSettlements: () => startSettlementWorker(() => errors.push('settlement')),
      reportCleanupError: () => errors.push('cleanup'),
    })
    const origin = new URL(address)
    assert(origin.protocol === 'http:' && origin.hostname === '127.0.0.1' &&
      Boolean(origin.port), 'Unexpected listener address')

    stage = 'exercise real local HTTP routes without auth or CSRF'
    const request = async (route, options = {}) => {
      const target = new URL(route, origin)
      assert.equal(target.origin, origin.origin, 'Refusing non-loopback target')
      return fetch(target, { ...options, redirect: 'error', signal: AbortSignal.timeout(10_000) })
    }
    const routes = [
      '/api/health', '/api/problems', '/api/contests', '/api/leaderboard',
      '/api/quiz/tests', '/api/practice/capabilities', '/api/auth/csrf',
    ]
    for (const route of routes) {
      const response = await request(route)
      assert.equal(response.status, 200, route)
      const data = await response.json()
      if (route === '/api/health') assert.equal(data.status, 'ok')
      if (route === '/api/practice/capabilities') assert.equal(data.enabled, false)
      console.log('PASS GET', route, 200)
    }
    const anonymous = await request('/api/auth/me')
    assert.equal(anonymous.status, 401)
    await anonymous.arrayBuffer()
    console.log('PASS anonymous GET /api/auth/me 401')

    // Valid synthetic body, no credentials, cookies, or CSRF token. Code text
    // is a non-executable fixture and must never be stored or executed.
    const denied = await request('/api/submissions', {
      method: 'POST',
      headers: {'content-type': 'application/json'},
      body: JSON.stringify({
        problemId: '00000000-0000-4000-8000-000000000001',
        language: 'python',
        code: 'synthetic denied request; not executable',
      }),
    })
    assert.equal(denied.status, 403)
    await denied.arrayBuffer()
    console.log('PASS anonymous no-CSRF POST /api/submissions 403')

    stage = 'real Socket.IO polling handshake and bounded worker opportunity'
    const socket = await request('/socket.io/?EIO=4&transport=polling')
    assert.equal(socket.status, 200)
    assert((await socket.text()).startsWith('0{'))
    console.log('PASS Socket.IO polling handshake 200')
    // Settlement polls once per second; allow an empty-workload opportunity.
    // This is not scheduling precision, load, settlement or judge validation.
    await sleep(1200)
    await assertEmptyWorkload()

    stage = 'clean lifecycle shutdown'
    await app.close()
    assert(!app.server.listening, 'Listener is still open')
    assert.equal(errors.length, 0, 'Worker or cleanup errors observed')
    app = undefined
    console.log('PASS clean shutdown; no judge activated or submission stored')
  } catch {
    // No raw dependency errors/URLs/credentials in the proof receipt.
    throw new Error(`Local app proof failed at stage: ${stage}`)
  } finally {
    try {
      if (app) await app.close()
    } finally {
      try {
        if (prisma) await prisma.$disconnect()
      } finally {
        process.chdir(originalCwd)
        if (scratch) await rm(scratch, {recursive: true, force: true})
      }
    }
  }
}

main().catch(error => {
  // Deliberately print only our own generic stage/guard message. Errors from
  // the actual API logger may still appear; use only synthetic local settings.
  const message = error instanceof Error && (
    error.message.startsWith('Local app proof failed at stage: ') ||
    error.message.startsWith('Explicit disposable-empty-db') ||
    error.message.startsWith('Set CODEFORGE_LOCAL_PROOF_DATABASE_URL') ||
    error.message.startsWith('Invalid local proof database URL') ||
    error.message.startsWith('Refusing database URL')
  ) ? error.message : 'Local proof cleanup failed'
  console.error(message)
  process.exitCode = 1
})
