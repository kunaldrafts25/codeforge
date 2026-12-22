export type RecentPractice = {
  id: string
  kind: 'RUN' | 'SUBMIT'
  language: string
  state: string
  verdict: string | null
  createdAt: string
}
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i
const statusToken = /^[A-Z][A-Z0-9_]{0,63}$/

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown> : undefined
}

/** Only the bounded, owner-scoped history summary; never store source or private results. */
export function parseRecentPractice(value: unknown): RecentPractice[] {
  const page = record(value)
  if (!page || page.page !== 1 || !Array.isArray(page.rows) || page.rows.length > 5)
    throw new Error('Practice summary unavailable')
  const seen = new Set<string>()
  return page.rows.map(raw => {
    const row = record(raw)
    if (!row || typeof row.id !== 'string' || !uuid.test(row.id) || seen.has(row.id) ||
        (row.kind !== 'RUN' && row.kind !== 'SUBMIT') ||
        typeof row.language !== 'string' || !/^[a-zA-Z0-9_+#.-]{1,32}$/.test(row.language) ||
        typeof row.state !== 'string' || !statusToken.test(row.state) ||
        (row.verdict !== null && (typeof row.verdict !== 'string' || !statusToken.test(row.verdict))) ||
        typeof row.createdAt !== 'string' || row.createdAt.length > 40 || !Number.isFinite(Date.parse(row.createdAt)))
      throw new Error('Practice summary unavailable')
    seen.add(row.id)
    return { id:row.id, kind:row.kind, language:row.language, state:row.state, verdict:row.verdict, createdAt:row.createdAt }
  })
}

export function practiceLabel(item: RecentPractice): string {
  // This is the actual stored status or verdict, not an inferred solve.
  const label = item.verdict ?? item.state
  return label.charAt(0) + label.slice(1).toLowerCase().replaceAll('_', ' ')
}

export function accountTotal(value: unknown): string {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? String(value) : 'Unavailable'
}
