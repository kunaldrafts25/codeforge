import { describe,expect,it } from 'vitest'
import { createIdentityRateShadow,disabledIdentityShadow,identityShadowGroup } from './identity-rate-shadow.js'

describe('bounded authenticated identity shadow (observation only)',()=>{
  const row=(shadow:ReturnType<typeof createIdentityRateShadow>,group:ReturnType<typeof identityShadowGroup>)=>
    shadow.snapshot().groups.find(item=>item.group===group)!

  it('uses fixed groups from registered route templates, never dynamic IDs',()=>{
    expect(identityShadowGroup('GET','/api/contests/:slug/submissions')).toBe('status-poll')
    expect(identityShadowGroup('HEAD','/api/practice/jobs/:id')).toBe('status-poll')
    expect(identityShadowGroup('GET','/api/contests/:slug/leaderboard')).toBe('standings')
    expect(identityShadowGroup('POST','/api/contests/:slug/disputes')).toBe('candidate-mutation')
    expect(identityShadowGroup('GET','/api/contests/:slug/disputes')).toBe('staff')
    expect(identityShadowGroup('POST','/api/contests/')).toBe('staff')
    expect(identityShadowGroup('POST','/api/contests/:slug/submit')).toBe('candidate-mutation')
    expect(identityShadowGroup('POST','/api/quiz/review/tests/:slug/publish')).toBe('staff')
    expect(identityShadowGroup('POST','/api/auth/login')).toBe('auth')
    expect(identityShadowGroup('GET','/api/contests/synthetic-raw-id/submissions')).toBe('general-read')
    expect(identityShadowGroup('GET',undefined)).toBe('unmatched')
    expect(disabledIdentityShadow()).toMatchObject({enabled:false,enforcement:false,activeBuckets:0,groups:[]})
  })

  it('groups a verified account across polling endpoints and leaves other accounts separate',()=>{
    let clock=100
    const shadow=createIdentityRateShadow(()=>clock)
    const privateMarker='synthetic-verified-identity-must-not-retain'
    for(let i=0;i<61;i++) {
      shadow.observe('GET',i%2===0?'/api/contests/:slug/submissions':'/api/practice/jobs/:id',privateMarker)
    }
    shadow.observe('GET','/api/practice/jobs/:id','another-synthetic-account')
    expect(row(shadow,'status-poll')).toMatchObject({verifiedRequests:62,trackedVerifiedRequests:62,
      bucketStarts:2,activeBuckets:2,hypothesisPerWindow:60,aboveHypothesis:1})
    shadow.observe('GET','/api/contests/:slug/leaderboard',privateMarker)
    expect(row(shadow,'standings')).toMatchObject({activeBuckets:1,aboveHypothesis:0})
    expect(shadow.snapshot()).toMatchObject({enforcement:false,processLocal:true,activeBuckets:3})
    expect(JSON.stringify(shadow.snapshot())).not.toContain(privateMarker)
    clock+=60_001
    shadow.observe('GET','/api/practice/jobs/:id',privateMarker)
    expect(row(shadow,'status-poll')).toMatchObject({activeBuckets:1,bucketStarts:3,aboveHypothesis:1})
    const detached=row(shadow,'status-poll')
    detached.verifiedRequests=999
    expect(row(shadow,'status-poll').verifiedRequests).toBe(63)
  })

  it('does not allocate account counters for anonymous, auth-target or unmatched traffic',()=>{
    const shadow=createIdentityRateShadow(()=>100)
    shadow.observe('GET','/api/contests/:slug/submissions',undefined)
    shadow.observe('GET','/api/contests/:slug/submissions','')
    shadow.observe('POST','/api/auth/login','synthetic-actor')
    shadow.observe('POST','/api/auth/login',undefined)
    shadow.observe('GET',undefined,'synthetic-actor')
    expect(shadow.snapshot().activeBuckets).toBe(0)
    expect(row(shadow,'status-poll')).toMatchObject({unverifiedRequests:2,trackedVerifiedRequests:0})
    expect(row(shadow,'auth')).toMatchObject({verifiedRequests:1,unverifiedRequests:1,trackedVerifiedRequests:0})
    expect(row(shadow,'unmatched').trackedVerifiedRequests).toBe(0)
    shadow.noteFailure()
    expect(shadow.snapshot().failures).toBe(1)
  })

  it('bounds TTL memory, counts capacity misses rather than evicting active account windows',()=>{
    let now=1
    const shadow=createIdentityRateShadow(()=>now)
    const max=shadow.snapshot().maxActiveBuckets
    for(let i=0;i<max+1;i++) shadow.observe('GET','/api/contests/:slug/submissions','fixture-'+i)
    expect(shadow.snapshot().activeBuckets).toBe(max)
    expect(row(shadow,'status-poll')).toMatchObject({verifiedRequests:max+1,trackedVerifiedRequests:max,
      untrackedCapacity:1,bucketStarts:max})
    shadow.observe('GET','/api/contests/:slug/submissions','fixture-0')
    expect(row(shadow,'status-poll').trackedVerifiedRequests).toBe(max+1)
    now+=60_001
    shadow.observe('GET','/api/contests/:slug/submissions','fixture-new')
    expect(shadow.snapshot().activeBuckets).toBe(1)
    expect(row(shadow,'status-poll').untrackedCapacity).toBe(1)
  })
})
