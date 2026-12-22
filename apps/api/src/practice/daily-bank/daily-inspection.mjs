import { selectDailyCandidate, queryForDailyBank } from './daily-bank.mjs'

// Internal source-only inspection. Not imported by the API, scheduler, or
// public capabilities. No path here creates, publishes, or withdraws anything.
const MAX_HISTORY = 3660
const HASH = /^[0-9a-f]{64}$/
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const date = value => value instanceof Date && Number.isFinite(value.valueOf()) && value.valueOf() >= 0
const id = value => typeof value === 'string' && ID.test(value) &&
  value !== '00000000-0000-0000-0000-000000000000'
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const hashValue = value => typeof value === 'string' && HASH.test(value)
const dayOf = value => date(value) ? value.toISOString().slice(0, 10) : null
const unavailable = (reason, day = null) => Object.freeze({
  status: 'UNAVAILABLE', reason, day, publicExposure: false, canSchedule: false,
})
const verifiedActor = (actor, expectedId, roles, now) =>
  actor?.id === expectedId && roles.includes(actor.role) && actor.isBanned === false &&
  date(actor.emailVerifiedAt) && actor.emailVerifiedAt <= now

function verifiedBinding(runtime, binding, now) {
  // A self-consistent DB runtime row is not independent isolation authority.
  // Only an injected, trusted server-side verifier may supply this binding.
  // No production verifier is wired by this module. The verifier must check
  // signed/authorized certification and revocation independently of runtime.
  return object(binding) && binding.status === 'VERIFIED_RUNTIME_BINDING' &&
    typeof binding.bindingId === 'string' && binding.bindingId.length > 0 && binding.bindingId.length <= 200 &&
    binding.runtimeId === runtime.id && binding.policyHash === runtime.policyHash &&
    binding.evidenceHash === runtime.evidenceHash &&
    date(binding.verifiedAt) && binding.verifiedAt <= now &&
    date(binding.expiresAt) && binding.expiresAt > now &&
    binding.expiresAt <= runtime.expiresAt
}

async function checkRuntime(tx, now, verifyRuntimeBinding, validation) {
  if (typeof verifyRuntimeBinding !== 'function') return null
  const runtime = await tx.practiceJudgeRuntime.findFirst({
    where: { expiresAt: { gt: now } },
    orderBy: [{ heartbeatAt: 'desc' }, { id: 'asc' }],
    select: { id: true, policy: true, policyHash: true, evidenceHash: true,
      verifiedAt: true, heartbeatAt: true, expiresAt: true },
  })
  if (!runtime || typeof runtime.id !== 'string' || !runtime.id ||
      !object(runtime.policy) || !hashValue(runtime.policyHash) || !hashValue(runtime.evidenceHash) ||
      validation.hash(validation.canonical(runtime.policy)) !== runtime.policyHash ||
      !date(runtime.verifiedAt) || !date(runtime.heartbeatAt) || !date(runtime.expiresAt) ||
      runtime.verifiedAt > runtime.heartbeatAt || runtime.heartbeatAt > now || runtime.expiresAt <= now) return null
  // The dependency is code owned by the trusted server, never values or a
  // callback supplied through an HTTP request. It may read this tx only.
  const binding = await verifyRuntimeBinding(tx, structuredClone(runtime), new Date(now.valueOf()))
  if (!verifiedBinding(runtime, binding, now)) return null
  return { policyHash: runtime.policyHash, expiresAt: binding.expiresAt }
}

const actorSelect = { id: true, role: true, emailVerifiedAt: true, isBanned: true }

/** Read-only private operator inspection; does not authorize a later write.
 * No HTTP entry point, default no authority. A future writer must redo every
 * check with fresh server time and runtime binding inside its own transaction.
 */
