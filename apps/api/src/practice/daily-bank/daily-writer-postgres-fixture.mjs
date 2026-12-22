// Real PostgreSQL/Prisma integration fixture. No API, judge, AI or production data.
// Run ONLY against a fresh migrated, disposable local DB. Synthetic rows remain
// intentionally because the assignment/withdrawal records are append-only.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

const NAME='codeforge_daily_writer_fixture'
function requireLocalFixture() {
  if (process.env.CODEFORGE_DAILY_WRITER_FIXTURE!=='1') throw new Error('Explicit fixture opt-in required')
  let url
  try { url=new URL(process.env.DATABASE_URL ?? '') } catch { throw new Error('Invalid fixture database URL') }
  if (!['postgresql:','postgres:'].includes(url.protocol) ||
      !['127.0.0.1','[::1]'].includes(url.hostname) || !url.port ||
      url.pathname !== '/'+NAME || url.hash) throw new Error('Exact loopback fixture database required')
  const options=new Set()
  for(const [key,value] of url.searchParams) {
    if(options.has(key) || !(
      (key==='schema' && value==='public') ||
      (key==='connection_limit' && /^([2-9]|10)$/.test(value)) ||
      (key==='sslmode' && ['disable','prefer'].includes(value))
    )) throw new Error('Unsupported fixture connection option')
    options.add(key)
  }
}
requireLocalFixture()
// Import only after guard; never initialize the default database prior to it.
const { prisma } = await import('@codeforge/db')
const { PracticePackage } = await import('@codeforge/shared')
const { dailyInspectionValidation: validation } = await import('./daily-inspection-adapter.ts')
const { inspectDailyAssignmentGate, writeDailyAssignment } = await import('./daily-inspection.mjs')

async function clock(db) {
  const rows=await db.$queryRaw`SELECT statement_timestamp() AS "now"`
  assert.equal(rows.length,1)
  assert.ok(rows[0].now instanceof Date)
  return rows[0].now
}
async function checkIdentity(db) {
  const [identity]=await db.$queryRaw`SELECT current_database() AS db, current_schema() AS "schema",
    host(inet_server_addr()) AS host`
  assert.equal(identity.db,NAME)
  assert.equal(identity.schema,'public')
  assert.ok(['127.0.0.1','::1'].includes(identity.host),'DB server must be loopback')
}
const ids=Object.fromEntries(['operator','reviewer','author','badOperator','problem','version','job','audit','runtime']
  .map(key=>[key,randomUUID()]))
