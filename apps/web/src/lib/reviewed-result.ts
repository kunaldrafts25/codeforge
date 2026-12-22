import { isUtcInstant } from './contest-discovery'
import { quizOutcomeLabel } from './quiz-result'

type Outcome = 'CORRECT'|'INCORRECT'|'UNANSWERED'|'UNAVAILABLE'
export type ReviewedResult = {
  title: string
  rawScore: number | null
  maxScore: number
  submittedAt: string
  responses: { questionId: string; outcome: Outcome; pointsAwarded: number }[]
}
const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n)

export function parseReviewedResult(value: unknown): ReviewedResult {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Result unavailable')
  const v = value as Record<string, unknown>
  if (typeof v.title !== 'string' || !v.title.trim() || (v.rawScore !== null && !finite(v.rawScore)) ||
      !finite(v.maxScore) || v.maxScore < 0 || !isUtcInstant(v.submittedAt) || !Array.isArray(v.responses))
    throw new Error('Result unavailable')
  const seen = new Set<string>()
  const responses = v.responses.map((entry: unknown) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw new Error('Result unavailable')
    const row = entry as Record<string, unknown>
    if (typeof row.questionId !== 'string' || !row.questionId || seen.has(row.questionId) || !finite(row.pointsAwarded))
      throw new Error('Result unavailable')
    seen.add(row.questionId)
    const outcome: Outcome = row.outcome === 'CORRECT' || row.outcome === 'INCORRECT' || row.outcome === 'UNANSWERED'
      ? row.outcome : 'UNAVAILABLE'
    return { questionId: row.questionId, outcome, pointsAwarded: row.pointsAwarded }
  })
  return { title: v.title, rawScore: v.rawScore, maxScore: v.maxScore, submittedAt: v.submittedAt, responses }
}

export function resultBreakdown(result: ReviewedResult) {
  const counts: Record<Outcome, number> = { CORRECT: 0, INCORRECT: 0, UNANSWERED: 0, UNAVAILABLE: 0 }
  for (const row of result.responses) counts[row.outcome]++
  return (Object.keys(counts) as Outcome[]).map(outcome => ({
    outcome, label: quizOutcomeLabel(outcome), count: counts[outcome]
  }))
}