export async function inspectDailyAssignmentGate(db, actorId, dependencies = {}) {
  if (!id(actorId)) return unavailable('OPERATOR_REQUIRED')
  let observedDay = null
  try {
    return await db.$transaction(async tx => {
      // Static transaction command; enforce DB read-only, not merely a convention.
      await tx.$executeRaw`SET TRANSACTION READ ONLY`
      const clock = await tx.$queryRaw`SELECT statement_timestamp() AS "now"`
      const now = Array.isArray(clock) && clock.length === 1 ? clock[0]?.now : null
      const day = dayOf(now)
      if (!day) return unavailable('CLOCK_UNAVAILABLE')
      observedDay = day
      const operator = await tx.user.findUnique({ where: { id: actorId }, select: actorSelect })
      if (!verifiedActor(operator, actorId, ['ADMIN', 'SUPER_ADMIN'], now)) return unavailable('OPERATOR_REQUIRED')
      const { verifyRuntimeBinding, validation } = dependencies ?? {}
      if (typeof validation?.canonical !== 'function' || typeof validation?.hash !== 'function' ||
          typeof validation?.validateVersion !== 'function') return unavailable('NO_REVIEWED_VALIDATION_ADAPTER', day)
      const binding = await checkRuntime(tx, now, verifyRuntimeBinding, validation)
      if (!binding) return unavailable('NO_VERIFIED_RUNTIME_BINDING', day)
      const { policyHash } = binding
      const dayOpen = new Date(day + 'T00:00:00.000Z')
      // Preserve all reservations, including tombstoned rows. Never load only an
      // active subset. Legacy rows are not version-bound and cannot be activated.
      const legacy = await tx.dailyChallenge.findMany({
        select: { date: true, problemId: true }, orderBy: { date: 'asc' }, take: MAX_HISTORY + 1,
      })
      const current = await tx.dailyPracticeAssignment.findMany({
        select: { day: true, problemId: true, withdrawal: { select: { assignmentId: true } } },
        orderBy: { day: 'asc' }, take: MAX_HISTORY + 1,
      })
      if (!Array.isArray(legacy) || !Array.isArray(current) || legacy.length + current.length > MAX_HISTORY)
        return unavailable('SNAPSHOT_TOO_LARGE_OR_INCOMPLETE', day)
      const history = [...legacy, ...current.map(row => ({ date: row.day, problemId: row.problemId }))]
      // Validate overlap and canonical reservations before querying candidate bank.
      const days = new Set(), problems = new Set()
      for (const [index, row] of history.entries()) {
        const rowDay = dayOf(row?.date)
        if (!rowDay || row.date.valueOf() !== new Date(rowDay + 'T00:00:00.000Z').valueOf() ||
            !id(row.problemId) || days.has(rowDay) || (index >= legacy.length && problems.has(row.problemId)))
          return unavailable('INVALID_HISTORY', day)
        days.add(rowDay)
        problems.add(row.problemId)
      }
      if (legacy.some(row => dayOf(row.date) === day)) return unavailable('LEGACY_DAY_RESERVED', day)
      const existing = current.find(row => dayOf(row.day) === day)
      if (existing) return unavailable(existing.withdrawal ? 'DAY_WITHDRAWN' : 'DAY_RESERVED', day)
      const rows = await tx.practiceVersion.findMany(queryForDailyBank(day))
      const chosen = selectDailyCandidate({ now, policyHash, rows, history })
      if (chosen.status !== 'PRIVATE_CANDIDATE_ONLY') return unavailable(chosen.reason, day)
      // Re-read the exact selected version, including private package only for
      // internal validation. It is never returned, logged, executed, or exposed.
      const v = await tx.practiceVersion.findUnique({
        where: { id: chosen.immutableVersionId },
        select: { id: true, number: true, problemId: true, authorId: true, reviewerId: true,
          packageHash: true, package: true, validation: true, status: true, rightsBasis: true,
          approvedAt: true, publishedAt: true, withdrawnAt: true,
          problem: { select: { id: true, ownerClubId: true, isPublic: true, status: true,
            version: true, slug: true, title: true, difficultyBand: true, tags: true } },
        },
      })
      if (!v || v.id !== chosen.immutableVersionId || v.problemId !== chosen.problemId)
        return unavailable('RELEASE_NOT_CURRENT', day)
      const exact = selectDailyCandidate({ now, policyHash, rows: [v], history })
      if (exact.status !== 'PRIVATE_CANDIDATE_ONLY' || exact.immutableVersionId !== chosen.immutableVersionId)
        return unavailable('RELEASE_NOT_CURRENT', day)
      const reviewer = await tx.user.findUnique({ where: { id: v.reviewerId }, select: actorSelect })
      if (!id(v.reviewerId) || v.reviewerId === v.authorId ||
          !verifiedActor(reviewer, v.reviewerId, ['REVIEWER', 'ADMIN', 'SUPER_ADMIN'], now))
        return unavailable('REVIEWER_NOT_VERIFIED', day)
      const audits = await tx.auditLog.findMany({
        where: { action: 'practice.publish', target: v.id, actorId: v.reviewerId },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], take: 2,
        select: { id: true, action: true, target: true, actorId: true, createdAt: true, payload: true },
      })
      // Do not guess among duplicate publish receipts or accept later/fake audits.
      const audit = Array.isArray(audits) && audits.length === 1 ? audits[0] : null
      if (!audit || !id(audit.id) || audit.action !== 'practice.publish' ||
          audit.target !== v.id || audit.actorId !== v.reviewerId ||
          !date(audit.createdAt) || audit.createdAt > dayOpen || audit.createdAt > now ||
          !object(audit.payload) || audit.payload.rightsConfirmed !== true ||
          audit.payload.packageHash !== v.packageHash || audit.payload.policyHash !== policyHash ||
          audit.payload.rightsBasis !== v.rightsBasis)
        return unavailable('PUBLICATION_EVIDENCE_INVALID', day)
      // Re-use the real package parser, canonical hash and reference job
      // verification used by contest publication. Also reject missing/extra
      // validation job identities instead of silently accepting a partial set.
      try {
        await validation.validateVersion({ practiceJob: { findMany: async args => {
          const jobs = await tx.practiceJob.findMany({ ...args, select: {
            id: true, versionId: true, kind: true, scope: true, state: true, verdict: true,
            language: true, sourceHash: true, policy: true, privateResult: true,
          } })
          const expected = new Set(v.validation.jobs)
          if (!Array.isArray(jobs) || jobs.length !== expected.size ||
              jobs.some(job => !expected.delete(job.id) || job.versionId !== v.id ||
                job.kind !== 'VALIDATE' || job.scope !== 'PRACTICE' || job.state !== 'TERMINAL' ||
                job.verdict !== 'ACCEPTED' || job.privateResult?.executed !== true ||
                !object(job.policy) || job.policy.packageHash !== v.packageHash) || expected.size)
            throw new Error('Incomplete reference-validation job identities')
          // Explicitly bind every job's policy, not only one job per reference.
          for (const job of jobs) {
            const { packageHash, ...runtime } = job.policy
            if (validation.hash(validation.canonical(runtime)) !== policyHash) throw new Error('Validation policy mismatch')
          }
          return jobs
        } } }, v, policyHash)
      } catch {
        return unavailable('REFERENCE_VALIDATION_UNAVAILABLE', day)
      }
      // Detect passing midnight during inspection. This is a new statement time,
      // not the transaction timestamp (which remains fixed).
      const endClock = await tx.$queryRaw`SELECT statement_timestamp() AS "now"`
      const end = Array.isArray(endClock) && endClock.length === 1 ? endClock[0]?.now : null
      if (!date(end) || end < now || dayOf(end) !== day) return unavailable('UTC_DAY_CHANGED')
      if (binding.expiresAt <= end) return unavailable('NO_VERIFIED_RUNTIME_BINDING', day)
      // Never return secrets, private package, raw audit, reviewer details,
      // validation jobs/evidence or a claim that scheduling is authorized.
      return Object.freeze({ status: 'READY_FOR_OPERATOR_REVIEW', day, timeZone: 'UTC',
        problemId: exact.problemId, immutableVersionId: exact.immutableVersionId,
        version: exact.version, slug: exact.slug, title: exact.title,
        difficultyBand: exact.difficultyBand, preferredTopic: chosen.preferredTopic,
        topicFallback: chosen.topicFallback, publicExposure: false, canSchedule: false })
    }, { isolationLevel: 'Serializable', timeout: 10000 })
  } catch {
    // No exception payload, raw query, package or private error exposed.
    return unavailable('STORE_UNAVAILABLE', observedDay)
  }
}
