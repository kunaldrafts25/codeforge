import { describe, expect, it } from 'vitest'
import { beginRead, finishRead, visibleRead } from './practice-history-read'

describe('private practice history request identity', () => {
  it('does not render a previous page during loading or after failure', () => {
    let current = beginRead<string[]>('alice:page:1', 1)
    current = finishRead(current, 'alice:page:1', 1, ['old page'])
    expect(visibleRead(current, 'alice:page:2')).toMatchObject({ status: 'loading', data: null })
    current = beginRead<string[]>('alice:page:2', 2)
    current = finishRead(current, 'alice:page:2', 2, null)
    expect(current).toMatchObject({ status: 'error', data: null })
  })

  it('distinguishes actual empty history from unavailable history', () => {
    const current = beginRead<string[]>('alice:page:1', 1)
    expect(finishRead(current, 'alice:page:1', 1, [])).toMatchObject({ status: 'ready', data: [] })
    expect(finishRead(current, 'alice:page:1', 1, null)).toMatchObject({ status: 'error', data: null })
  })

  it('drops old account data, late page responses and late selection responses', () => {
    let current = beginRead<string>('alice:job:a', 1)
    current = finishRead(current, 'alice:job:a', 1, 'synthetic private code')
    expect(visibleRead(current, 'bob:job:a').data).toBeNull()
    current = beginRead<string>('alice:job:b', 2)
    expect(finishRead(current, 'alice:job:a', 1, 'late a')).toBe(current)
    current = beginRead<string>('alice:job:b', 3)
    expect(finishRead(current, 'alice:job:b', 2, 'late refresh')).toBe(current)
    expect(finishRead(current, 'alice:job:b', 3, 'current b').data).toBe('current b')
  })
})
