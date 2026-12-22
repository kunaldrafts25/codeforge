import { describe, expect, it } from 'vitest'
import { beginStandings, boundedRetrySeconds, emptyStandings, finishStandings,
  parseStandings, problemCell, visibleStandings } from './contest-standings'

const id = '45c6b835-a2f7-4b32-9b8b-142583337f4f'
const result = { solved:true, attempts:2, penalty:25, solveTimeMinutes:5, isPending:false }
const entry = { userId:id, username:'fixture', displayName:'Fixture', avatarUrl:null,
  rank:1, score:1, penalty:25, problemResults:{ A:result } }
function snapshot(entries: unknown[] = [entry], isFrozen=false) {
  return { contest:{ id, slug:'synthetic', title:'Synthetic', problemLabels:['A'] },
    isFrozen, frozenAt:isFrozen?'2026-01-01T00:10:00Z':null, asOfTime:'2026-01-01T00:15:00Z',
    revision:'opaque', entries,total:entries.length }
}
describe('public contest standings', () => {
  it('renders actual problemResults, penalty and pre-freeze solve information', () => {
    const data = parseStandings(snapshot(), 'synthetic')!
    expect(data.entries[0]).toMatchObject({rank:1,score:1,penalty:25})
    expect(problemCell(data.entries[0]!.problemResults.A)).toEqual({
      kind:'solved',mark:'+1',pending:false,solveTimeMinutes:5,
    })
    expect(problemCell(undefined).mark).toBe('-')
  })
  it('retains only allowed frozen public fields, not hidden submission data', () => {
    const frozen = { ...entry, score:0, penalty:0, hiddenSubmission:'marker',
      problemResults:{ A:{ solved:false, attempts:1, penalty:0, solveTimeMinutes:null,
        isPending:true, hiddenVerdict:'marker' } } }
    const data = parseStandings(snapshot([frozen],true),'synthetic')!
    expect(data.isFrozen).toBe(true)
    expect(JSON.stringify(data)).not.toContain('marker')
    expect(problemCell(data.entries[0]!.problemResults.A)).toEqual({
      kind:'unsolved',mark:'-1',pending:true,solveTimeMinutes:null,
    })
  })
  it('distinguishes genuine empty from loading and rejects wrong shape or scope', () => {
    expect(parseStandings(snapshot([]),'synthetic')?.entries).toEqual([])
    expect(emptyStandings('a').data).toBeNull()
    expect(parseStandings(snapshot([{...entry,problemResults:undefined,problems:{A:result}}]),'synthetic')).toBeNull()
    expect(parseStandings(snapshot(),'other')).toBeNull()
  })
  it('does not leak stale scopes or allow older requests to overwrite a newer board', () => {
    const data = parseStandings(snapshot(),'synthetic')!
    const ready = {kind:'ready' as const,data}
    let state = beginStandings(emptyStandings('a'),'a',1)
    state = finishStandings(state,'a',1,ready)
    expect(visibleStandings(state,'b').data).toBeNull()
    state = beginStandings(state,'b',2)
    expect(finishStandings(state,'a',1,ready)).toBe(state)
    state = beginStandings(state,'b',3)
    expect(finishStandings(state,'b',2,ready)).toBe(state)
    expect(finishStandings(state,'b',3,ready).status).toBe('ready')
  })
  it('marks transient stale snapshots as errors and drops prior data on denial', () => {
    const data = parseStandings(snapshot([]),'synthetic')!
    let state = beginStandings(emptyStandings('a'),'a',1)
    state = finishStandings(state,'a',1,{kind:'ready',data})
    state = beginStandings(state,'a',2)
    state = finishStandings(state,'a',2,{kind:'error',message:'unavailable',retainPrevious:true,retryAt:1000})
    expect(state).toMatchObject({status:'error',data,retryAt:1000})
    state = beginStandings(state,'a',3)
    state = finishStandings(state,'a',3,{kind:'error',message:'denied',retainPrevious:false,retryAt:null})
    expect(state.data).toBeNull()
    expect([1,'60',0,'61','2.5',undefined,'Wed, 01 Jan 2026 00:00:00 GMT'].map(boundedRetrySeconds))
      .toEqual([1,60,null,null,null,null,null])
  })
})
