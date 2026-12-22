type Read = { signal: AbortSignal; current: () => boolean }
type Flight = { scope: string; controller: AbortController; promise: Promise<void> }

// Per mounted view only. No persisted response or identity cache. React's
// development effect replay may release then mount the same scope synchronously;
// coalesce that single mount lifecycle without retaining data after disposal.
export function createDetailReadGate() {
  let scope: string | null = null
  let generation = 0
  let flight: Flight | null = null

  function invalidate() {
    const previous = flight
    flight = null
    previous?.controller.abort()
  }

  function mount(nextScope: string) {
    if (scope !== nextScope) {
      invalidate()
      scope = nextScope
    }
    const mounted = ++generation
    return () => {
      queueMicrotask(() => {
        if (generation !== mounted) return
        scope = null
        invalidate()
      })
    }
  }

  function read(nextScope: string, replace: boolean, task: (read: Read) => Promise<void>): Promise<void> {
    if (scope !== nextScope || !nextScope) return Promise.resolve()
    if (flight && !replace) return flight.promise
    if (flight) invalidate()
    const controller = new AbortController()
    const next: Flight = { scope: nextScope, controller, promise: Promise.resolve() }
    const current = () => flight === next && scope === nextScope && !controller.signal.aborted
    next.promise = Promise.resolve().then(async () => {
      if (current()) await task({ signal: controller.signal, current })
    }).finally(() => {
      if (flight === next) flight = null
    })
    flight = next
    return next.promise
  }

  return { mount, read }
}
