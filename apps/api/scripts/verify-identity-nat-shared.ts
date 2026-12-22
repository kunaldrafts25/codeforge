/* eslint-disable no-console -- Aggregate synthetic fixture receipt only. */
import assert from 'node:assert/strict'
import { createHmac, randomBytes, randomUUID } from 'node:crypto'
import { performance } from 'node:perf_hooks'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { Redis } from 'ioredis'

let phase='guard'
async function main() {
  // Check connection target before importing any application or database module.
  const url = new URL(process.env.DATABASE_URL ?? '')
  const name = url.pathname.slice(1)
  if (process.env.CODEFORGE_NAT_FIXTURE !== '1' ||
      process.env.SEED_DISPOSABLE_DATABASE !== '1' ||
      process.env.NODE_ENV !== 'test' || process.env.FORGE_PRACTICE_ENABLED !== '0' ||
      process.env.CODEFORGE_IDENTITY_RATE_SHADOW !== '1' || process.env.CODEFORGE_NAT_EXPERIMENT !== '1' || process.env.CODEFORGE_NAT_SHARED !== '1' ||
      url.protocol !== 'postgresql:' || url.hostname !== '127.0.0.1' ||
      url.username !== 'phase2' || !url.port || url.search || url.hash ||
      !/^nat_[a-f0-9]{32}$/.test(name)) throw new Error('Disposable loopback fixture required')
  const port=Number(process.env.CODEFORGE_NAT_REDIS_PORT)
  const password=process.env.CODEFORGE_NAT_REDIS_PASSWORD??''
  const controlPassword=process.env.CODEFORGE_NAT_REDIS_CONTROL_PASSWORD??''
  const project=process.env.CODEFORGE_NAT_REDIS_PROJECT??''
  if(!Number.isInteger(port)||port<1024||port>65535||! /^[a-f0-9]{64}$/.test(password)||
     !/^[a-f0-9]{64}$/.test(controlPassword)||project!=='codeforge-nat-'+name.slice(4)||
     process.env.DOCKER_HOST!=='unix:///var/run/docker.sock') throw new Error('Disposable Redis wrapper required')
  phase='database-setup'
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
    const { createSharedNatFixtureStore,sharedNatFixturePrefix }=await import('../src/observability/nat-shared-fixture-store.js')
    const { verifyAccessToken }=await import('../src/auth/tokens.js')
    const connectControl=async(targetPort=port)=>{
      const client=new Redis({host:'127.0.0.1',port:targetPort,username:'control',password:controlPassword,
        lazyConnect:true,enableOfflineQueue:false,autoResendUnfulfilledCommands:false,
        maxRetriesPerRequest:0,retryStrategy:()=>null,connectTimeout:1000,commandTimeout:2000,
        enableReadyCheck:false,disableClientInfo:true})
      client.on('error',()=>undefined)
      await client.connect()
      return client
    }
    let control=await connectControl()
    const stores:Array<Awaited<ReturnType<typeof createSharedNatFixtureStore>>>=[]
    const apps:Array<Awaited<ReturnType<typeof buildApp>>>=[]
    const allocate=async()=>{
      const config={namespace:randomBytes(16).toString('hex'),epoch:randomBytes(32).toString('hex'),
        key:randomBytes(32),port,password}
      const prefix=sharedNatFixturePrefix(config.namespace)
      assert.equal(await control.set(prefix+'epoch',config.epoch,'NX'),'OK')
      const a=await createSharedNatFixtureStore(config);stores.push(a)
      const b=await createSharedNatFixtureStore(config);stores.push(b)
      return {config,prefix,a,b}
    }
    try {
      phase='app-bootstrap'
      const shared=await allocate()
      let revokeSid:string|undefined
      for(const store of [shared.a,shared.b]){
        apps.push(await buildApp({natFixtureExperiment:true,natFixtureAdmission:{budget:store.budget,
          afterEarlyVerification:async()=>{
            if(revokeSid!==undefined){
              const target=revokeSid;revokeSid=undefined
              await prisma.userSession.update({where:{id:target},data:{revokedAt:new Date()}})
            }
          },
        }}))
      }
      const one=apps[0]!,two=apps[1]!
      const routes=[`/api/contests/${slug}`,`/api/contests/${slug}/submissions`,`/api/contests/${slug}/leaderboard?limit=100`]
      const routeNames=['detail','status','standings'] as const
      let ordinal=0
      const inject=(url:string,ip:string,cookie?:string)=>{
        const instance=ordinal++%2===0?one:two
        return instance.inject({method:'GET',url,remoteAddress:ip,headers:cookie?{cookie}:{}})
      }
      const verified=()=>apps.reduce((total,app)=>total+app.identityRateShadowSnapshot().groups.reduce((n,g)=>n+g.verifiedRequests,0),0)
      async function batches(n:number,width:number,task:(i:number)=>Promise<void>){
        for(let start=0;start<n;start+=width) await Promise.all(Array.from({length:Math.min(width,n-start)},(_,i)=>task(start+i)))
      }
      function percentile(samples:number[],p:number){const sorted=[...samples].sort((a,b)=>a-b);return Math.round((sorted[Math.ceil(sorted.length*p)-1]??0)*100)/100}
      async function cohort(label:string,n:number,rounds:number,width:number,ip:(i:number)=>string){
        const before=verified(),start=performance.now()
        const latency:number[]=[],counts=[0,0,0],perUser=Array<number>(n).fill(0)
        for(let round=0;round<rounds;round++){
          const route=round%routes.length
          await batches(n,width,async i=>{
            const started=performance.now()
            const reply=await inject(routes[route]!,ip(i),cookies[i]!)
            latency.push(performance.now()-started)
            assert.equal(reply.statusCode,200)
            const body=reply.json()
            if(route===0){assert.equal(body.slug,slug);assert.equal(body.isRegistered,true)}
            if(route===1) assert(Array.isArray(body)&&body.length===0)
            if(route===2) assert(Array.isArray(body.entries)&&body.total===100)
            counts[route]=(counts[route]??0)+1;perUser[i]=(perUser[i]??0)+1
          })
        }
        assert(performance.now()-start<55_000)
        assert(perUser.every(c=>c===rounds))
        assert.equal(verified()-before,n*rounds)
        console.log(JSON.stringify({cohort:label,instances:2,concurrency:width,users:n,accepted:n*rounds,throttled:0,
          byRoute:routeNames.map((name,i)=>({name,accepted:counts[i]})),p50Ms:percentile(latency,.5),
          p95Ms:percentile(latency,.95),maxMs:percentile(latency,1),elapsedMs:Math.round(performance.now()-start)}))
      }
      const fixtureStart=performance.now()
      phase='20-shared-peer';await cohort(phase,20,6,10,()=> '198.51.100.10')
      phase='100-shared-peer';await cohort(phase,100,3,20,()=> '198.51.100.11')
      phase='20-distinct-peer-control';await cohort(phase,20,6,10,i=>`203.0.113.${i+1}`)
      phase='mixed-noisy-actor'
      const secondSession=await session(users[0]!)
      let acceptedNoise=0,accountDenied=0,tentativeDenied=0,neighborAccepted=false
      await batches(151,10,async i=>{
        if(i===75){
          const neighbor=await inject(routes[1]!,'198.51.100.10',cookies[99]!)
          assert.equal(neighbor.statusCode,200);neighborAccepted=true;return
        }
        const response=await inject(routes[0]!,i%2===0?'198.51.100.10':'198.51.100.13',i%2===0?cookies[0]!:secondSession)
        if(response.statusCode===200) acceptedNoise++
        else {
          assert.equal(response.statusCode,429)
          const code=response.json().error.code
          if(code==='FIXTURE_ACCOUNT_LIMIT') accountDenied++
          else if(code==='FIXTURE_TENTATIVE_LIMIT') tentativeDenied++
          else throw new Error('Unexpected shared actor throttle')
        }
      })
      assert.equal(acceptedNoise,25);assert.equal(accountDenied,80);assert.equal(tentativeDenied,45);assert(neighborAccepted)
      assert(performance.now()-fixtureStart<55_000,'Shared account windows must not reset mid-experiment')
      console.log(JSON.stringify({noiseAttempts:150,acceptedNoise,accountDenied,tentativeDenied,neighborAccepted}))
      phase='auth-csrf-revocation'
      const revoked=await session(users[4]!,{revoked:true})
      const expired=await session(users[1]!,{expired:true})
      await prisma.user.update({where:{id:users[2]!.id},data:{isBanned:true}})
      for(const token of [revoked,expired,cookies[2]!,'cf_at=invalid-synthetic-token']){
        assert.equal((await inject(routes[1]!,'198.51.100.12',token)).statusCode,401)
      }
      const raceCookie=await session(users[5]!)
      revokeSid=verifyAccessToken(raceCookie.slice('cf_at='.length)).sid
      assert.equal((await inject(routes[1]!,'198.51.100.12',raceCookie)).statusCode,401)
      assert.equal(revokeSid,undefined)
      assert.equal((await one.inject({method:'POST',url:`/api/contests/${slug}/withdraw`,
        remoteAddress:'198.51.100.12',headers:{cookie:cookies[3]!}})).statusCode,403)
      assert.equal(await prisma.contestParticipant.count({where:{contestId:contest.id,status:'REGISTERED'}}),100)
      assert.equal(await prisma.contestSubmission.count(),0);assert.equal(await prisma.practiceJob.count(),0)
      console.log('PASS: real revoked/expired/banned/invalid auth, revoke-between-reads, CSRF and no mutations')
      phase='original-ip-and-shared-coarse'
      for(let i=0;i<101;i++){
        const response=await one.inject({method:'GET',url:routes[1]!,remoteAddress:'198.51.100.14',
          headers:{cookie:'cf_at=invalid-synthetic-token','x-forwarded-for':`203.0.113.${i+1}`}})
        assert.equal(response.statusCode,i<100?401:429)
        if(i===100) assert.equal(response.headers['x-codeforge-rate-limit-source'],'http-rate-limit')
      }
      let anonymousDenied=0,ipDenied=0,coarseDenied=0
      await batches(1001,10,async i=>{
        const response=await inject(routes[1]!,'198.51.100.15')
        if(response.statusCode===401) anonymousDenied++
        else{
          assert.equal(response.statusCode,429)
          if(response.json().error.code==='FIXTURE_COARSE_LIMIT') coarseDenied++
          else {assert.equal(response.headers['x-codeforge-rate-limit-source'],'http-rate-limit');ipDenied++}
        }
        void i
      })
      assert.equal(anonymousDenied,200);assert.equal(ipDenied,800);assert.equal(coarseDenied,1)
      console.log(JSON.stringify({anonymousDenied,ipDenied,coarseDenied,originalIpPerInstance:true,spoofRejected:true}))

      phase='atomic-count-and-real-ttl'
      const ttl=await allocate()
      const key=ttl.prefix+'bucket:'+createHmac('sha256',ttl.config.key).update('detail').update('\0').update('synthetic-ttl').digest('hex')
      const consume=(i:number)=>(i%2===0?ttl.a:ttl.b).budget.consume('detail','synthetic-ttl',3)
      const outcomes=await Promise.all(Array.from({length:20},(_,i)=>consume(i)))
      assert.equal(outcomes.filter(Boolean).length,3)
      const first=await control.pttl(key)
      assert(first>0&&first<=60000)
      await new Promise(resolve=>setTimeout(resolve,1000))
      assert.equal(await consume(0),false)
      const remaining=await control.pttl(key)
      assert(remaining>0&&remaining<first)
      await new Promise(resolve=>setTimeout(resolve,remaining+150))
      assert.equal(await consume(1),true)
      assert.equal(await control.get(key),'1')
      console.log('PASS: two independent clients atomically admit exact remainder; real TTL expires and denial does not refresh')
      phase='bounded-capacity'
      const capacity=await allocate()
      await batches(4096,20,async i=>{assert.equal(await (i%2===0?capacity.a:capacity.b).budget.consume('detail',`synthetic-cap-${i}`,3),true)})
      await assert.rejects(capacity.a.budget.consume('detail','synthetic-over-cap',3))
      assert.equal(await control.zcard(capacity.prefix+'active'),4096)
      await assert.rejects(capacity.a.budget.consume('detail','synthetic-cap-0',3))
      console.log('PASS: capacity 4096, extra key fails closed and client latched')
      phase='malformed-state'
      const malformed=await allocate()
      const malformedKey=malformed.prefix+'bucket:'+createHmac('sha256',malformed.config.key).update('detail').update('\0').update('synthetic-malformed').digest('hex')
      assert.equal(await control.set(malformedKey,'1'),'OK') // Deliberately no TTL on isolated fixture key.
      await assert.rejects(malformed.a.budget.consume('detail','synthetic-malformed',3))
      await assert.rejects(malformed.b.budget.consume('detail','synthetic-malformed',3))
      console.log('PASS: malformed missing-TTL state fails closed on both clients')
      phase='missing-epoch'
      const absent=await allocate()
      await control.del(absent.prefix+'epoch')
      await assert.rejects(absent.a.budget.consume('detail','synthetic-epoch',3))
      await assert.rejects(absent.b.budget.consume('detail','synthetic-epoch',3))
      console.log('PASS: both clients deny absent epoch')
      phase='pause-command'
      assert.equal(await control.call('CLIENT','PAUSE','1300','ALL'),'OK')
      console.log('PASS: isolated Redis pause acknowledged')
      phase='pause-timeout-http'
      const timeoutResults=await Promise.all([one.inject({method:'GET',url:routes[1]!,remoteAddress:'198.51.100.20',headers:{cookie:cookies[8]!}}),
        two.inject({method:'GET',url:routes[1]!,remoteAddress:'198.51.100.21',headers:{cookie:cookies[9]!}})])
      console.log(JSON.stringify({checkpoint:'paused-http',statuses:timeoutResults.map(r=>r.statusCode)}))
      assert(timeoutResults.every(r=>r.statusCode===503))
      phase='resumed-latch'
      await new Promise(resolve=>setTimeout(resolve,1400))
      const resumed=await inject(routes[1]!,'198.51.100.22',cookies[8]!)
      console.log(JSON.stringify({checkpoint:'resumed-latch',status:resumed.statusCode}))
      assert.equal(resumed.statusCode,503)
      // Restart only the exact wrapper-generated local project Redis service.
      control.disconnect()
      const root=fileURLToPath(new URL('../../../',import.meta.url))
      const args=['compose','-p',project,'-f','docker-compose.phase2.yml','-f','docker-compose.nat-shared.yml']
      phase='restart-service'
      execFileSync('docker',[...args,'restart','redis'],{cwd:root,stdio:'ignore',timeout:60_000})
      console.log('PASS: exact disposable Redis service restart exited successfully')
      phase='restart-health'
      execFileSync('docker',[...args,'up','-d','--wait','redis'],{cwd:root,stdio:'ignore',timeout:60_000})
      console.log('PASS: restarted disposable Redis service healthy')
      phase='restart-loopback-port'
      // A dynamic host port can change upon container restart. Discover only
      // the exact guarded service; the original clients remain latched and
      // are never reconnected or reconfigured.
      const address=execFileSync('docker',[...args,'port','redis','6379'],{cwd:root,encoding:'utf8',timeout:5_000,stdio:['ignore','pipe','ignore']}).trim()
      const matched=/^127\.0\.0\.1:([0-9]+)$/.exec(address)
      const restartPort=Number(matched?.[1])
      assert(matched&&Number.isInteger(restartPort)&&restartPort>=1024&&restartPort<=65535)
      console.log(JSON.stringify({checkpoint:'restart-loopback',portChanged:restartPort!==port}))
      phase='restart-new-control'
      control=await connectControl(restartPort)
      phase='restart-epoch'
      assert.equal(await control.get(shared.prefix+'epoch'),null)
      console.log('PASS: restarted service has no old epoch')
      phase='restart-fresh-client'
      process.env.CODEFORGE_NAT_REDIS_PORT=String(restartPort)
      const newClient=await createSharedNatFixtureStore({...shared.config,port:restartPort});stores.push(newClient)
      await assert.rejects(newClient.budget.consume('detail','synthetic-restart',3))
      assert.equal(await control.get(shared.prefix+'epoch'),null)
      console.log('PASS: newly connected client denies absent epoch without creating it')
      phase='restart-old-clients'
      const oldStatuses=await Promise.all(apps.map(async app=>(await app.inject({method:'GET',url:routes[1]!,remoteAddress:'198.51.100.23',
        headers:{cookie:cookies[8]!}})).statusCode))
      console.log(JSON.stringify({checkpoint:'old-clients-after-restart',statuses:oldStatuses}))
      assert(oldStatuses.every(status=>status===503))
      console.log('PASS: missing epoch, actual pause/timeout, resumed server and lost-state restart all fail closed; no retry or fallback')
    } finally {
      await Promise.all(apps.map(app=>app.close()))
      for(const store of stores) store.close()
      control.disconnect()
    }
  } finally {await prisma.$disconnect()}
}
main().catch(()=>{console.error('FAIL: disposable shared fixture phase='+phase+' (no raw details).');process.exitCode=1})
