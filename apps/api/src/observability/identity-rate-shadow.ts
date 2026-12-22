import { createHmac, randomBytes } from 'node:crypto'
import { performance } from 'node:perf_hooks'

const WINDOW_MS = 60_000
const SWEEP_INTERVAL_MS = 1_000
const MAX_BUCKETS = 4096

export type IdentityShadowGroup =
  | 'status-poll' | 'standings' | 'general-read' | 'candidate-mutation'
  | 'staff' | 'auth' | 'unmatched'

const groups: readonly IdentityShadowGroup[] = [
  'status-poll','standings','general-read','candidate-mutation','staff','auth','unmatched',
]
// Evaluation hypotheses only. They never reject requests or replace route/IP,
// account-lock, CSRF, authorization, idempotency or transactional judge limits.
const hypotheses: Readonly<Partial<Record<IdentityShadowGroup,number>>> = {
  'status-poll':60, standings:12,
}
const polling = new Set([
  '/api/contests/:slug/submissions',
  '/api/practice/jobs/:id',
])
const staffSlugRoutes = new Set([
  '/api/contests/:slug/manifest','/api/contests/:slug/seal',
  '/api/contests/:slug/finalize','/api/contests/:slug/disputes',
  '/api/contests/:slug/disputes/:disputeId/resolve',
  '/api/contests/:slug/submissions/:id/rejudge','/api/contests/:slug/replay',
])
const mutations = new Set(['POST','PUT','PATCH','DELETE'])
const reads = new Set(['GET','HEAD'])

/** Caller supplies Fastify's server-registered routeOptions.url, never
 * request.url, request.raw.url, route params, headers or query values.
 * The return value is always one of seven fixed groups; templates are not
 * retained or used directly as bucket keys.
 */
export function identityShadowGroup(method:string, routeTemplate:string|undefined):IdentityShadowGroup {
  if (!routeTemplate || (!reads.has(method) && !mutations.has(method))) return 'unmatched'
  if (routeTemplate.startsWith('/api/auth/')) return 'auth'
  if (method === 'POST' && ['/api/contests','/api/contests/'].includes(routeTemplate)) return 'staff'
  if (routeTemplate.startsWith('/api/admin/') || routeTemplate === '/api/admin' ||
      routeTemplate.startsWith('/api/practice/staff/') ||
      routeTemplate.startsWith('/api/contests/staff/') ||
      routeTemplate.startsWith('/api/quiz/review/') ||
      staffSlugRoutes.has(routeTemplate)) {
    // The POST dispute creation at /:slug/disputes is a candidate action.
    if (routeTemplate === '/api/contests/:slug/disputes' && method === 'POST') return 'candidate-mutation'
    return 'staff'
  }
  if (reads.has(method) && polling.has(routeTemplate)) return 'status-poll'
  if (reads.has(method) && routeTemplate === '/api/contests/:slug/leaderboard') return 'standings'
  if (mutations.has(method) && routeTemplate.startsWith('/api/')) return 'candidate-mutation'
  if (reads.has(method) && routeTemplate.startsWith('/api/')) return 'general-read'
  return 'unmatched'
}

type Counter = {
  verifiedRequests:number
  unverifiedRequests:number
  trackedVerifiedRequests:number
  untrackedCapacity:number
  bucketStarts:number
  aboveHypothesis:number
}
type Bucket = { group:IdentityShadowGroup; expiresAt:number; count:number }
export type IdentityShadowSnapshot = {
  enabled:boolean
  /** Requests that reach this hook after existing authentication and CSRF.
   * Early IP throttles and CSRF rejections are not measured by this observer. */
  observationStage:'after-auth-csrf-before-route'
  processLocal:true
  enforcement:false
  maxActiveBuckets:number
  activeBuckets:number
  windowMs:number
  failures:number
  groups:Array<Counter & {
    group:IdentityShadowGroup; hypothesisPerWindow:number|null; activeBuckets:number
  }>
}

declare module 'fastify' {
  interface FastifyInstance {
    /** Private aggregate process-local snapshot; no public endpoint. */
    identityRateShadowSnapshot(): IdentityShadowSnapshot
  }
}

