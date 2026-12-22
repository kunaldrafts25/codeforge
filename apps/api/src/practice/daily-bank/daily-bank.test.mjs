import test from 'node:test'
import assert from 'node:assert/strict'
import {selectDailyCandidate,prepareDailyCandidate,queryForDailyBank} from './daily-bank.mjs'
const now=new Date('2026-12-22T12:00:00Z')
const before=new Date('2026-12-21T12:00:00Z')
const policyHash='b'.repeat(64),packageHash='a'.repeat(64)
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0')
function row(n,replace={},replaceProblem={}){
 return {id:id(n),problemId:id(n+1000),authorId:id(9000),reviewerId:id(9001),number:3,status:'PUBLISHED',
  withdrawnAt:null,publishedAt:before,approvedAt:before,rightsBasis:'Original work verified',packageHash,
  validation:{executed:true,packageHash,policyHash,jobs:[id(7777)]},
  problem:{id:id(n+1000),ownerClubId:null,isPublic:true,status:'PUBLISHED',version:3,slug:'original-'+n,title:'Original '+n,difficultyBand:'EASY',tags:['array'],...replaceProblem},...replace}
}
const p=(rows=[],history=[],other={})=>selectDailyCandidate({now,policyHash,rows,history,...other})
test('empty and policy-disabled stores refuse',()=>{
 assert.equal(p().reason,'NO_UNUSED_QUALIFIED_BANK');assert.equal(p([row(1)],[],{policyHash:null}).reason,'NO_VERIFIED_EXECUTION_POLICY')
})
test('platform publication requires current independently reviewed, valid exact policy metadata',()=>{
 for(const a of [row(1,{status:'DRAFT'}),row(1,{withdrawnAt:before}),row(1,{reviewerId:id(9000)}),
  row(1,{rightsBasis:'short'}),row(1,{validation:{executed:false,packageHash,policyHash,jobs:[id(7777)]}}),
  row(1,{validation:{executed:true,packageHash:'c'.repeat(64),policyHash,jobs:[id(7777)]}}),
  row(1,{validation:{executed:true,packageHash,policyHash:'d'.repeat(64),jobs:[id(7777)]}}),
  row(1,{validation:{executed:true,packageHash,policyHash,jobs:[]}}),
  row(1,{publishedAt:new Date('2026-12-22T00:00:00.001Z')}),
  row(1,{}, {ownerClubId:id(5)}),row(1,{}, {ownerClubId:undefined}),row(1,{}, {version:4}),
  row(1,{}, {isPublic:false}),row(1,{}, {status:'RETIRED'})])assert.equal(p([a]).status,'UNAVAILABLE')
})
test('only metadata returned, not answers, hidden data or authority',()=>{
 const a=row(1,{package:{references:['HIDDEN']},validation:{executed:true,packageHash,policyHash,jobs:[id(7777)],secret:'HIDDEN'}},
  {editorial:'HIDDEN',statementMd:'HIDDEN',references:'HIDDEN'})
 const x=p([a]);assert.equal(x.status,'PRIVATE_CANDIDATE_ONLY');assert.equal(x.authorityVerified,false);assert.equal(x.publicExposure,false)
 assert.equal(x.immutableVersionId,a.id);assert.equal(x.problemId,a.problemId);assert.equal(JSON.stringify(x).includes('HIDDEN'),false)
 for(const k of ['validation','reviewerId','rightsBasis','packageHash','editorial','statementMd'])assert.equal(Object.hasOwn(x,k),false)
})
test('selection deterministic across input order and topic fallback',()=>{
 const rows=Array.from({length:40},(_,i)=>row(i+1))
 const one=p(rows);assert.deepEqual(one,p(rows.slice().reverse()))
 const topic=one.preferredTopic
 const good=row(80,{}, {tags:[topic]})
 const other=row(81,{}, {tags:['unmatched']})
 const match=p([other,good]);assert.equal(match.problemId,good.problemId);assert.equal(match.topicFallback,false)
 assert.equal(p([other]).topicFallback,true)
})
test('historical repeats, including superseded versions, never qualify',()=>{
 const a=row(1),b=row(2),prior={date:new Date('2026-12-20T00:00:00Z'),problemId:a.problemId}
 assert.equal(p([a,b],[prior]).problemId,b.problemId);assert.equal(p([a],[prior]).reason,'NO_UNUSED_QUALIFIED_BANK')
 assert.equal(p([a],[{...prior,date:new Date('2026-12-22T00:00:00Z')}]).reason,'EXISTING_ASSIGNMENT_NOT_VERSION_BOUND')
})
test('ambiguous public versions, oversized or inconsistent history fail closed',()=>{
 const a=row(1),h={problemId:a.problemId,date:new Date('2026-12-20T00:00:00Z')}
 assert.equal(p([a,{...a,id:id(2)}]).reason,'AMBIGUOUS_PUBLICATION')
 assert.equal(p([a],[h,h]).reason,'INVALID_HISTORY')
 assert.equal(p([a],[{...h,date:before}]).reason,'INVALID_HISTORY')
 assert.equal(p(Array(10001).fill(a)).reason,'SNAPSHOT_TOO_LARGE_OR_INCOMPLETE')
 assert.equal(p([a],Array(3661).fill(h)).reason,'SNAPSHOT_TOO_LARGE_OR_INCOMPLETE')
})
test('source-bound Prisma query restricts global public platform rows and bounded complete history',async()=>{
 const a=row(1),calls=[]
 const tx={practiceVersion:{findMany:async query=>{calls.push(query);return [a]}},
  dailyChallenge:{findMany:async query=>{calls.push(query);return []}}}
 const result=await prepareDailyCandidate(tx,now,policyHash)
 assert.equal(result.status,'PRIVATE_CANDIDATE_ONLY')
 assert.equal(calls[0].where.problem.ownerClubId,null)
 assert.equal(calls[0].where.problem.isPublic,true)
 assert.equal(calls[0].where.status,'PUBLISHED')
 assert.equal(calls[0].where.withdrawnAt,null)
 assert.equal(calls[0].where.publishedAt.lte.toISOString(),'2026-12-22T00:00:00.000Z')
 assert.equal(calls[0].take,10001);assert.equal(calls[1].take,3661)
 assert.equal(Object.hasOwn(calls[0].select,'package'),false)
 assert.equal(Object.hasOwn(calls[0].select.problem.select,'editorial'),false)
 assert.deepEqual(calls[1].select,{date:true,problemId:true})
 calls.length=0;assert.equal((await prepareDailyCandidate(tx,now,null)).status,'UNAVAILABLE');assert.equal(calls.length,0)
 assert.throws(()=>queryForDailyBank('2026-02-30'),TypeError)
})
test('propagates store failures, no fabricated fallback',async()=>{
 await assert.rejects(()=>prepareDailyCandidate({practiceVersion:{findMany:async()=>{throw Error('offline')}}},now,policyHash),/offline/)
})
