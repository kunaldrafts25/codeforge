import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import { prisma } from '@codeforge/db'
import { z } from 'zod'
import { readRecordedSolve } from '../practice/recorded-solve.js'

export const recordedSolveRoutes: FastifyPluginAsyncZod = async app => {
  app.get('/recorded-solve/:id', {
    schema: {
      params: z.object({ id: z.string().uuid() }),
      response: { 200: z.object({ status: z.enum(['RECORDED_ACCEPTED','NO_RECORDED_SOLVE']) }) },
    },
    preHandler: [app.requireAuth],
  }, async (request, reply) => {
    reply.header('Cache-Control', 'private, no-store')
    return readRecordedSolve(prisma, request.user!.id, request.params.id)
  })
}
