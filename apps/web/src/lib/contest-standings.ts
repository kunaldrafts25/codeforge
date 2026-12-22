import { ContestScoreboardEntry } from '@codeforge/shared'

type Entry = ReturnType<typeof ContestScoreboardEntry.parse>
type ProblemResult = Entry['problemResults'][string]

export type StandingsData = {
  contest: { id: string; slug: string; title: string; problemLabels: string[] }
  isFrozen: boolean
  frozenAt: string | null
  asOfTime: string
  entries: Entry[]
  total: number
}

export type StandingsState = {
  scope: string
  requestId: number
  status: 'idle' | 'loading' | 'ready' | 'error'
  data: StandingsData | null
  error: string | null
  retryAt: number | null
}
export type StandingsResult =
  | { kind: 'ready'; data: StandingsData }
  | { kind: 'error'; message: string; retainPrevious: boolean; retryAt: number | null }

const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
const dateString = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= 40 && Number.isFinite(Date.parse(value))
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i
const labelPattern = /^[A-Z][0-9]?$/

/** Use the actual shared entry contract (problemResults/penalty/isPending).
 * The full shared response schema currently declares numeric revision while
 * the live endpoint emits an opaque string; the UI does not consume revision.
 * Read only bounded card/board fields and reject wrong contest/malformed data.
 */
export function parseStandings(value: unknown, expectedSlug: string): StandingsData | null {
  if (!object(value) || !object(value.contest) ||
      value.contest.slug !== expectedSlug || typeof value.contest.id !== 'string' || !uuid.test(value.contest.id) ||
      typeof value.contest.title !== 'string' || value.contest.title.length > 200 ||
      !Array.isArray(value.contest.problemLabels) || value.contest.problemLabels.length > 26 ||
      !value.contest.problemLabels.every(label => typeof label === 'string' && labelPattern.test(label)) ||
      new Set(value.contest.problemLabels).size !== value.contest.problemLabels.length ||
      typeof value.isFrozen !== 'boolean' || !dateString(value.asOfTime) ||
      (value.frozenAt !== null && !dateString(value.frozenAt)) || (value.isFrozen && value.frozenAt === null) ||
      !Array.isArray(value.entries) || value.entries.length > 100 ||
      typeof value.total !== 'number' || !Number.isSafeInteger(value.total) || value.total < value.entries.length) return null

  const labelSet = new Set(value.contest.problemLabels)
  const seen = new Set<string>()
  const entries: Entry[] = []
  for (const rawEntry of value.entries) {
    if (!object(rawEntry) || !object(rawEntry.problemResults) || Object.keys(rawEntry.problemResults).length > 26) return null
    const parsed = ContestScoreboardEntry.safeParse(rawEntry)
    if (!parsed.success || seen.has(parsed.data.userId) ||
        Object.keys(parsed.data.problemResults).length > 26 ||
        Object.keys(parsed.data.problemResults).some(label => !labelSet.has(label))) return null
    seen.add(parsed.data.userId)
    entries.push(parsed.data)
  }
  return {
    contest: { id:value.contest.id, slug:expectedSlug, title:value.contest.title,
      problemLabels:[...value.contest.problemLabels] },
    isFrozen:value.isFrozen, frozenAt:value.frozenAt, asOfTime:value.asOfTime,
    entries, total:value.total,
  }
}

export function emptyStandings(scope: string): StandingsState {
  return { scope,requestId:0,status:'idle',data:null,error:null,retryAt:null }
}
export function visibleStandings(state: StandingsState, scope: string): StandingsState {
  return state.scope===scope ? state : emptyStandings(scope)
}
export function beginStandings(state: StandingsState, scope: string, requestId: number): StandingsState {
  return { ...visibleStandings(state,scope),scope,requestId,status:'loading',error:null,retryAt:null }
}
export function finishStandings(state: StandingsState, scope: string, requestId: number, result: StandingsResult): StandingsState {
  if (state.scope!==scope || state.requestId!==requestId) return state
  if (result.kind==='ready') return { ...state,status:'ready',data:result.data,error:null,retryAt:null }
  return { ...state,status:'error',data:result.retainPrevious?state.data:null,
    error:result.message,retryAt:result.retryAt }
}

export function boundedRetrySeconds(value: unknown): number | null {
  if ((typeof value!=='string' && typeof value!=='number') ||
      !/^(?:[1-9]|[1-5][0-9]|60)$/.test(String(value))) return null
  return Number(value)
}

/** Public pre-freeze results remain visible; pending indicates only that a
 * hidden attempt exists, never its count, verdict, time or private content. */
export function problemCell(result: ProblemResult | undefined) {
  if (!result) return { kind:'none' as const,mark:'-',pending:false,solveTimeMinutes:null }
  if (result.solved) return { kind:'solved' as const,
    mark:'+'+(result.attempts>1?String(result.attempts-1):''),pending:result.isPending,
    solveTimeMinutes:result.solveTimeMinutes }
  return { kind:result.attempts>0?'unsolved' as const:'none' as const,
    mark:result.attempts>0?'-'+result.attempts:'-',pending:result.isPending,solveTimeMinutes:null }
}
