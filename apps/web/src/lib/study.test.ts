import { describe, expect, it } from 'vitest'
import { parseJudgeCapability, parseReviewedTests } from './study'

const published = { slug: 'reviewed-fixture', title: 'Reviewed test fixture', description: null, durationMinutes: 15, questionCount: 8 }

describe('student-facing study projections', () => {
  it('preserves reviewed server data without inventing questions or tests', () => {
    expect(parseReviewedTests([published])).toEqual([published])
    expect(parseReviewedTests([])).toEqual([])
    expect(parseReviewedTests([{ ...published, confidential: true }])).toEqual([published])
  })

  it('returns malformed catalog as an error, not a fabricated empty state', () => {
    for (const value of [null, {}, [{ ...published, durationMinutes: 0 }], [{ ...published, questionCount: 1.5 }], [{ ...published, slug: '../private' }], [published, published]]) {
      expect(() => parseReviewedTests(value)).toThrow()
    }
  })

  it('requires a real boolean capability and never exposes returned policy fields', () => {
    expect(parseJudgeCapability({ enabled: false, reason: 'Paused' })).toEqual({ enabled: false, reason: 'Paused' })
    expect(parseJudgeCapability({ enabled: true, policy: { unnecessary: true } })).toEqual({ enabled: true })
    expect(() => parseJudgeCapability({ enabled: 'true' })).toThrow()
    expect(() => parseJudgeCapability({ reason: 'unknown' })).toThrow()
  })
})
