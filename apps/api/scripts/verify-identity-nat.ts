/* eslint-disable no-console -- Aggregate synthetic fixture receipt only. */
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { performance } from 'node:perf_hooks'

async function main() {
  // Check connection target before importing any application or database module.
  const url = new URL(process.env.DATABASE_URL ?? '')
  const name = url.pathname.slice(1)
  if (process.env.CODEFORGE_NAT_FIXTURE !== '1' ||
      process.env.SEED_DISPOSABLE_DATABASE !== '1' ||
      process.env.NODE_ENV !== 'test' || process.env.FORGE_PRACTICE_ENABLED !== '0' ||
      process.env.CODEFORGE_IDENTITY_RATE_SHADOW !== '1' ||
      url.protocol !== 'postgresql:' || url.hostname !== '127.0.0.1' ||
      url.username !== 'phase2' || !url.port || url.search || url.hash ||
      !/^nat_[a-f0-9]{32}$/.test(name)) throw new Error('Disposable loopback fixture required')
  const { prisma } = await import('@codeforge/db')
  try {
    const actual = await prisma.$queryRaw<Array<{ name: string }>>`SELECT current_database() AS name`
    assert.equal(actual[0]?.name,name)
    const counts = await Promise.all([prisma.user.count(),prisma.userSession.count(),
      prisma.contest.count(),prisma.practiceJob.count(),prisma.club.count(),prisma.problem.count()])
    assert(counts.every(n=>n===0))
    const { logger } = await import('../src/logger.js')
    logger.level='silent' // No request/IP/token logging in this fixture.
    const { buildApp } = await import('../src/app.js')
    const { signAccessToken, hashToken } = await import('../src/auth/tokens.js')
    const now=Date.now()
    const slug='synthetic-nat-contest'
    const contest=await prisma.contest.create({data:{
      slug,title:'Synthetic NAT fixture',status:'RUNNING',isPublic:true,isRated:false,
      startTime:new Date(now-60_000),endTime:new Date(now+3_600_000),
    }})
    const users=await Promise.all(Array.from({length:100},(_,i)=>prisma.user.create({data:{
      email:`nat-fixture-${i}@example.test`,username:`nat-fixture-${i}`,
      emailVerifiedAt:new Date(),
    }})))
    await prisma.contestParticipant.createMany({data:users.map(user=>({contestId:contest.id,userId:user.id}))})
    async function session(user:typeof users[number], options:{revoked?:boolean;expired?:boolean}={}) {
      const row=await prisma.userSession.create({data:{
        userId:user.id,refreshTokenHash:hashToken(randomUUID()),ipAddress:'198.51.100.1',
        userAgent:'synthetic fixture',expiresAt:new Date(Date.now()+(options.expired?-60_000:900_000)),
        revokedAt:options.revoked?new Date():null,
      }})
      return 'cf_at='+signAccessToken({sub:user.id,sid:row.id,username:user.username,role:user.role})
    }
    const cookies=await Promise.all(users.map(user=>session(user)))
    const app=await buildApp()
    try {
      const routes=[`/api/contests/${slug}`,`/api/contests/${slug}/submissions`,`/api/contests/${slug}/leaderboard?limit=100`]
      const names=['detail','status','standings'] as const
      // All users hit the same actual in-process HTTP API. No socket traffic or
      // client-supplied forwarding headers; remoteAddress is the injection peer.
      async function cohort(label:string,n:number,rounds:number,ip:(i:number)=>string,expectedAccepted:number) {
        const before=app.identityRateShadowSnapshot()
        const start=performance.now()
        let accepted=0,throttled=0
        const byRoute=names.map(name=>({name,accepted:0,throttled:0}))
        const perUser=Array<number>(n).fill(0)
        for(let round=0;round<rounds;round++) {
          const route=round%routes.length
          for(let i=0;i<n;i++){
            const reply=await app.inject({method:'GET',url:routes[route]!,remoteAddress:ip(i),headers:{cookie:cookies[i]!}})
            if(reply.statusCode===200){
              accepted++; byRoute[route]!.accepted++; perUser[i]=(perUser[i]??0)+1
              const body=reply.json()
              if(route===0) {assert.equal(body.slug,slug);assert.equal(body.isRegistered,true)}
              if(route===1) assert(Array.isArray(body)&&body.length===0)
              if(route===2) assert(Array.isArray(body.entries)&&body.total===100)
            } else if(reply.statusCode===429) {
              throttled++; byRoute[route]!.throttled++
              assert.equal(reply.headers['x-codeforge-rate-limit-source'],'http-rate-limit')
              const retry=Number(reply.headers['retry-after'])
              assert(Number.isInteger(retry)&&retry>0&&retry<=60)
            } else throw new Error('Unexpected cohort response status')
          }
        }
        const elapsed=performance.now()-start
        assert(elapsed<55_000,'Cohort crossed fixed window measurement bound')
        assert.equal(accepted,expectedAccepted)
        assert.equal(throttled,n*rounds-expectedAccepted)
        const after=app.identityRateShadowSnapshot()
        assert.equal(after.enforcement,false)
        const verified=(s:typeof after)=>s.groups.reduce((sum,g)=>sum+g.verifiedRequests,0)
        assert.equal(verified(after)-verified(before),accepted)
        console.log(JSON.stringify({cohort:label,users:n,attempts:n*rounds,accepted,throttled,byRoute,
          minAcceptedPerUser:Math.min(...perUser),maxAcceptedPerUser:Math.max(...perUser),
          shadowVerifiedDelta:verified(after)-verified(before),elapsedMs:Math.round(elapsed)}))
      }
      await cohort('20-shared-peer',20,6,()=> '198.51.100.10',100)
      await cohort('100-shared-peer',100,3,()=> '198.51.100.11',100)
      await cohort('20-distinct-peer-control',20,6,i=> `203.0.113.${i+1}`,120)

      const deniedIp='198.51.100.12'
      const deniedBefore=app.identityRateShadowSnapshot().groups.find(g=>g.group==='status-poll')!
      const revoked=await session(users[0]!,{revoked:true})
      const expired=await session(users[1]!,{expired:true})
      await prisma.user.update({where:{id:users[2]!.id},data:{isBanned:true}})
      for(const token of [revoked,expired,cookies[2]!,'cf_at=invalid-synthetic-token']){
        const reply=await app.inject({method:'GET',url:routes[1]!,remoteAddress:deniedIp,headers:{cookie:token}})
        assert.equal(reply.statusCode,401)
      }
      const deniedAfter=app.identityRateShadowSnapshot().groups.find(g=>g.group==='status-poll')!
      assert.equal(deniedAfter.verifiedRequests,deniedBefore.verifiedRequests)
      assert.equal(deniedAfter.unverifiedRequests-deniedBefore.unverifiedRequests,4)
      const before=app.identityRateShadowSnapshot()
      const csrf=await app.inject({method:'POST',url:`/api/contests/${slug}/withdraw`,
        remoteAddress:deniedIp,headers:{cookie:cookies[3]!}})
      assert.equal(csrf.statusCode,403)
      assert.deepEqual(app.identityRateShadowSnapshot().groups.map(g=>g.verifiedRequests),before.groups.map(g=>g.verifiedRequests))
      assert.equal(await prisma.contestParticipant.count({where:{contestId:contest.id,status:'REGISTERED'}}),100)
      assert.equal(await prisma.contestSubmission.count(),0)
      assert.equal(await prisma.practiceJob.count(),0)
      const snapshot=JSON.stringify(app.identityRateShadowSnapshot())
      assert(!snapshot.includes(users[0]!.id)&&!snapshot.includes(cookies[0]!))
      console.log('PASS: revoked, expired, banned and invalid sessions denied; missing CSRF denied; no mutation or jobs; aggregate shadow only.')
    } finally {await app.close()}
  } finally {await prisma.$disconnect()}
}
main().catch(()=>{console.error('FAIL: disposable NAT fixture assertion or runtime failure (no raw details).');process.exitCode=1})
