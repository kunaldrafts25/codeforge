import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Fastify, { type FastifyRequest } from 'fastify'
import { serializerCompiler, validatorCompiler, type ZodTypeProvider } from 'fastify-type-provider-zod'
import { forbidden, handleError } from '../errors.js'
import { contestRoutes } from './contests.js'

// Synthetic metadata only. No runtime, package, judge or database is started.
const store = vi.hoisted(() => ({
  contest: { findMany: vi.fn(), findUnique: vi.fn() },
  practiceVersion: { findMany: vi.fn() },
  contestParticipant: { findMany: vi.fn() },
}))
vi.mock('@codeforge/db', async importOriginal => ({
  ...await importOriginal<typeof import('@codeforge/db')>(),
  prisma: store,
}))

const draftId = '11111111-1111-4111-8111-111111111111'
const clubId = '22222222-2222-4222-8222-222222222222'
const publicId = '33333333-3333-4333-8333-333333333333'
const problemId = '44444444-4444-4444-8444-444444444444'
const versionId = '55555555-5555-4555-8555-555555555555'
const clubProblemId = '66666666-6666-4666-8666-666666666666'
const clubVersionId = '77777777-7777-4777-8777-777777777777'
const manifestId = '88888888-8888-4888-8888-888888888888'
const staffId = '99999999-9999-4999-8999-999999999999'
const marker = 'SYNTHETIC_PRIVATE_FIELD_DO_NOT_RETURN'
const now = new Date('2027-01-01T00:00:00Z')
const base = {
  description: 'Fixture metadata', format: 'ICPC', status: 'DRAFT', startTime: now,
  endTime: now, freezeAt: null, isRated: false, divisionMin: null, divisionMax: null,
  capacity: 100, activeManifestId: null, activeManifest: null,
  isPublic: true, ownerClubId: null, passcode: marker,
  _count: { participants: 0, contestSubmissions: 0 },
}
const manifest = {
  id: manifestId, contestId: draftId, revision: 1, manifestHash: 'a'.repeat(64),
  problems: [], authorId: marker, runtimePolicyHash: marker,
}
const globalProblem = { orderIndex: 0, label: 'A', problemId, versionId, points: 100,
  title: 'Synthetic global task', hiddenTest: marker, packageHash: marker }
const adminHeaders = { 'x-fixture-role': 'ADMIN' }
const nonStaffHeaders = { 'x-fixture-role': 'USER' }

