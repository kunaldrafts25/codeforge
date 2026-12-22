import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest'
import Fastify,{type FastifyRequest} from 'fastify'
import {serializerCompiler,validatorCompiler,type ZodTypeProvider} from 'fastify-type-provider-zod'
import {handleError,unauthorized} from '../errors.js'
import {recordedSolveRoutes} from './recorded-solve.js'

const store=vi.hoisted(()=>({
  $transaction:vi.fn(),$executeRaw:vi.fn(),
  problem:{findFirst:vi.fn()},practiceSolve:{findUnique:vi.fn()},practiceJob:{findFirst:vi.fn()}
}))
vi.mock('@codeforge/db',async original=>({...await original<typeof import('@codeforge/db')>(),prisma:store}))
const owner='10000000-0000-4000-8000-000000000001'
const other='10000000-0000-4000-8000-000000000002'
const problem='20000000-0000-4000-8000-000000000001'
const jobId='30000000-0000-4000-8000-000000000001'
const versionId='40000000-0000-4000-8000-000000000001'
const now=new Date('2027-01-01T00:00:00Z')
const marker='DO_NOT_EXPOSE_PRIVATE_FIXTURE'
const publicProblem={id:problem,ownerClubId:null,isPublic:true,status:'PUBLISHED'}
const accepted={id:jobId,ownerId:owner,scope:'PRACTICE',contestId:null,kind:'SUBMIT',state:'TERMINAL',verdict:'ACCEPTED',originJobId:null,generation:1,finishedAt:now,versionId,problemId:problem,source:marker,executed:true}
type FixtureProblem={id:string;ownerClubId:string|null;isPublic:boolean;status:string}
type FixtureJob=Omit<typeof accepted,'originJobId'|'contestId'|'finishedAt'> & {originJobId:string|null;contestId:string|null;finishedAt:Date|null}
describe('authenticated historical recorded solve read',()=>{
  let app:ReturnType<typeof Fastify>
  let task: FixtureProblem|null
  let receipt: {ownerId:string;problemId:string;jobId:string}|null
  let jobs:FixtureJob[]
  beforeEach(async()=>{
    vi.resetAllMocks()
    task={...publicProblem};receipt={ownerId:owner,problemId:problem,jobId};jobs=[{...accepted}]
    store.$transaction.mockImplementation(async (fn:(tx:typeof store)=>Promise<unknown>)=>fn(store))
    store.$executeRaw.mockResolvedValue(0)
    store.problem.findFirst.mockImplementation(async ({where})=>task && Object.entries(where).every(([k,v])=>task?.[k as keyof typeof publicProblem]===v)?{id:task.id}:null)
    store.practiceSolve.findUnique.mockImplementation(async ({where})=>receipt&&receipt.ownerId===where.ownerId_problemId.ownerId&&receipt.problemId===where.ownerId_problemId.problemId?{jobId:receipt.jobId}:null)
    store.practiceJob.findFirst.mockImplementation(async ({where,select})=>{
      const row=jobs.filter(j=>j.ownerId===where.ownerId&&j.scope===where.scope&&j.kind===where.kind&&j.state===where.state&&j.contestId===where.contestId&&j.problemId===where.version.problemId&&(!where.id||j.id===where.id)&&(!where.verdict||j.verdict===where.verdict)&&(!where.privateResult||j.executed)&&
        (!where.OR||where.OR.some((q:{id?:string;originJobId?:string})=>(q.id&&q.id===j.id)||(q.originJobId&&q.originJobId===j.originJobId))))
        .sort((a,b)=>b.generation-a.generation)[0]
      return row?Object.fromEntries(Object.keys(select).map(key=>[key,row[key as keyof typeof row]])):null
    })
    app=Fastify().withTypeProvider<ZodTypeProvider>()
    app.setValidatorCompiler(validatorCompiler);app.setSerializerCompiler(serializerCompiler);app.setErrorHandler(handleError)
    app.addHook('onRequest',async request=>{
      const id=request.headers['x-fixture-owner']
      if(typeof id==='string')Object.assign(request,{user:{id,role:'USER'}})
    })
    app.decorate('requireAuth',async (request:FastifyRequest)=>{if(!request.user)throw unauthorized('UNAUTHORIZED','Authentication required')})
    await app.register(recordedSolveRoutes,{prefix:'/practice'})
  })
  afterEach(async()=>{await app.close()})
  const read=(app:ReturnType<typeof Fastify>,id=owner)=>app.inject({url:'/practice/recorded-solve/'+problem,headers:{'x-fixture-owner':id}})
  it('uses a bounded read-only transaction and returns only the historical status',async()=>{
    const res=await read(app)
    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual({status:'RECORDED_ACCEPTED'})
    expect(res.headers['cache-control']).toBe('private, no-store')
    expect(res.body).not.toContain(marker)
    expect(res.body).not.toContain(jobId)
    expect(store.$transaction.mock.lastCall?.[1]).toEqual({isolationLevel:'RepeatableRead',maxWait:2000,timeout:4000})
    expect(store.$executeRaw.mock.lastCall?.[0].join('')).toBe('SET TRANSACTION READ ONLY')
    expect(store.practiceJob.findFirst.mock.calls[0]?.[0].select).toEqual({id:true,originJobId:true,generation:true,finishedAt:true})
  })
  it('requires authentication and never leaks private, draft or missing problems',async()=>{
    expect((await app.inject({url:'/practice/recorded-solve/'+problem})).statusCode).toBe(401)
    expect(store.$transaction).not.toHaveBeenCalled()
    for(const candidate of [null,{...publicProblem,ownerClubId:other},{...publicProblem,isPublic:false},{...publicProblem,status:'DRAFT'}]){
      task=candidate
      const denied=await read(app)
      expect(denied.statusCode).toBe(404)
      expect(denied.headers['cache-control']).toBe('private, no-store')
    }
    expect(store.practiceSolve.findUnique).not.toHaveBeenCalled()
  })
  it('foreign receipt and missing/retracted ledger return no recorded solve without enumerating jobs',async()=>{
    expect((await read(app,other)).json()).toEqual({status:'NO_RECORDED_SOLVE'})
    receipt=null
    expect((await read(app)).json()).toEqual({status:'NO_RECORDED_SOLVE'})
    expect(store.practiceJob.findFirst).not.toHaveBeenCalled()
  })
  it('fails opaque on dangling, foreign, contest, run, wrong canonical or nonaccepted receipt',async()=>{
    for(const candidate of [null,{...accepted,ownerId:other},{...accepted,scope:'CONTEST',contestId:other},
      {...accepted,kind:'RUN'},{...accepted,problemId:other},{...accepted,verdict:'WRONG_ANSWER'},{...accepted,state:'RUNNING'},{...accepted,finishedAt:null},{...accepted,executed:false}]){
      jobs=candidate?[candidate]:[]
      const res=await read(app)
      expect(res.statusCode).toBe(503)
      expect(res.headers['cache-control']).toBe('private, no-store')
      expect(res.json().error.code).toBe('RECORDED_SOLVE_UNAVAILABLE')
      expect(res.body).not.toContain(jobId)
      expect(res.body).not.toContain(marker)
    }
  })
  it('stale terminal rejudge fails but a pending rejudge does not erase historical acceptance',async()=>{
    const newer={...accepted,id:'30000000-0000-4000-8000-000000000002',originJobId:jobId,generation:2}
    jobs.push({...newer,state:'QUEUED',verdict:'NONE'})
    expect((await read(app)).json()).toEqual({status:'RECORDED_ACCEPTED'})
    jobs[1]={...newer,verdict:'WRONG_ANSWER'}
    expect((await read(app)).statusCode).toBe(503)
  })
  it('database outage fails closed without exposing diagnostics',async()=>{
    store.$transaction.mockRejectedValueOnce(new Error(marker))
    const response=await read(app)
    expect(response.statusCode).toBe(503)
    expect(response.headers['cache-control']).toBe('private, no-store')
    expect(response.body).not.toContain(marker)
  })
})
