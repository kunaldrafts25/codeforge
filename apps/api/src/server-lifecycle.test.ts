import Fastify from 'fastify'
import pino from 'pino'
import { type ZodTypeProvider, serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod'
import { z } from 'zod'
import { createServer } from 'node:net'
import { Server as SocketServer } from 'socket.io'
import { test } from 'vitest'
import { startServerLifecycle } from './server-lifecycle.js'

function equal(actual: unknown, expected: unknown): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected))
    throw new Error('Unexpected synthetic lifecycle result')
}
function check(condition: boolean): void {
  if (!condition) throw new Error('Synthetic lifecycle assertion failed')
}
async function rejects(run: () => Promise<unknown>, predicate: (error: unknown) => boolean) {
  try {
    await run()
  } catch (error) {
    check(predicate(error))
    return
  }
  throw new Error('Expected lifecycle rejection')
}
const loopback = { host: '127.0.0.1', port: 0 }

test('old ordering cannot register a hook after Fastify ready', async () => {
  const app = Fastify()
  // Reproduce buildApp's awaited plugin registration before ready().
  await app.register(async instance => { instance.get('/health', async () => ({ ok: true })) })
  await app.ready()
  try {
    await rejects(
      async () => app.addHook('onClose', async () => {}),
      error => (error as { code?: string }).code === 'FST_ERR_INSTANCE_ALREADY_LISTENING'
    )
  } finally {
    await app.close()
  }
})

test('actual typed Fastify lifecycle starts once after binding and closes resources once', async () => {
  // Mirror the production HTTP app's concrete logger and provider generics.
  const app = Fastify({ loggerInstance: pino({ level: 'silent' }) })
    .withTypeProvider<ZodTypeProvider>()
  app.setValidatorCompiler(validatorCompiler)
  app.setSerializerCompiler(serializerCompiler)
  const events: string[] = []
  app.get('/health', { schema: { response: { 200: z.object({ ok: z.literal(true) }) } } },
    async () => ({ ok: true as const }))
  const dependencies = {
    attachSockets: () => {
      check(!app.server.listening)
      events.push('attach')
      return () => { events.push('socket-stop') }
    },
    startSettlements: () => {
      check(app.server.listening)
      events.push('worker-start')
      return async () => { events.push('worker-stop') }
    },
    reportCleanupError: () => { events.push('error') },
  }
  try {
    const address = await startServerLifecycle(app, loopback, dependencies)
    check(address.startsWith('http://127.0.0.1:'))
    const response = await app.inject({ method: 'GET', url: '/health' })
    equal(response.json(), { ok: true })
    await rejects(() => startServerLifecycle(app, loopback, dependencies),
      error => error instanceof Error && /already started/.test(error.message))
    check(app.server.listening)
    equal(events, ['attach', 'worker-start'])
  } finally {
    await app.close()
  }
  equal(events, ['attach', 'worker-start', 'worker-stop', 'socket-stop'])
  check(!app.server.listening)
})

test('bind failure closes socket resources without starting worker', async () => {
  const occupied = createServer()
  await new Promise<void>((resolve, reject) => {
    occupied.once('error', reject)
    occupied.listen(0, '127.0.0.1', resolve)
  })
  const address = occupied.address()
  if (!address || typeof address === 'string') throw new Error('Expected ephemeral port')
  const app = Fastify()
  const events: string[] = []
  try {
    await rejects(() => startServerLifecycle(app, { ...loopback, port: address.port }, {
      attachSockets: () => { events.push('attach'); return () => { events.push('socket-stop') } },
      startSettlements: () => { events.push('worker-start'); return () => {} },
      reportCleanupError: () => { events.push('error') },
    }), error => (error as { code?: string }).code === 'EADDRINUSE')
    equal(events, ['attach', 'socket-stop'])
    check(!app.server.listening)
  } finally {
    await new Promise<void>(resolve => occupied.close(() => resolve()))
    await app.close()
  }
})

test('worker startup failure unwinds HTTP and socket resources', async () => {
  const app = Fastify()
  const events: string[] = []
  const failure = new Error('synthetic worker initialization failure')
  await rejects(() => startServerLifecycle(app, loopback, {
    attachSockets: () => { events.push('attach'); return () => { events.push('socket-stop') } },
    startSettlements: () => { events.push('worker-start'); throw failure },
    reportCleanupError: () => { events.push('error') },
  }), error => error === failure)
  check(!app.server.listening)
  equal(events, ['attach', 'worker-start', 'socket-stop'])
})

test('close waits for active settlement stop despite socket cleanup failure', async () => {
  const app = Fastify()
  let release!: () => void
  const active = new Promise<void>(resolve => { release = resolve })
  let stopCalled = false
  let errors = 0
  await startServerLifecycle(app, loopback, {
    attachSockets: () => () => { throw new Error('synthetic socket cleanup failure') },
    startSettlements: () => () => { stopCalled = true; return active },
    reportCleanupError: () => { errors++ },
  })
  let closed = false
  const closing = app.close().then(() => { closed = true })
  try {
    // A bounded observation of the actual close hook, not a timing benchmark.
    for (let i = 0; i < 100 && !stopCalled; i++)
      await new Promise<void>(resolve => setImmediate(resolve))
    check(stopCalled)
    check(!closed)
  } finally {
    release()
    await closing
  }
  check(closed && !app.server.listening)
  equal(errors, 1)
})

test('actual Socket.IO transport closes without closing Fastify HTTP twice', async () => {
  const app = Fastify()
  let io: SocketServer | undefined
  let socketStops = 0
  try {
    const address = await startServerLifecycle(app, loopback, {
      attachSockets: server => {
        const sockets = new SocketServer(server)
        io = sockets
        return () => {
          socketStops++
          sockets.disconnectSockets(true)
          sockets.engine.close()
        }
      },
      startSettlements: () => () => {},
      reportCleanupError: error => { throw error },
    })
    const response = await fetch(address + '/socket.io/?EIO=4&transport=polling')
    equal(response.status, 200)
    const handshake = await response.text()
    check(handshake.startsWith('0{'))
    equal(io?.engine.clientsCount, 1)
  } finally {
    await app.close()
  }
  equal(socketStops, 1)
  equal(io?.engine.clientsCount, 0)
  check(!app.server.listening)
})