describe('legacy global staff contest draft discovery', () => {
  let app: ReturnType<typeof Fastify>
  let rows: Array<Record<string, unknown>>
  beforeEach(async () => {
    vi.clearAllMocks()
    rows = [
      { ...base, id: draftId, slug: 'global-draft', title: 'Global draft', manifests: [structuredClone(manifest)] },
      { ...base, id: clubId, slug: 'club-draft', title: 'Club draft', ownerClubId: clubId, manifests: [] },
      { ...base, id: publicId, slug: 'global-published', title: 'Global scheduled', status: 'SCHEDULED', manifests: [] },
    ]
    store.contest.findMany.mockImplementation(async ({ where }) =>
      rows.filter(row => (!Object.hasOwn(where, 'ownerClubId') || row.ownerClubId === where.ownerClubId) &&
        (!Object.hasOwn(where, 'isPublic') || row.isPublic === where.isPublic) &&
        (!where.status?.not || row.status !== where.status.not)))
    store.contest.findUnique.mockImplementation(async ({ where }) =>
      rows.find(row => (where.id ? row.id === where.id : row.slug === where.slug) &&
        (!Object.hasOwn(where, 'ownerClubId') || row.ownerClubId === where.ownerClubId)) ?? null)
    store.practiceVersion.findMany.mockImplementation(async ({ where }) =>
      [{ id: versionId, problemId, ownerClubId: null }, { id: clubVersionId, problemId: clubProblemId, ownerClubId: clubId }]
        .filter(v => where.id.in.includes(v.id) && v.ownerClubId === where.problem.ownerClubId))
    store.contestParticipant.findMany.mockResolvedValue([])
    app = Fastify().withTypeProvider<ZodTypeProvider>()
    app.setValidatorCompiler(validatorCompiler)
    app.setSerializerCompiler(serializerCompiler)
    app.setErrorHandler(handleError)
    app.addHook('onRequest', async request => {
      const role = request.headers['x-fixture-role']
      if (typeof role === 'string') Object.assign(request, { user: { id: staffId, role } })
    })
    app.decorate('requireAuth', async (request: FastifyRequest) => {
      if (!request.user) throw forbidden('FORBIDDEN', 'Fixture requires authentication')
    })
    app.decorate('requireRole', (...roles: string[]) => async (request: FastifyRequest) => {
      if (!request.user || !roles.includes(request.user.role))
        throw forbidden('FORBIDDEN', 'Insufficient permissions')
    })
    await app.register(contestRoutes, { prefix: '/contests' })
  })
  afterEach(async () => { await app.close() })

  it('keeps drafts and club-owned contests off public list/detail while staff can inspect global drafts', async () => {
    const listing = await app.inject({ url: '/contests' })
    expect(listing.statusCode).toBe(200)
    expect(listing.json().map((row: { id: string }) => row.id)).toEqual([publicId])
    for (const headers of [{}, adminHeaders]) {
      const hidden = await app.inject({ url: '/contests/global-draft', headers })
      expect(hidden.statusCode).toBe(404)
    }
    const staff = await app.inject({ url: '/contests/staff/all', headers: adminHeaders })
    expect(staff.statusCode).toBe(200)
    expect(staff.json().map((row: { id: string }) => row.id)).toEqual([draftId, publicId])
    expect(staff.body).not.toContain(marker)
    expect(store.contest.findMany.mock.lastCall?.[0].where).toEqual({ ownerClubId: null })
    const detail = await app.inject({ url: '/contests/staff/'+draftId, headers: adminHeaders })
    expect(detail.statusCode).toBe(200)
    expect(detail.json()).toMatchObject({ id: draftId, status: 'DRAFT', activeManifest: null,
      draftManifest: { id: manifestId, revision: 1, problems: [] } })
    expect(detail.body).not.toContain(marker)
    expect(store.contest.findUnique.mock.lastCall?.[0].where).toEqual({ id: draftId, ownerClubId: null })
    expect(store.contest.findUnique.mock.lastCall?.[0].select.passcode).toBeUndefined()
  })

  it('denies nonstaff and club-owned draft detail without leaking metadata', async () => {
    for (const url of ['/contests/staff/all','/contests/staff/'+draftId]) {
      expect((await app.inject({ url, headers: nonStaffHeaders })).statusCode).toBe(403)
      expect((await app.inject({ url })).statusCode).toBe(403)
    }
    const hidden = await app.inject({ url: '/contests/staff/'+clubId, headers: adminHeaders })
    expect(hidden.statusCode).toBe(404)
    expect(hidden.body).not.toContain('Club draft')
  })

  it('projects only allowed manifest metadata and refuses cross-club or wrong-version associations', async () => {
    rows[0].manifests = [{ ...manifest, problems: [globalProblem] }]
    let detail = await app.inject({ url: '/contests/staff/'+draftId, headers: adminHeaders })
    expect(detail.statusCode).toBe(200)
    expect(detail.json().draftManifest.problems).toEqual([{
      label: 'A', orderIndex: 0, problemId, versionId, points: 100, title: 'Synthetic global task',
    }])
    expect(detail.body).not.toContain(marker)
    expect(store.practiceVersion.findMany.mock.lastCall?.[0].where.problem).toEqual({ ownerClubId: null })
    for (const problem of [
      { ...globalProblem, problemId: clubProblemId, versionId: clubVersionId },
      { ...globalProblem, problemId: clubProblemId },
    ]) {
      rows[0].manifests = [{ ...manifest, problems: [problem] }]
      detail = await app.inject({ url: '/contests/staff/'+draftId, headers: adminHeaders })
      expect(detail.statusCode).toBe(404)
      expect(detail.body).not.toContain(problem.title)
    }
    rows[0].manifests = [{ ...manifest, contestId: clubId, problems: [] }]
    expect((await app.inject({ url: '/contests/staff/'+draftId, headers: adminHeaders })).statusCode).toBe(404)
  })
})
