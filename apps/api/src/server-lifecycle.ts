import type {
  FastifyBaseLogger,
  FastifyInstance,
  FastifyListenOptions,
  FastifyTypeProvider,
  RawReplyDefaultExpression,
  RawRequestDefaultExpression,
  RawServerDefault,
} from 'fastify'

type Stop = () => void | Promise<void>

export interface ServerLifecycleDependencies {
  attachSockets: (server: FastifyInstance['server']) => Stop
  startSettlements: () => Stop
  reportCleanupError: (error: unknown) => void
}

const started = new WeakSet<object>()

/**
 * Install shutdown hooks before Fastify boots. Attach sockets before binding
 * HTTP, but start the settlement timer only after a successful listen.
 * Each app instance is single-start, including failed/closed instances.
 */
export async function startServerLifecycle<
  Logger extends FastifyBaseLogger,
  Provider extends FastifyTypeProvider,
>(
  app: FastifyInstance<
    RawServerDefault,
    RawRequestDefaultExpression<RawServerDefault>,
    RawReplyDefaultExpression<RawServerDefault>,
    Logger,
    Provider
  >,
  options: FastifyListenOptions,
  dependencies: ServerLifecycleDependencies
): Promise<string> {
  if (started.has(app)) throw new Error('API server lifecycle already started')
  started.add(app)

  let closing = false
  let stopSockets: Stop | undefined
  let stopSettlements: Stop | undefined
  let cleanupPromise: Promise<void> | undefined

  function report(error: unknown): void {
    try {
      dependencies.reportCleanupError(error)
    } catch {
      // A failed logger must not prevent the remaining cleanup or HTTP close.
    }
  }

  function cleanup(): Promise<void> {
    closing = true
    if (!cleanupPromise) {
      // Stop admission of new background work and close upgraded connections
      // before Fastify waits for its HTTP server to drain.
      const stops = [stopSettlements, stopSockets].filter((stop): stop is Stop => !!stop)
      stopSettlements = undefined
      stopSockets = undefined
      cleanupPromise = Promise.allSettled(
        stops.map(stop => Promise.resolve().then(stop))
      ).then(results => {
        for (const result of results) {
          if (result.status === 'rejected') report(result.reason)
        }
      })
    }
    return cleanupPromise
  }

  try {
    app.addHook('preClose', cleanup)
    // Fallback for closing before listening (also idempotent after preClose).
    app.addHook('onClose', cleanup)

    await app.ready()
    if (closing) throw new Error('API server closed during startup')
    stopSockets = dependencies.attachSockets(app.server)
    const address = await app.listen(options)
    if (closing) throw new Error('API server closed during startup')
    stopSettlements = dependencies.startSettlements()
    return address
  } catch (error) {
    // Fastify initialization, listener binding, or worker startup can fail.
    // Preserve the original error and always try to close partial resources.
    await cleanup()
    try {
      await app.close()
    } catch (closeError) {
      report(closeError)
    }
    throw error
  }
}
