type SessionRead = { signal: AbortSignal; current: () => boolean }
type Flight = { controller: AbortController; promise: Promise<void> }

// Scoped to one AuthProvider instance and current cookie generation. No
// cached user or result, no cross-provider/shared identity state.
export function createSessionReadGate() {
  let flight: Flight | null = null
  let lifecycle = 0
  let mounted = false
  let mutating = false

  function invalidate() {
    const previous = flight
    flight = null
    previous?.controller.abort()
  }

  function mount() {
    mounted = true
    const generation = ++lifecycle
    return () => queueMicrotask(() => {
      // React dev's synchronous cleanup/replay is the same provider. A true
      // disposal invalidates and aborts; no user state is retained.
      if (generation !== lifecycle) return
      mounted = false
      invalidate()
    })
  }

  function read(task: (read: SessionRead) => Promise<void>): Promise<void> {
    if (!mounted || mutating) return Promise.resolve()
    if (flight) return flight.promise
    const controller = new AbortController()
    const next: Flight = { controller, promise: Promise.resolve() }
    const current = () => mounted && !mutating && flight === next && !controller.signal.aborted
    next.promise = Promise.resolve().then(async () => {
      if (current()) await task({ signal: controller.signal, current })
    }).finally(() => {
      if (flight === next) flight = null
    })
    flight = next
    return next.promise
  }

  // Explicit credential mutations are serialized in invocation order, so
  // overlapping login/logout cannot apply a stale read across cookie writes.
  let mutations = Promise.resolve()
  function mutate(task: () => Promise<void>, after?: () => Promise<void>) {
    const run = mutations.then(async () => {
      if (!mounted) return
      mutating = true
      invalidate()
      try { await task() } finally {
        invalidate()
        mutating = false
      }
      if (mounted && after) await after()
    })
    mutations = run.catch(() => undefined)
    return run
  }
  return { mount, read, mutate }
}
