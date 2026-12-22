import { createHmac, randomBytes } from 'node:crypto'
import { performance } from 'node:perf_hooks'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { ACCESS_COOKIE } from '../auth/cookies.js'
import { readUserFromCookie } from '../auth/plugin.js'
import { verifyAccessToken } from '../auth/tokens.js'
import { HttpError } from '../errors.js'

/** Deliberately not a production config flag or deployable policy. */
export function assertNatFixtureGuard() {
  const url = new URL(process.env.DATABASE_URL ?? '')
  if (process.env.NODE_ENV !== 'test' || process.env.CODEFORGE_NAT_FIXTURE !== '1' ||
      process.env.CODEFORGE_NAT_EXPERIMENT !== '1' || process.env.SEED_DISPOSABLE_DATABASE !== '1' ||
      process.env.FORGE_PRACTICE_ENABLED !== '0' || url.protocol !== 'postgresql:' ||
      url.hostname !== '127.0.0.1' || url.username !== 'phase2' || !url.port ||
      url.search || url.hash || !/^nat_[a-f0-9]{32}$/.test(url.pathname.slice(1))) {
    throw new Error('Experimental admission limited to disposable NAT test')
  }
}

export interface NatFixtureBudget { consume(scope:string,id:string,limit:number):Promise<boolean> }
export interface NatFixtureAdmissionOptions {
  budget?:NatFixtureBudget
  afterEarlyVerification?:()=>Promise<void>
}

type Group = 'detail' | 'status' | 'standings'
const group = (request: FastifyRequest): Group | undefined => {
  if (request.method !== 'GET') return
  switch (request.routeOptions.url) {
    case '/api/contests/:slug': return 'detail'
    case '/api/contests/:slug/submissions': return 'status'
    case '/api/contests/:slug/leaderboard': return 'standings'
    default: return
  }
}
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i
const WINDOW=60_000
const LIMITS:Record<Group,number>={detail:30,status:60,standings:12}

/** Process-only, bounded measurement prototype. Not shared atomic storage.
 * Synchronous check-and-consume does not yield; errors/capacity fail closed.
 * No raw IP, cookie or user identifiers retained in bucket keys. */
export function createNatFixtureAdmission(options:NatFixtureAdmissionOptions={}) {
  const key=randomBytes(32)
  const entries=new Map<string,{count:number;expires:number}>()
  const allowed=new WeakMap<FastifyRequest,string>()
  let sweepAt=0
  function consume(scope:string,id:string,limit:number):boolean {
    const now=performance.now()
    if(!Number.isFinite(now)) throw new Error('Clock unavailable')
    if(now>=sweepAt) {
      for(const [k,bucket] of entries) if(bucket.expires<=now) entries.delete(k)
      sweepAt=now+1000
    }
    const digest=createHmac('sha256',key).update(scope).update('\0').update(id).digest('hex')
    let bucket=entries.get(digest)
    if(!bucket||bucket.expires<=now) {
      if(bucket) entries.delete(digest)
      if(entries.size>=4096) throw new Error('Fixture admission state at capacity')
      bucket={count:0,expires:now+WINDOW}
      entries.set(digest,bucket)
    }
    if(bucket.count>=limit) return false
    bucket.count++
    return true
  }
  async function requireBudget(reply:FastifyReply,scope:string,id:string,limit:number,code:string) {
    let accepted:boolean
    try { accepted=options.budget?await options.budget.consume(scope,id,limit):consume(scope,id,limit) }
    catch { throw new HttpError(503,'FIXTURE_ADMISSION_UNAVAILABLE','Experimental admission unavailable') }
    if(!accepted) {
      reply.header('retry-after','60')
      throw new HttpError(429,code,'Experimental test admission limit exceeded')
    }
  }
  function tentativeActor(request:FastifyRequest):string|undefined {
    const token=request.cookies[ACCESS_COOKIE]
    if(!token||token.length>4096) return
    try {
      const payload=verifyAccessToken(token) as ReturnType<typeof verifyAccessToken>&{iat?:unknown;exp?:unknown}
      const now=Math.floor(Date.now()/1000)
      if(typeof payload.sub!=='string'||!UUID.test(payload.sub)||
          typeof payload.sid!=='string'||!UUID.test(payload.sid)||
          typeof payload.iat!=='number'||typeof payload.exp!=='number'||
          !Number.isInteger(payload.iat)||!Number.isInteger(payload.exp)||
          payload.iat>now||payload.exp<=now||payload.exp-payload.iat>900) return
      return payload.sub
    } catch { return }
  }
  async function preAdmission(request:FastifyRequest,reply:FastifyReply) {
    const routeGroup=group(request)
    if(!routeGroup) return
    // This coarse budget is before cryptography and database lookup; it is
    // additive, and never replaces the original IP cap for unverified actors.
    await requireBudget(reply,'peer',request.ip,1000,'FIXTURE_COARSE_LIMIT')
    const actor=tentativeActor(request)
    if(!actor) return // Existing original IP cap and normal auth apply.
    // Verified signature supplies a DENY-ONLY key; never admission authority.
    await requireBudget(reply,'tentative',actor,120,'FIXTURE_TENTATIVE_LIMIT')
    await readUserFromCookie(request)
    const verified=request.user?.id
    // Do not carry early identity into regular fresh auth. The normal plugin
    // must authenticate again before any handler can run.
    delete request.user
    if(!verified||verified!==actor) return
    await requireBudget(reply,routeGroup,verified,LIMITS[routeGroup],'FIXTURE_ACCOUNT_LIMIT')
    allowed.set(request,verified)
    if(options.afterEarlyVerification) await options.afterEarlyVerification()
  }
  function skipOriginalIpForVerifiedRead(request:FastifyRequest) {
    return allowed.has(request)
  }
  async function requireFreshActor(request:FastifyRequest) {
    const early=allowed.get(request)
    if(early!==undefined&&request.user?.id!==early) {
      throw new HttpError(401,'UNAUTHENTICATED','Authentication required')
    }
  }
  return {preAdmission,skipOriginalIpForVerifiedRead,requireFreshActor}
}
