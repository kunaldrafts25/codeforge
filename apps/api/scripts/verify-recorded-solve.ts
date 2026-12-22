/* eslint-disable no-console -- Synthetic aggregate fixture milestones only. */
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { prisma } from '@codeforge/db'
import { readRecordedSolve } from '../src/practice/recorded-solve.js'

async function main(){
  const url = new URL(process.env.DATABASE_URL ?? '')
  const name=url.pathname.slice(1)
  if(process.env.CODEFORGE_RECORDED_SOLVE_FIXTURE!=='1'||process.env.NODE_ENV!=='test'||
    process.env.SEED_DISPOSABLE_DATABASE!=='1'||process.env.FORGE_PRACTICE_ENABLED!=='0'||
    url.protocol!=='postgresql:'||url.hostname!=='127.0.0.1'||url.username!=='phase2'||!url.port||url.search||url.hash||
    !/^phase2_[a-f0-9]{32}_solve$/.test(name))throw Error('Fresh disposable loopback database required')
  const actual=await prisma.$queryRaw<Array<{name:string}>>`SELECT current_database() AS name`
  assert.equal(actual[0]?.name,name)
  const existing=await Promise.all([prisma.user.count(),prisma.club.count(),prisma.problem.count(),prisma.practiceVersion.count(),prisma.practiceJob.count(),prisma.practiceSolve.count()])
  assert(existing.every(n=>n===0),'Refuse nonempty fixture database')
  const owner=await prisma.user.create({data:{email:'solve-fixture-owner@example.test',username:'solve-fixture-owner'}})
  const other=await prisma.user.create({data:{email:'solve-fixture-other@example.test',username:'solve-fixture-other'}})
  const club=await prisma.club.create({data:{slug:'solve-fixture-club',name:'Synthetic club'}})
  const create=async(slug:string,ownerClubId:string|null)=>{
    const p=await prisma.problem.create({data:{slug,title:'Synthetic fixture',statementMd:'Inert synthetic metadata',inputFormat:'None',outputFormat:'None',constraints:'Fixture',difficultyBand:'easy',authorId:owner.id,status:'PUBLISHED',isPublic:true,ownerClubId}})
    const v=await prisma.practiceVersion.create({data:{problemId:p.id,number:1,authorId:owner.id,status:'PUBLISHED',package:{synthetic:true,executed:false},packageHash:'a'.repeat(64)}})
    return {p,v}
  }
  const global=await create('solve-fixture-global',null), foreign=await create('solve-fixture-other',null), privateClub=await create('solve-fixture-private',club.id)
  const marker='synthetic inert source; no worker'
  const contest=await prisma.contest.create({data:{slug:'solve-fixture-contest',title:'Synthetic contest',status:'SCHEDULED',startTime:new Date('2027-01-01T00:00:00Z'),endTime:new Date('2027-01-01T01:00:00Z')}})
  const makeJob=async(ownerId:string,versionId:string,kind='SUBMIT',scope='PRACTICE')=>prisma.practiceJob.create({data:{
    ownerId,versionId,kind,scope,contestId:scope==='CONTEST'?contest.id:null,language:'python',source:marker,sourceHash:'a'.repeat(64),requestHash:'b'.repeat(64),idempotencyKey:randomUUID(),policy:{synthetic:true},state:'TERMINAL',verdict:'ACCEPTED',finishedAt:new Date(),privateResult:{synthetic:true,executed:true}
  }})
  const accepted=await makeJob(owner.id,global.v.id)
  const ownerKey={ownerId_problemId:{ownerId:owner.id,problemId:global.p.id}}
  const setLedger=(jobId:string)=>prisma.practiceSolve.upsert({where:ownerKey,update:{jobId},create:{ownerId:owner.id,problemId:global.p.id,jobId}})
  const checked=async(expected:string)=>{
    const before=await prisma.practiceSolve.findUnique({where:ownerKey})
    assert.deepEqual(await readRecordedSolve(prisma,owner.id,global.p.id),{status:expected})
    assert.deepEqual(await prisma.practiceSolve.findUnique({where:ownerKey}),before,'Read must not modify ledger')
  }
  await checked('NO_RECORDED_SOLVE');await setLedger(accepted.id);await checked('RECORDED_ACCEPTED')
  assert.deepEqual(await readRecordedSolve(prisma,other.id,global.p.id),{status:'NO_RECORDED_SOLVE'})
  await assert.rejects(readRecordedSolve(prisma,owner.id,privateClub.p.id),{code:'PROBLEM_NOT_FOUND'})
  await prisma.problem.update({where:{id:global.p.id},data:{isPublic:false}})
  await assert.rejects(readRecordedSolve(prisma,owner.id,global.p.id),{code:'PROBLEM_NOT_FOUND'})
  await prisma.problem.update({where:{id:global.p.id},data:{isPublic:true}})
  const bad=[randomUUID(),(await makeJob(other.id,global.v.id)).id,(await makeJob(owner.id,foreign.v.id)).id,(await makeJob(owner.id,global.v.id,'RUN')).id,(await makeJob(owner.id,global.v.id,'SUBMIT','CONTEST')).id]
  for(const id of bad){await setLedger(id);await assert.rejects(readRecordedSolve(prisma,owner.id,global.p.id),{code:'RECORDED_SOLVE_UNAVAILABLE'})}
  await setLedger(accepted.id)
  const next=await prisma.practiceJob.create({data:{ownerId:owner.id,versionId:global.v.id,kind:'SUBMIT',scope:'PRACTICE',language:'python',source:marker,sourceHash:'a'.repeat(64),requestHash:'c'.repeat(64),idempotencyKey:randomUUID(),policy:{synthetic:true},originJobId:accepted.id,generation:2,state:'QUEUED'}})
  await checked('RECORDED_ACCEPTED')
  await prisma.practiceJob.update({where:{id:next.id},data:{state:'TERMINAL',verdict:'WRONG_ANSWER',finishedAt:new Date()}})
  await assert.rejects(readRecordedSolve(prisma,owner.id,global.p.id),{code:'RECORDED_SOLVE_UNAVAILABLE'})
  await prisma.practiceSolve.delete({where:ownerKey});await checked('NO_RECORDED_SOLVE')
  console.log('PASS: actual PostgreSQL historical recorded-solve read, owner/public scope, no writes, malformed ledger and terminal retraction; synthetic metadata only, no judge.')
}
main().catch(()=>{console.error('Recorded solve disposable fixture failed');process.exitCode=1}).finally(()=>prisma.$disconnect())
