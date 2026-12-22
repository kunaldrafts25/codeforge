/* eslint-disable no-console -- Bounded synthetic acceptance milestones and sanitized failure only. */
/**
 * Disposable actual PostgreSQL authorization/ledger fixture only.
 * No candidate source execution, runtime qualification, user data, or live services.
 */
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { prisma, enqueuePracticeJob, rejudgePracticeJob, rejudgeContestSubmission } from '@codeforge/db'
import { canonical, hash } from '../src/practice/package.js'
import { finalizeContest, replayChronologicalContests } from '../src/contests/settlement.js'
import { queueSettlementOperation, retrySettlementOperation, processSettlementJobsOnce } from '../src/contests/operations.js'

const reason = 'Original disposable scope fixture'
const marker = hash('synthetic scope fixture; not a verified worker or package')
const source = 'print(1)' // Inert synthetic DB text; no worker is started in this database.
const policy = { fixture: true, packageHash: marker }
const denied = { code: 'CONTEST_NOT_FOUND' }

async function main() {
  const url = new URL(process.env.DATABASE_URL ?? '')
  const name = url.pathname.slice(1)
  if (process.env.CODEFORGE_GLOBAL_SCOPE_FIXTURE !== '1' ||
      process.env.SEED_DISPOSABLE_DATABASE !== '1' ||
      process.env.NODE_ENV !== 'test' || process.env.FORGE_PRACTICE_ENABLED !== '0' ||
      url.protocol !== 'postgresql:' || url.hostname !== '127.0.0.1' ||
      url.username !== 'phase2' || !url.port || url.search || url.hash ||
      !/^phase2_[a-f0-9]{32}_scope$/.test(name)) {
    throw new Error('Explicit fresh disposable loopback scope database required')
  }
  const actual = await prisma.$queryRaw<Array<{name:string}>>`SELECT current_database() AS name`
  assert.equal(actual[0]?.name,name,'Actual database does not match the disposable namespace')
  const existing = await Promise.all([prisma.user.count(),prisma.club.count(),prisma.problem.count(),
    prisma.practiceVersion.count(),prisma.practiceJob.count(),prisma.contest.count(),
    prisma.contestRatingLedger.count(),prisma.contestSettlementJob.count(),prisma.auditLog.count()])
  assert(existing.every(count => count===0),'Refuse to write to a nonempty fixture database')

  const actor = await prisma.user.create({data:{email:'fixture-admin@example.test',username:'fixture-admin',role:'ADMIN'}})
  const reviewer = await prisma.user.create({data:{email:'fixture-reviewer@example.test',username:'fixture-reviewer',role:'REVIEWER'}})
  const one = await prisma.user.create({data:{email:'fixture-one@example.test',username:'fixture-one'}})
  const two = await prisma.user.create({data:{email:'fixture-two@example.test',username:'fixture-two'}})
  const club = await prisma.club.create({data:{slug:'fixture-private',name:'Synthetic club'}})

  const createProblem = async (slug:string,ownerClubId:string|null) => {
    const problem = await prisma.problem.create({data:{
      slug,title:'Synthetic fixture task',statementMd:'Synthetic inert task',inputFormat:'None',
      outputFormat:'One integer',constraints:'Synthetic fixture only',difficultyBand:'easy',
      authorId:actor.id,ownerClubId,status:'PUBLISHED',isPublic:ownerClubId===null,
    }})
    const version = await prisma.practiceVersion.create({data:{
      problemId:problem.id,number:1,authorId:actor.id,status:'PUBLISHED',
      package:{synthetic:true,executed:false},packageHash:marker,
      validation:{synthetic:true,executed:false},reviewerId:reviewer.id,approvedAt:new Date(),publishedAt:new Date(),
      rightsBasis:'Synthetic fixture only; not qualified'
    }})
    return {problem,version}
  }
  const globalProblem = await createProblem('fixture-global',null)
  const clubProblem = await createProblem('fixture-club',club.id)

  const createContest = async (slug:string,ownerClubId:string|null,day:number,isRated:boolean) => {
    const startTime = new Date(Date.UTC(2025,0,day,12))
    const endTime = new Date(Date.UTC(2025,0,day,13))
    return prisma.contest.create({data:{
      slug,title:'Synthetic fixture contest',ownerClubId,isPublic:ownerClubId===null,
      isRated,status:'FINALIZED',startTime,endTime,
    }})
  }
  const prefixClub = await createContest('fixture-club-prefix',club.id,1,true)
  const global = await createContest('fixture-global-contest',null,2,true)
  const laterClub = await createContest('fixture-club-later',club.id,3,true)
  const corruptGlobal = await createContest('fixture-global-foreign-version',null,4,false)

  const createManifest = async (contest:typeof global,assignment:typeof globalProblem) => {
    const manifest = await prisma.contestManifest.create({data:{
      contestId:contest.id,title:contest.title,slug:contest.slug,startTime:contest.startTime,endTime:contest.endTime,
      registrationOpensAt:new Date(contest.startTime.getTime()-60_000),
      registrationClosesAt:contest.startTime,authorId:actor.id,reviewerId:reviewer.id,approvedAt:new Date(),
      isRated:contest.isRated,status:'SEALED',
      problems:[{label:'A',orderIndex:0,problemId:assignment.problem.id,versionId:assignment.version.id,
        packageHash:marker,points:100,title:assignment.problem.title}],manifestHash:marker,runtimePolicyHash:marker,
    }})
    await prisma.contest.update({where:{id:contest.id},data:{activeManifestId:manifest.id}})
    return manifest
  }
  const globalManifest = await createManifest(global,globalProblem)
  const clubManifest = await createManifest(laterClub,clubProblem)
  const corruptManifest = await createManifest(corruptGlobal,clubProblem)
  const createJob = async (ownerId:string,versionId:string,contestId:string|null,verdict:string) =>
    prisma.practiceJob.create({data:{
      ownerId,versionId,contestId,scope:contestId?'CONTEST':'PRACTICE',
      kind:'SUBMIT',language:'python',source,sourceHash:hash(source),
      requestHash:marker,idempotencyKey:randomUUID(),policy,state:'TERMINAL',
      verdict,finishedAt:new Date(),
    }})
  const submission = async (contest:typeof global,manifestId:string,assignment:typeof globalProblem,
    ownerId:string,verdict:string,minutes:number) => {
    const admittedAt = new Date(contest.startTime.getTime()+minutes*60_000)
    const job = await createJob(ownerId,assignment.version.id,contest.id,verdict)
    return prisma.contestSubmission.create({data:{
      contestId:contest.id,manifestId,problemId:assignment.problem.id,versionId:assignment.version.id,
      userId:ownerId,jobId:job.id,problemLabel:'A',language:'python',source,sourceHash:hash(source),
      idempotencyKey:randomUUID(),admittedAt,state:'TERMINAL',verdict,isAuthoritative:true,
    }})
  }
  await prisma.contestParticipant.createMany({data:[{contestId:global.id,userId:one.id},{contestId:global.id,userId:two.id}]})
  const globalSubmission = await submission(global,globalManifest.id,globalProblem,one.id,'ACCEPTED',10)
  await submission(global,globalManifest.id,globalProblem,two.id,'WRONG_ANSWER',20)
  const clubSubmission = await submission(laterClub,clubManifest.id,clubProblem,one.id,'ACCEPTED',10)
  const foreignSubmission = await submission(corruptGlobal,corruptManifest.id,clubProblem,one.id,'ACCEPTED',10)
  const globalPractice = await createJob(two.id,globalProblem.version.id,null,'ACCEPTED')
  const clubPractice = await createJob(two.id,clubProblem.version.id,null,'ACCEPTED')

  // Seed clearly synthetic prior/later club rating records and a global prior
  // generation. The global replay must never consume or update the club ledger.
  const ledger = (contestId:string,userId:string,oldRating:number,newRating:number) => ({
    contestId,userId,oldRating,newRating,delta:newRating-oldRating,rank:1,manifestHash:marker,scoringHash:marker,
  })
  await prisma.contestRatingLedger.createMany({data:[
    ledger(prefixClub.id,one.id,2200,2400),ledger(laterClub.id,two.id,2500,2600),
    ledger(global.id,one.id,1500,1510),ledger(global.id,two.id,1500,1490),
  ]})
  const clubIds = [prefixClub.id,laterClub.id]
  const clubLedgers = () => prisma.contestRatingLedger.findMany({
    where:{contestId:{in:clubIds}},orderBy:{id:'asc'},
  })
  const clubRows = () => prisma.contest.findMany({where:{id:{in:clubIds}},orderBy:{id:'asc'}})
  const beforeLedgers = JSON.stringify(await clubLedgers())
  const beforeClubRows = JSON.stringify(await clubRows())

  const foreignRequest = {contestId:laterClub.id,actorId:actor.id,type:'REPLAY' as const,reason}
  const queued = await prisma.contestSettlementJob.create({data:{
    contestId:laterClub.id,actorId:actor.id,operationId:randomUUID(),type:'REPLAY',
    request:foreignRequest,requestHash:hash(canonical(foreignRequest)),state:'QUEUED',
  }})
  const deadLetter = await prisma.contestSettlementJob.create({data:{
    contestId:laterClub.id,actorId:actor.id,operationId:randomUUID(),type:'REPLAY',
    request:foreignRequest,requestHash:hash(canonical(foreignRequest)),state:'DEAD_LETTER',
  }})
  const beforeForeignJobs = JSON.stringify(await prisma.contestSettlementJob.findMany({
    where:{contestId:laterClub.id},orderBy:{id:'asc'},
  }))
  await assert.rejects(finalizeContest(laterClub.id,actor.id),denied)
  await assert.rejects(replayChronologicalContests(laterClub.id,actor.id,reason),denied)
  await assert.rejects(queueSettlementOperation(randomUUID(),foreignRequest),denied)
  await assert.rejects(retrySettlementOperation(laterClub.id,deadLetter.operationId,actor.id,reason),{code:'OPERATION_NOT_FOUND'})
  assert.equal(await processSettlementJobsOnce(),false,'Global settlement worker must not claim existing club jobs')
  console.log('PASS: actual global operation entry points, retry and worker claim reject club scope')

  const result = await queueSettlementOperation(randomUUID(),{contestId:global.id,actorId:actor.id,type:'REPLAY',reason})
  assert.equal(result.state,'QUEUED')
  assert.equal(await processSettlementJobsOnce(),true,'Global replay must publish through actual settlement path')
  const settled = await prisma.contestSettlementJob.findUniqueOrThrow({where:{id:result.settlementJobId}})
  assert.equal(settled.state,'COMPLETED')
  assert((settled.payload as {replayedContestsCount?:number}|null)?.replayedContestsCount===1,
    'Global chronological replay must exclude later club contests')
  const currentLedger = await prisma.contestRatingLedger.findMany({where:{contestId:global.id,isAuthoritative:true}})
  assert.equal(currentLedger.length,2)
  assert(currentLedger.every(row=>row.oldRating===1500 && row.generation===2),
    'Global replay must not use foreign earlier ledger prefix')
  assert.equal(await prisma.contestScoreboardSnapshot.count({where:{contestId:{in:clubIds}}}),0)
  assert(JSON.stringify(await clubLedgers())===beforeLedgers,'Club rating ledger changed')
  assert(JSON.stringify(await clubRows())===beforeClubRows,'Club contest row changed')
  assert(JSON.stringify(await prisma.contestSettlementJob.findMany({where:{contestId:laterClub.id},orderBy:{id:'asc'}}))===beforeForeignJobs,
    'Foreign settlement job rows changed')
  assert.equal((await prisma.contestSettlementJob.findUniqueOrThrow({where:{id:queued.id}})).state,'QUEUED')
  console.log('PASS: actual global replay isolated from club prefix, suffix, ledger and settlement records')

  const counts = async () => [await prisma.practiceJob.count(),await prisma.contestSubmission.count(),
    await prisma.practiceOutbox.count(),await prisma.auditLog.count()]
  const before = await counts()
  await assert.rejects(enqueuePracticeJob(prisma,{ownerId:two.id,versionId:clubProblem.version.id,
    kind:'VALIDATE',language:'python',source,idempotencyKey:randomUUID(),policy}),/Version is not published/)
  await assert.rejects(rejudgePracticeJob(prisma,{id:clubPractice.id,actorId:actor.id,reason,idempotencyKey:randomUUID()}),
    /Practice job not found/)
  for (const target of [clubSubmission,foreignSubmission]) {
    await assert.rejects(rejudgeContestSubmission(prisma,{submissionId:target.id,contestId:target.contestId,
      actorId:actor.id,reason,idempotencyKey:randomUUID()}),/Contest submission.*not found/)
  }
  await assert.rejects(rejudgeContestSubmission(prisma,{submissionId:globalSubmission.id,contestId:laterClub.id,
    actorId:actor.id,reason,idempotencyKey:randomUUID()}),/Submission does not belong/)
  assert.deepEqual(await counts(),before,'Denied direct queue/rejudge must not add any jobs, lineage, outbox or audit rows')
  const globalReplacement = await rejudgePracticeJob(prisma,{id:globalPractice.id,actorId:actor.id,reason,idempotencyKey:randomUUID()})
  assert.equal(globalReplacement.versionId,globalProblem.version.id)
  assert.equal(globalReplacement.state,'QUEUED')
  const globalContestReplacement = await rejudgeContestSubmission(prisma,{submissionId:globalSubmission.id,contestId:global.id,
    actorId:actor.id,reason,idempotencyKey:randomUUID()})
  assert.equal(globalContestReplacement.submission.generation,2)
  assert.equal(globalContestReplacement.job.state,'QUEUED')
  assert.equal((await prisma.contestSubmission.findUniqueOrThrow({where:{id:clubSubmission.id}})).isAuthoritative,true)
  assert.equal((await prisma.contestSubmission.findUniqueOrThrow({where:{id:foreignSubmission.id}})).isAuthoritative,true)
  console.log('PASS: actual global queue/rejudge persistence and foreign no-write checks; no judge execution')
  console.log('PASS: disposable scope integration')
}

main().finally(()=>prisma.$disconnect()).catch(error=>{
  const code = error && typeof error === 'object' && 'code' in error && typeof error.code === 'string' &&
    /^[A-Z0-9_]{1,64}$/.test(error.code) ? error.code : 'UNKNOWN'
  console.error('Disposable scope fixture failed: '+code)
  if (error instanceof assert.AssertionError) console.error('Scope assertion: '+error.message.split('\n')[0]?.slice(0,160))
  process.exitCode=1
})