const policy={synthetic:'fixture-only-no-actual-runtime-certificate'}
const policyHash=validation.hash(validation.canonical(policy))
const evidenceHash=validation.hash('fixture-evidence:'+ids.runtime)
const pkg=PracticePackage.parse({
  title:'Synthetic disposable fixture', statementMd:'Fixture only; never run code.', constraints:'Synthetic bounds.',
  inputFormat:'',outputFormat:'',difficultyBand:'easy',tags:['array'],mode:'STDIO',signature:null,
  languages:['python'],limits:{timeMs:1000,memoryKb:65536,outputKb:32},checker:{kind:'exact'},
  cases:[{input:'1',output:'1',sample:true},{input:'SYNTHETIC-HIDDEN',output:'SYNTHETIC-HIDDEN',sample:false}],
  references:[{language:'python',code:'print("FIXTURE-ONLY-NOT-EXECUTED")',complexity:'O(1)'}],
  rightsBasis:'Original synthetic disposable fixture.',
})
const packageHash=validation.hash(validation.canonical(pkg))
const approvedAt=new Date('2000-01-01T00:00:00.000Z')
const verifiedAt=new Date('2000-01-01T00:00:00.000Z')
const counters=async db=>Promise.all([
  db.user.count(),db.problem.count(),db.practiceVersion.count(),db.practiceJob.count(),
  db.practiceJudgeRuntime.count(),db.auditLog.count(),db.dailyChallenge.count(),
  db.dailyPracticeAssignment.count(),db.dailyPracticeWithdrawal.count(),
])
async function seed() {
  return prisma.$transaction(async tx=>{
    await checkIdentity(tx)
    // Prevent concurrent fixture seeding; exact fresh-table checks before writes.
    await tx.$executeRaw`LOCK TABLE "User", "Problem", "PracticeVersion", "PracticeJob",
      "PracticeJudgeRuntime", "AuditLog", "DailyChallenge", "DailyPracticeAssignment", "DailyPracticeWithdrawal"
      IN ACCESS EXCLUSIVE MODE`
    assert.deepEqual(await counters(tx),Array(9).fill(0),'Disposable fixture tables must be empty')
    const now=await clock(tx)
    const elapsed=now.valueOf()%86400000
    assert.ok(elapsed>30000 && elapsed<86400000-30000,'Run at least 30 seconds from UTC midnight')
    const day=now.toISOString().slice(0,10)
    const expiry=new Date(now.valueOf()+120000)
    for(const [key,role] of [['operator','ADMIN'],['reviewer','REVIEWER'],['author','PROBLEM_SETTER'],['badOperator','USER']]) {
      await tx.user.create({data:{id:ids[key],username:'fixture-'+ids[key],email:ids[key]+'@example.invalid',
        role,emailVerifiedAt:verifiedAt}})
    }
    await tx.problem.create({data:{id:ids.problem,slug:'fixture-'+ids.problem,title:pkg.title,
      statementMd:pkg.statementMd,inputFormat:pkg.inputFormat,outputFormat:pkg.outputFormat,constraints:pkg.constraints,
      difficultyBand:pkg.difficultyBand,tags:pkg.tags,authorId:ids.author,isPublic:true,status:'PUBLISHED',version:1,
      publishedAt:approvedAt}})
    await tx.practiceVersion.create({data:{id:ids.version,problemId:ids.problem,number:1,authorId:ids.author,
      package:pkg,packageHash,status:'PUBLISHED',reviewerId:ids.reviewer,rightsBasis:pkg.rightsBasis,
      approvedAt,publishedAt:approvedAt,validation:{executed:true,packageHash,policyHash,jobs:[ids.job]}}})
    await tx.practiceJob.create({data:{id:ids.job,ownerId:ids.author,versionId:ids.version,kind:'VALIDATE',
      scope:'PRACTICE',language:'python',source:pkg.references[0].code,sourceHash:validation.hash(pkg.references[0].code),
      requestHash:validation.hash('fixture-request:'+ids.job),idempotencyKey:ids.job,
      policy:{...policy,packageHash},state:'TERMINAL',verdict:'ACCEPTED',privateResult:{executed:true,fixtureOnly:true}}})
    await tx.auditLog.create({data:{id:ids.audit,action:'practice.publish',actorId:ids.reviewer,target:ids.version,
      createdAt:approvedAt,payload:{rightsConfirmed:true,packageHash,policyHash,rightsBasis:pkg.rightsBasis}}})
    await tx.practiceJudgeRuntime.create({data:{id:ids.runtime,policy,policyHash,evidenceHash,
      verifiedAt,heartbeatAt:now,expiresAt:expiry}})
    return {day,problemId:ids.problem,immutableVersionId:ids.version}
  },{isolationLevel:'Serializable',timeout:20000})
}
// Explicit synthetic trust dependency, scoped to the generated receipt only.
// This is NOT a genuine certificate, worker execution or production verifier.
function fixtureBinding(runtime,now,expiry=runtime.expiresAt) {
  if(runtime.id!==ids.runtime || runtime.policyHash!==policyHash || runtime.evidenceHash!==evidenceHash ||
      expiry<=now || expiry>runtime.expiresAt) return null
  return {status:'VERIFIED_RUNTIME_BINDING',bindingId:'synthetic-fixture-only-'+ids.runtime,
    runtimeId:runtime.id,policyHash,evidenceHash,verifiedAt,expiresAt:expiry}
}
const deps={validation,verifyRuntimeBinding:async(_tx,runtime,now)=>fixtureBinding(runtime,now)}
const count=()=>prisma.dailyPracticeAssignment.count()
const reason=async(p,expected)=>{
  const result=await p
  assert.equal(result.reason,expected,'Incorrect fail-closed status')
  assert.equal(result.publicExposure,false)
}
async function main() {
  await checkIdentity(prisma)
  const approval=await seed()
  const write=(request=approval,dependencies=deps,by=ids.operator,db=prisma)=>
    writeDailyAssignment(db,by,request,dependencies)
  const inspected=await inspectDailyAssignmentGate(prisma,ids.operator,deps)
  assert.equal(inspected.status,'READY_FOR_OPERATOR_REVIEW')
  assert.equal(inspected.immutableVersionId,ids.version)
  await reason(write(approval,{validation}),'NO_VERIFIED_RUNTIME_BINDING')
  await reason(write(approval,deps,ids.badOperator),'OPERATOR_REQUIRED')
  await reason(write({...approval,immutableVersionId:randomUUID()}),'APPROVED_CANDIDATE_CHANGED')
  await reason(write(approval,{validation,verifyRuntimeBinding:async()=>({status:'VERIFIED_RUNTIME_BINDING',policyHash})}),
    'NO_VERIFIED_RUNTIME_BINDING')
  await prisma.problem.update({where:{id:ids.problem},data:{isPublic:false}})
  await reason(write(),'NO_UNUSED_QUALIFIED_BANK')
  await prisma.problem.update({where:{id:ids.problem},data:{isPublic:true}})
  await prisma.auditLog.update({where:{id:ids.audit},data:{payload:{rightsConfirmed:false,packageHash,policyHash,rightsBasis:pkg.rightsBasis}}})
  await reason(write(),'PUBLICATION_EVIDENCE_INVALID')
  await prisma.auditLog.update({where:{id:ids.audit},data:{payload:{rightsConfirmed:true,packageHash,policyHash,rightsBasis:pkg.rightsBasis}}})
  assert.equal(await count(),0)
  console.log('PASS actual guard, parser/reference receipt and denied writer cases')

  // Real insert followed by real DB clock expiry in the same transaction. Only
  // a synthetic binding lifetime is shortened; no clock values are fabricated.
  const refreshRuntime=async()=>{
    const now=await clock(prisma)
    await prisma.practiceJudgeRuntime.update({where:{id:ids.runtime},data:{heartbeatAt:now,expiresAt:new Date(now.valueOf()+120000)}})
  }
  await refreshRuntime()
  let bindingCall=0, insertReached=false, shortExpiry
  const expiryDeps={validation,verifyRuntimeBinding:async(_tx,runtime,now)=>{
    if(++bindingCall===2) shortExpiry=new Date(now.valueOf()+4000)
    return fixtureBinding(runtime,now,shortExpiry ?? runtime.expiresAt)
  }}
  const delayedDb={$transaction:(fn,options)=>prisma.$transaction(tx=>{
    const delayedCreate=async args=>{
      const row=await tx.dailyPracticeAssignment.create(args)
      insertReached=true
      // SQL computes the delay against the real database time. Hard cap 5s.
      await tx.$queryRaw`SELECT 1 AS waited FROM pg_sleep(LEAST(5.0,GREATEST(0.0,
        EXTRACT(EPOCH FROM (${shortExpiry.toISOString()}::timestamptz - statement_timestamp()))+0.1)))`
      return row
    }
    // Prisma interactive transaction delegate methods remain bound to their owners.
    const wrapped={
      $queryRaw:tx.$queryRaw.bind(tx),user:tx.user,practiceJudgeRuntime:tx.practiceJudgeRuntime,
      dailyChallenge:tx.dailyChallenge,practiceVersion:tx.practiceVersion,auditLog:tx.auditLog,practiceJob:tx.practiceJob,
      dailyPracticeAssignment:{findMany:tx.dailyPracticeAssignment.findMany.bind(tx.dailyPracticeAssignment),create:delayedCreate},
    }
    return fn(wrapped)
  },options)}
  await reason(write(approval,expiryDeps,ids.operator,delayedDb),'NO_VERIFIED_RUNTIME_BINDING')
  assert.equal(insertReached,true,'Must exercise post-insert rollback, not merely pre-insert rejection')
  assert.equal(await count(),0)
  console.log('PASS real post-insert expiry rollback')

  // Synchronize two genuinely distinct transactions at their second verification
  // so each has read an unreserved day before insertion. Bounded barrier.
  await refreshRuntime()
  let arrived=0, release
  const barrier=new Promise(resolve=>{release=resolve})
  function racingDeps() {
    let calls=0
    return {validation,verifyRuntimeBinding:async(_tx,runtime,now)=>{
      if(++calls===2) {
        if(++arrived===2) release(true)
        let timer
        const ready=await Promise.race([barrier,new Promise(resolve=>{timer=setTimeout(()=>resolve(false),3000)})])
        clearTimeout(timer)
        if(!ready) return null
      }
      return fixtureBinding(runtime,now)
    }}
  }
  const results=await Promise.all([write(approval,racingDeps()),write(approval,racingDeps())])
  assert.equal(arrived,2,'Both transactions must reach pre-insert barrier')
  assert.equal(results.filter(r=>r.status==='ASSIGNED_INTERNAL').length,1)
  assert.equal(results.filter(r=>r.reason==='ASSIGNMENT_RACE_RETRY_REQUIRED'||r.status==='ALREADY_ASSIGNED_INTERNAL').length,1)
  assert.equal(await count(),1)
  const existing=await prisma.dailyPracticeAssignment.findUnique({where:{day:new Date(approval.day+'T00:00:00.000Z')}})
  assert.equal(existing.versionId,ids.version)
  assert.equal(existing.packageHash,packageHash)
  assert.equal(existing.policyHash,policyHash)
  assert.equal(existing.assignedById,ids.operator)
  assert.equal(existing.publicationAuditId,ids.audit)
  assert.equal(existing.assignedAt.toISOString().slice(0,10),approval.day)
  const replay=await write()
  assert.equal(replay.status,'ALREADY_ASSIGNED_INTERNAL')
  assert.equal(replay.assignmentId,existing.id)
  await reason(write({...approval,immutableVersionId:randomUUID()}),'DAY_CONFLICT')
  assert.equal(await count(),1)
  console.log('PASS actual concurrent writers, exact immutable assignment and replay')

  await prisma.practiceVersion.update({where:{id:ids.version},data:{status:'WITHDRAWN',withdrawnAt:await clock(prisma)}})
  await reason(write(),'RELEASE_NOT_CURRENT')
  await prisma.dailyPracticeWithdrawal.create({data:{assignmentId:existing.id,actorId:ids.operator,
    reason:'Synthetic disposable fixture withdrawal'}})
  await reason(write(),'DAY_WITHDRAWN')
  assert.equal(await count(),1)
  assert.equal(await prisma.dailyPracticeWithdrawal.count(),1)
  assert.equal(await prisma.dailyChallenge.count(),0)
  console.log('PASS actual tombstone preserves assignment; no legacy writes')
}
try {
  await main()
  console.log('Daily writer PostgreSQL fixture passed; disposable synthetic rows retained')
} finally {
  await prisma.$disconnect()
}
