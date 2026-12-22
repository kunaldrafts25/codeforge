import { describe, expect, it } from 'vitest'
import { quizOutcomeLabel } from './quiz-result'

describe('aptitude result feedback', () => {
  it('distinguishes skipped answers from graded wrong answers', () => {
    expect(quizOutcomeLabel('CORRECT')).toBe('Correct')
    expect(quizOutcomeLabel('INCORRECT')).toBe('Incorrect')
    expect(quizOutcomeLabel('UNANSWERED')).toBe('Unanswered')
  })

  it('does not fabricate an incorrect result when a grading outcome is unavailable', () => {
    for (const outcome of ['UNAVAILABLE', undefined, null, false, 'UNKNOWN']) {
      expect(quizOutcomeLabel(outcome)).toBe('Result detail unavailable')
    }
  })
})
