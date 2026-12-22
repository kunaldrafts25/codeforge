import { describe, expect, it } from 'vitest'
import { HttpError } from '../errors.js'
import { createRateTelemetry } from './rate-telemetry.js'

describe('process-local bounded rate telemetry', () => {
  it('uses only registered templates, counts exact statuses and distinguishes 429 sources', () => {
    const telemetry=createRateTelemetry()
    telemetry.registerRoute(['GET','HEAD'], '/api/contests/:slug')
    const marker='SYNTHETIC_PRIVATE_MARKER'
    const request={method:'GET',routeOptions:{url:'/api/contests/:slug'},url:'/api/contests/'+marker,
      ip:marker,user:{id:marker,email:marker},headers:{authorization:marker}}
    telemetry.observeCompleted(request,200)
    telemetry.noteHttpThrottle(request)
    expect(telemetry.rateSource(request)).toBe('http-rate-limit')
    telemetry.observeCompleted(request,429)
    telemetry.noteError(request,new HttpError(429,'JUDGE_CAPACITY',marker))
    expect(telemetry.rateSource(request)).toBe('judge-capacity')
    telemetry.observeCompleted(request,429)
    telemetry.noteError(request,new HttpError(429,'ACCOUNT_LOCKED',marker))
    telemetry.observeCompleted(request,429)
    telemetry.observeCompleted(request,429)
    const row=telemetry.snapshot()[0]!
    expect(row).toEqual({
      method:'GET',routeTemplate:'/api/contests/:slug',requests:5,otherStatus:0,
      statuses:{'200':1,'429':4},
      rateLimited:{'http-rate-limit':1,'judge-capacity':1,'account-locked':1,other:1},
    })
    expect(JSON.stringify(telemetry.snapshot())).not.toContain(marker)
    expect(telemetry.rateSource(request)).toBe('other')
    // Returned snapshots never mutate retained counters.
    row.statuses['200']=999
    row.rateLimited.other=999
    expect(telemetry.snapshot()[0]?.statuses['200']).toBe(1)
    expect(telemetry.snapshot()[0]?.rateLimited.other).toBe(1)
  })

  it('caps registered route/status buckets and aggregates unmatched requests without raw paths', () => {
    const telemetry=createRateTelemetry()
    for(let i=0;i<300;i++){
      telemetry.registerRoute('GET','/registered/'+i)
      telemetry.observeCompleted({method:'GET',routeOptions:{url:'/registered/'+i}},200)
    }
    for(let status=100;status<150;status++)
      telemetry.observeCompleted({method:'GET',routeOptions:{url:'/registered/0'}},status)
    telemetry.observeCompleted({method:'POST',routeOptions:{url:'/unregistered-SYNTHETIC_MARKER'}},404)
    const snapshot=telemetry.snapshot()
    expect(snapshot).toHaveLength(257)
    const fallback=snapshot.find(row=>row.routeTemplate==='UNMATCHED_OR_UNTRACKED')!
    expect(fallback.requests).toBe(45)
    expect(fallback.statuses).toEqual({'200':44,'404':1})
    const bounded=snapshot.find(row=>row.routeTemplate==='/registered/0')!
    expect(Object.keys(bounded.statuses)).toHaveLength(32)
    expect(bounded.otherStatus).toBe(19)
    expect(JSON.stringify(snapshot)).not.toContain('SYNTHETIC_MARKER')
  })

  it('authoritative HTTP rejection marker cannot be overwritten by later error classification', () => {
    const telemetry=createRateTelemetry()
    const request={method:'POST',routeOptions:{url:'/api/contests/:slug/submit'}}
    telemetry.registerRoute('POST','/api/contests/:slug/submit')
    telemetry.noteHttpThrottle(request)
    telemetry.noteError(request,new HttpError(429,'JUDGE_CAPACITY','synthetic'))
    expect(telemetry.rateSource(request)).toBe('http-rate-limit')
    telemetry.observeCompleted(request,429)
    expect(telemetry.snapshot()[0]?.rateLimited).toEqual({
      'http-rate-limit':1,'judge-capacity':0,'account-locked':0,other:0,
    })
  })
})
