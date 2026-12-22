import { describe, expect, it } from 'vitest'
import { createDetailReadGate } from './contest-detail-read'

const tick = () => Promise.resolve()
function pause() {
  let release!: () => void
  const promise = new Promise<void>(resolve => { release = resolve })
  return { promise, release }
}

describe('contest detail request scope', () => {
  it('coalesces effect replay and concurrent refresh, not subsequent reads', async () => {
    const g = createDetailReadGate()
    const hold = pause()
    let calls = 0
    async function task() { calls++; await hold.promise }
    const cleanup = g.mount('contest:owner')
    const one = g.read('contest:owner', false, task)
    cleanup()
    const dispose = g.mount('contest:owner')
    const two = g.read('contest:owner', false, task)
    expect(one).toBe(two)
    await tick()
    expect(calls).toBe(1)
    hold.release()
    await one
    await g.read('contest:owner', false, task)
    expect(calls).toBe(2)
    dispose()
  })

  it('aborts superseded reads and requires current scope before applying', async () => {
    const g = createDetailReadGate()
    const pending = pause()
    const applied: string[] = []
    const cleanup = g.mount('contest:a')
    let signal: AbortSignal | undefined
    const old = g.read('contest:a', false, async read => {
      signal = read.signal
      await pending.promise
      if (read.current()) applied.push('old')
    })
    await tick()
    const fresh = g.read('contest:a', true, async read => {
      if (read.current()) applied.push('fresh')
    })
    expect(signal?.aborted).toBe(true)
    await fresh
    cleanup()
    const dispose = g.mount('contest:b')
    await g.read('contest:a', false, async () => { applied.push('wrong scope') })
    await g.read('contest:b', false, async read => {
      if (read.current()) applied.push('new owner')
    })
    pending.release()
    await old
    expect(applied).toEqual(['fresh', 'new owner'])
    dispose()
  })

  it('aborts a genuinely unmounted pending read and ignores late results', async () => {
    const g = createDetailReadGate()
    const hold = pause()
    const dispose = g.mount('contest:guest')
    let aborted = false
    let applied = false
    const request = g.read('contest:guest', false, async read => {
      await hold.promise
      aborted = read.signal.aborted
      applied = read.current()
    })
    await tick()
    dispose()
    await tick()
    hold.release()
    await request
    expect(aborted).toBe(true)
    expect(applied).toBe(false)
  })
})
