import { prisma } from '@codeforge/db'
import { buildApp } from './app.js'
import { loadConfig } from './config.js'
import { logger } from './logger.js'
import { attachSockets } from './sockets.js'
import { startSettlementWorker } from './contests/operations.js'
import { startServerLifecycle } from './server-lifecycle.js'

async function main(): Promise<void> {
  const config = loadConfig()
  const app = await buildApp()
  let stopping: Promise<void> | undefined

  const shutdown = () => {
    stopping ??= app.close().catch(error => {
      logger.error({ err: error }, 'Failed to close API server')
      process.exitCode = 1
    })
  }

  // Register close hooks before app.ready(), including signal cleanup and DB
  // disconnection. The lifecycle preClose hook waits for the active poll first.
  app.addHook('onClose', async () => {
    process.removeListener('SIGINT', shutdown)
    process.removeListener('SIGTERM', shutdown)
    await prisma.$disconnect()
  })
  process.once('SIGINT', shutdown)
  process.once('SIGTERM', shutdown)

  await startServerLifecycle(
    app,
    { port: config.PORT, host: '0.0.0.0' },
    {
      attachSockets: server => {
        const sockets = attachSockets(server)
        return () => {
          // Do not call Socket.IO close(), which also closes its HTTP server.
          // Fastify owns that server. Disconnect upgraded transports first.
          sockets.disconnectSockets(true)
          sockets.engine.close()
        }
      },
      startSettlements: () =>
        startSettlementWorker(error => logger.error({ err: error }, 'Contest settlement failed')),
      reportCleanupError: error => {
        logger.error({ err: error }, 'Failed to clean up API lifecycle resource')
        process.exitCode = 1
      },
    }
  )
  logger.info({ port: config.PORT }, 'CodeForge API listening')
}

void main().catch(error => {
  logger.error({ err: error }, 'failed to start server')
  process.exitCode = 1
})
