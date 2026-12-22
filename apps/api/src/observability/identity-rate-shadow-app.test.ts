import { afterAll,beforeAll,describe,expect,it,vi } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../app.js'
import { signAccessToken } from '../auth/tokens.js'

// App-hook wiring with persisted-session/user reads supplied by explicit
// synthetic doubles. Not a real database, HTTP load or campus fairness test.
const fixture=vi.hoisted(()=>{
  const previous=process.env.CODEFORGE_IDENTITY_RATE_SHADOW
  process.env.CODEFORGE_IDENTITY_RATE_SHADOW='1'
  return {previous,revoked:false,banned:false,
    userId:'018f8148-2201-7630-9da3-055be4d71853'}
})
vi.mock('@codeforge/db',()=>({
  prisma:{
    contest:{findUnique:async()=>null},
    userSession:{findUnique:async ({where}:{where:{id:string}})=>
      ['fixture-session-1','fixture-session-2'].includes(where.id)?{
        userId:fixture.userId,revokedAt:fixture.revoked?new Date():null,expiresAt:new Date(Date.now()+60_000),
      }:null},
    user:{findUnique:async()=>({id:fixture.userId,email:'synthetic@example.test',
      username:'synthetic',role:'USER',isBanned:fixture.banned})},
  },
}))
let app:FastifyInstance
beforeAll(async()=>{app=await buildApp()})
afterAll(async()=>{
  await app.close()
  if(fixture.previous===undefined) delete process.env.CODEFORGE_IDENTITY_RATE_SHADOW
  else process.env.CODEFORGE_IDENTITY_RATE_SHADOW=fixture.previous
})
const token=(sid:string)=>signAccessToken({sub:fixture.userId,sid,username:'synthetic',role:'USER'})
const row=(group:string)=>app.identityRateShadowSnapshot().groups.find(item=>item.group===group)!

describe('actual app shadow hook with synthetic session DB',()=>{
  it('counts fresh verified actor across sessions and does not allocate for revoked/banned/invalid cookies',async()=>{
    const ip='198.51.100.31' // documentation-only local in-process fixture
    const first=token('fixture-session-1'),second=token('fixture-session-2')
    for(let i=0;i<61;i++) {
      const response=await app.inject({method:'GET',url:'/api/contests/synthetic-'+i+'/submissions',
        remoteAddress:ip,headers:{cookie:'cf_at='+ (i%2===0?first:second)}})
      // Verified actor reaches the route; fixture has no contest. Shadow must
      // not convert the 61st request into a rate limit response.
      expect(response.statusCode).toBe(404)
    }
    expect(row('status-poll')).toMatchObject({verifiedRequests:61,trackedVerifiedRequests:61,
      activeBuckets:1,aboveHypothesis:1})
    fixture.revoked=true
    try {
      expect((await app.inject({method:'GET',url:'/api/contests/synthetic/submissions',
        remoteAddress:ip,headers:{cookie:'cf_at='+first}})).statusCode).toBe(401)
    } finally {fixture.revoked=false}
    fixture.banned=true
    try {
      expect((await app.inject({method:'GET',url:'/api/contests/synthetic/submissions',
        remoteAddress:ip,headers:{cookie:'cf_at='+second}})).statusCode).toBe(401)
    } finally {fixture.banned=false}
    expect((await app.inject({method:'GET',url:'/api/contests/synthetic/submissions',
      remoteAddress:ip,headers:{cookie:'cf_at=invalid-fixture-token'}})).statusCode).toBe(401)
    expect(row('status-poll')).toMatchObject({verifiedRequests:61,unverifiedRequests:3,activeBuckets:1})
    expect(JSON.stringify(app.identityRateShadowSnapshot())).not.toContain(fixture.userId)
    expect(JSON.stringify(app.identityRateShadowSnapshot())).not.toContain(first)
  })

  it('stays after existing CSRF and before route, and existing IP quota blocks before shadow',async()=>{
    const mutationBefore=row('candidate-mutation').verifiedRequests
    const denied=await app.inject({method:'POST',url:'/api/submissions',remoteAddress:'198.51.100.32',
      headers:{cookie:'cf_at='+token('fixture-session-1')},payload:{
        problemId:'018f8148-2201-7630-9da3-055be4d71851',language:'python',code:'print(1)',
      }})
    expect(denied.statusCode).toBe(403)
    expect(row('candidate-mutation').verifiedRequests).toBe(mutationBefore)
    const ip='198.51.100.33'
    // Observe total unverified arrivals rather than depending on health group label.
    const allUnverified=()=>app.identityRateShadowSnapshot().groups.reduce((n,item)=>n+item.unverifiedRequests,0)
    const before=allUnverified()
    for(let i=0;i<100;i++){
      expect((await app.inject({method:'GET',url:'/api/health',remoteAddress:ip})).statusCode).toBe(200)
    }
    expect(allUnverified()).toBe(before+100)
    const throttled=await app.inject({method:'GET',url:'/api/health',remoteAddress:ip})
    expect(throttled.statusCode).toBe(429)
    expect(throttled.headers['x-codeforge-rate-limit-source']).toBe('http-rate-limit')
    expect(allUnverified()).toBe(before+100)
    expect(app.identityRateShadowSnapshot().enforcement).toBe(false)
  })
})