const inc = (value:number) => Math.min(Number.MAX_SAFE_INTEGER,value+1)
const emptyCounter = ():Counter => ({
  verifiedRequests:0,unverifiedRequests:0,trackedVerifiedRequests:0,
  untrackedCapacity:0,bucketStarts:0,aboveHypothesis:0,
})

export function disabledIdentityShadow():IdentityShadowSnapshot {
  return { enabled:false,observationStage:'after-auth-csrf-before-route',processLocal:true,enforcement:false,
    maxActiveBuckets:MAX_BUCKETS,activeBuckets:0,windowMs:WINDOW_MS,failures:0,groups:[] }
}

/** Shadow only. Fresh authenticated user ID from the existing auth plugin is
 * the sole identity input; an ephemeral process HMAC means no raw ID or token
 * is retained, logged or exported. No per-account decisions leave this module.
 */
export function createIdentityRateShadow(now:()=>number = () => performance.now()) {
  const secret = randomBytes(32)
  const buckets = new Map<string,Bucket>()
  const counters = new Map<IdentityShadowGroup,Counter>(groups.map(group=>[group,emptyCounter()]))
  let nextSweepAt=0
  let failures=0

  function sweep(at:number) {
    if (at<nextSweepAt) return
    for(const [key,bucket] of buckets) {
      if(bucket.expiresAt<=at) buckets.delete(key)
    }
    nextSweepAt=at+SWEEP_INTERVAL_MS
  }

  function observe(method:string,routeTemplate:string|undefined,verifiedUserId:string|undefined):void {
    const at=now()
    if(!Number.isFinite(at)||at<0) throw new Error('Invalid shadow clock')
    sweep(at)
    const group=identityShadowGroup(method,routeTemplate)
    const counter=counters.get(group)!
    if(typeof verifiedUserId!=='string'||verifiedUserId.length===0||verifiedUserId.length>128) {
      counter.unverifiedRequests=inc(counter.unverifiedRequests)
      return
    }
    counter.verifiedRequests=inc(counter.verifiedRequests)
    // Auth operations may target a mailbox other than the actor in the
    // current cookie. Neither auth nor unmatched routes allocate account
    // buckets or pretend to measure a target-account quota.
    if(group==='auth'||group==='unmatched') return
    const key=createHmac('sha256',secret).update(group).update('\0').update(verifiedUserId).digest('hex')
    let bucket=buckets.get(key)
    if(!bucket||bucket.expiresAt<=at) {
      if(bucket) buckets.delete(key)
      if(buckets.size>=MAX_BUCKETS) {
        counter.untrackedCapacity=inc(counter.untrackedCapacity)
        return
      }
      bucket={group,expiresAt:at+WINDOW_MS,count:0}
      buckets.set(key,bucket)
      counter.bucketStarts=inc(counter.bucketStarts)
    }
    bucket.count=inc(bucket.count)
    counter.trackedVerifiedRequests=inc(counter.trackedVerifiedRequests)
    const hypothesis=hypotheses[group]
    if(hypothesis!==undefined && bucket.count>hypothesis) counter.aboveHypothesis=inc(counter.aboveHypothesis)
  }

  function noteFailure():void { failures=inc(failures) }
  function snapshot():IdentityShadowSnapshot {
    // Snapshot contains no keys, per-person counters, request URLs or IPs.
    const at=now()
    if(Number.isFinite(at)&&at>=0) sweep(at)
    const active=new Map<IdentityShadowGroup,number>()
    for(const bucket of buckets.values()) {
      if(bucket.expiresAt>at) active.set(bucket.group,(active.get(bucket.group)??0)+1)
    }
    const activeBuckets=[...active.values()].reduce((total,count)=>total+count,0)
    return {enabled:true,observationStage:'after-auth-csrf-before-route',processLocal:true,enforcement:false,
      maxActiveBuckets:MAX_BUCKETS,activeBuckets,windowMs:WINDOW_MS,failures,
      groups:groups.map(group=>({group,hypothesisPerWindow:hypotheses[group]??null,activeBuckets:active.get(group)??0,
        ...counters.get(group)!}))}
  }
  return {observe,noteFailure,snapshot}
}
