export type ReviewedTest = {
  slug: string
  title: string
  description: string | null
  durationMinutes: number
  questionCount: number
}

export type JudgeCapability = {
  enabled: boolean
  reason?: string
}

export type PublicResource<T> =
  | { state: 'loading' }
  | { state: 'ready'; data: T }
  | { state: 'error' }

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined
}

function positiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}

// Only render the published assessment projection. A malformed response is
// unavailable, not an empty catalog; never fabricate titles or counts.
export function parseReviewedTests(value: unknown): ReviewedTest[] {
  if (!Array.isArray(value)) throw new Error('Invalid reviewed-test projection')
  const slugs = new Set<string>()
  return value.map(raw => {
    const row = record(raw)
    if (
      !row ||
      typeof row.slug !== 'string' ||
      row.slug.length === 0 ||
      row.slug.length > 128 ||
      !/^[a-zA-Z0-9_-]+$/.test(row.slug) ||
      slugs.has(row.slug) ||
      typeof row.title !== 'string' ||
      !row.title.trim() ||
      (row.description !== null && typeof row.description !== 'string') ||
      !positiveInteger(row.durationMinutes) ||
      !positiveInteger(row.questionCount)
    ) {
      throw new Error('Invalid reviewed-test projection')
    }
    slugs.add(row.slug)
    return {
      slug: row.slug,
      title: row.title,
      description: row.description,
      durationMinutes: row.durationMinutes,
      questionCount: row.questionCount,
    }
  })
}

export function parseJudgeCapability(value: unknown): JudgeCapability {
  const row = record(value)
  if (!row || typeof row.enabled !== 'boolean') throw new Error('Invalid judge capability')
  // The server may also include its policy object. Keep only admission
  // availability and the public reason, never use a client-side policy flag.
  return {
    enabled: row.enabled,
    ...(typeof row.reason === 'string' && row.reason.trim() ? { reason: row.reason } : {}),
  }
}
