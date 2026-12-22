import type { PrismaClient } from '@codeforge/db'
import { legacyPublicProblem } from '../clubs/authority.js'
import { HttpError, notFound } from '../errors.js'

const unavailable = () => new HttpError(503, 'RECORDED_SOLVE_UNAVAILABLE', 'Recorded solve could not be verified')

// Historical recorded solve, not a current-version award, rank, points or
// completion of today's challenge. Pending rejudges do not erase the latest
// terminal outcome; completed retractions/mismatches fail closed.
export async function readRecordedSolve(db: PrismaClient, ownerId: string, problemId: string) {
  try {
    return await db.$transaction(async tx => {
      // One consistent snapshot and no writes, including no ledger repair.
      await tx.$executeRaw`SET TRANSACTION READ ONLY`
      const publicProblem = legacyPublicProblem()
      const problem = await tx.problem.findFirst({
        where: { id: problemId, ...publicProblem },
        select: { id: true },
      })
      if (!problem) throw notFound('PROBLEM_NOT_FOUND', 'Problem not found')

      const receipt = await tx.practiceSolve.findUnique({
        where: { ownerId_problemId: { ownerId, problemId } },
        select: { jobId: true },
      })
      if (!receipt) return { status: 'NO_RECORDED_SOLVE' as const }

      const scoped = {
        ownerId, scope: 'PRACTICE', contestId: null, kind: 'SUBMIT', state: 'TERMINAL',
        version: { problemId, problem: publicProblem },
      }
      const job = await tx.practiceJob.findFirst({
        where: { ...scoped, id: receipt.jobId, verdict: 'ACCEPTED', privateResult: { path: ['executed'], equals: true } },
        select: { id: true, originJobId: true, generation: true, finishedAt: true },
      })
      if (!job || !job.finishedAt || job.generation < 1 ||
          ((job.generation === 1) !== (job.originJobId === null)) ||
          job.originJobId === job.id) throw unavailable()

      // Verify the receipt still points to the latest TERMINAL generation of
      // that logical submission. Pending or failed-to-execute rejudge does
      // not silently retract the existing historical terminal verdict.
      const origin = job.originJobId ?? job.id
      const latest = await tx.practiceJob.findFirst({
        where: { ...scoped, OR: [{ id: origin }, { originJobId: origin }] },
        orderBy: [{ generation: 'desc' }, { id: 'desc' }],
        select: { id: true, verdict: true },
      })
      if (!latest || latest.id !== job.id || latest.verdict !== 'ACCEPTED') throw unavailable()
      return { status: 'RECORDED_ACCEPTED' as const }
    }, { isolationLevel: 'RepeatableRead', maxWait: 2000, timeout: 4000 })
  } catch (error) {
    if (error instanceof HttpError) throw error
    throw unavailable()
  }
}
