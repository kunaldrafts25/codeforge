import { isHttpError } from '../errors.js'

const MAX_ROUTE_BUCKETS = 256
const MAX_STATUS_CODES = 32
const fallbackRoute = 'UNMATCHED_OR_UNTRACKED'
const allowedMethods = new Set(['GET','HEAD','POST','PUT','PATCH','DELETE','OPTIONS'])
export type RateLimitSource = 'http-rate-limit' | 'judge-capacity' | 'account-locked' | 'other'

type Bucket = {
  method: string
  routeTemplate: string
  requests: number
  statuses: Map<number, number>
  otherStatus: number
  rateLimited: Record<RateLimitSource, number>
}
export type RateTelemetryRow = {
  method: string
  routeTemplate: string
  requests: number
  statuses: Record<string, number>
  otherStatus: number
  rateLimited: Record<RateLimitSource, number>
}
export type RateTelemetryRequest = {
  method: string
  routeOptions?: { url?: string | undefined }
}

declare module 'fastify' {
  interface FastifyInstance {
    /** Internal process-local diagnostic; no public route or persistent store. */
    rateTelemetrySnapshot(): RateTelemetryRow[]
  }
}

function increment(value: number): number {
  return Math.min(Number.MAX_SAFE_INTEGER, value + 1)
}
function newBucket(method: string, routeTemplate: string): Bucket {
  return {
    method, routeTemplate, requests: 0, statuses: new Map(), otherStatus: 0,
    rateLimited: { 'http-rate-limit': 0, 'judge-capacity': 0, 'account-locked': 0, other: 0 },
  }
}

/** Only framework-registered method/templates are accepted as bucket keys.
 * Never accept raw URL, headers, IP, user/session/email or request payload.
 * Counters are bounded, process-local, and reset on restart. No public endpoint
 * or automatic log export; completed responses only. Not an admission control.
 */
export function createRateTelemetry() {
  const registered = new Map<string, Bucket>()
  const fallback = newBucket('OTHER', fallbackRoute)
  const sources = new WeakMap<object, RateLimitSource>()

  function registerRoute(method: string | readonly string[], routeTemplate: string) {
    // Only static server route metadata, with a conservative character/size cap.
    if (!/^\/[A-Za-z0-9_/:.*?-]*$/.test(routeTemplate) || routeTemplate.length > 200) return
    for (const one of typeof method === 'string' ? [method] : method) {
      if (!allowedMethods.has(one)) continue
      const key = one + ' ' + routeTemplate
      if (registered.has(key) || registered.size >= MAX_ROUTE_BUCKETS) continue
      registered.set(key, newBucket(one, routeTemplate))
    }
  }

  function noteHttpThrottle(request: object) {
    // @fastify/rate-limit invokes onExceeded before rejecting the request.
    // The callback's IP/key argument is intentionally not accepted.
    sources.set(request, 'http-rate-limit')
  }

  function noteError(request: object, error: unknown) {
    if (sources.has(request) || !isHttpError(error) || error.statusCode !== 429) return
    if (error.code === 'JUDGE_CAPACITY') sources.set(request, 'judge-capacity')
    else if (error.code === 'ACCOUNT_LOCKED') sources.set(request, 'account-locked')
  }

  function rateSource(request: object): RateLimitSource {
    return sources.get(request) ?? 'other'
  }

  function observeCompleted(request: RateTelemetryRequest, status: number) {
    const route = request.routeOptions?.url
    const key = typeof route === 'string' ? request.method + ' ' + route : ''
    const bucket = registered.get(key) ?? fallback
    bucket.requests = increment(bucket.requests)
    if (Number.isInteger(status) && status >= 100 && status <= 599 &&
        (bucket.statuses.has(status) || bucket.statuses.size < MAX_STATUS_CODES)) {
      bucket.statuses.set(status, increment(bucket.statuses.get(status) ?? 0))
    } else {
      bucket.otherStatus = increment(bucket.otherStatus)
    }
    if (status === 429) {
      const source = rateSource(request)
      bucket.rateLimited[source] = increment(bucket.rateLimited[source])
    }
    sources.delete(request)
  }

  function snapshot(): RateTelemetryRow[] {
    return [...registered.values(), fallback]
      .filter(bucket => bucket.requests > 0)
      .map(bucket => ({
        method: bucket.method, routeTemplate: bucket.routeTemplate,
        requests: bucket.requests, otherStatus: bucket.otherStatus,
        statuses: Object.fromEntries([...bucket.statuses.entries()].map(([status, count]) => [String(status), count])),
        rateLimited: { ...bucket.rateLimited },
      }))
      .sort((a,b) => {
        const left = a.method + ' ' + a.routeTemplate
        const right = b.method + ' ' + b.routeTemplate
        return left < right ? -1 : left > right ? 1 : 0
      })
  }
  return { registerRoute, noteHttpThrottle, noteError, rateSource, observeCompleted, snapshot }
}
