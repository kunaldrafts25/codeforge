import { createHash } from 'node:crypto'
// This module is a server-only internal candidate planner. These are exact
// existing Prisma field names, not a new schema. No calls mutate the database.
const MAX_BANK=10000
const MAX_HISTORY=3660
const HASH=/^[0-9a-f]{64}$/
const ID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const TOPICS=['array','string','math','sorting','hash-table','dynamic-programming','graph','tree','binary-search','general']
const compare=(a,b)=>a<b?-1:a>b?1:0
const digest=s=>createHash('sha256').update(s).digest('hex')
const date=d=>d instanceof Date && Number.isFinite(d.valueOf()) && d.valueOf()>=0
const id=s=>typeof s==='string'&&ID.test(s)&&s!=='00000000-0000-0000-0000-000000000000'
const hash=s=>typeof s==='string'&&HASH.test(s)
const unavailable=(reason,day=null)=>Object.freeze({status:'UNAVAILABLE',reason,day,publicExposure:false})
function dayOf(now){return date(now)?now.toISOString().slice(0,10):null}
function boundedText(s,max){return typeof s==='string'&&s.trim().length>0&&s.length<=max}
function openDay(day){return new Date(day+'T00:00:00.000Z')}
function midnight(d){return date(d)&&d.valueOf()===openDay(dayOf(d)).valueOf()}
function eligible(row,cutoff,policyHash) {
 const p=row?.problem, v=row?.validation
 return id(row?.id)&&id(row.problemId)&&id(row.authorId)&&id(row.reviewerId)&&row.authorId!==row.reviewerId&&
   row.status==='PUBLISHED'&&row.withdrawnAt===null&&hash(row.packageHash)&&
   Number.isSafeInteger(row.number)&&row.number>=1&&date(row.approvedAt)&&date(row.publishedAt)&&
   row.approvedAt<=row.publishedAt&&row.publishedAt<=cutoff&&boundedText(row.rightsBasis,1000)&&row.rightsBasis.trim().length>=10&&
   p?.id===row.problemId&&p.ownerClubId===null&&p.isPublic===true&&p.status==='PUBLISHED'&&p.version===row.number&&
   boundedText(p.slug,128)&&/^[a-z0-9][a-z0-9-]*$/.test(p.slug)&&boundedText(p.title,180)&&
   boundedText(p.difficultyBand,32)&&Array.isArray(p.tags)&&p.tags.length<=64&&p.tags.every(x=>boundedText(x,80))&&
   v?.executed===true&&v.packageHash===row.packageHash&&v.policyHash===policyHash&&
   Array.isArray(v.jobs)&&v.jobs.length>=1&&v.jobs.length<=100&&v.jobs.every(id)&&new Set(v.jobs).size===v.jobs.length
}
export function queryForDailyBank(day) {
 const cutoff=openDay(day)
 if (!midnight(cutoff)||dayOf(cutoff)!==day) throw new TypeError('Invalid UTC day')
 return {
  where:{status:'PUBLISHED',withdrawnAt:null,publishedAt:{lte:cutoff},approvedAt:{lte:cutoff},
   reviewerId:{not:null},rightsBasis:{not:null},problem:{ownerClubId:null,isPublic:true,status:'PUBLISHED'}},
  select:{id:true,problemId:true,number:true,status:true,authorId:true,reviewerId:true,
   rightsBasis:true,packageHash:true,approvedAt:true,publishedAt:true,withdrawnAt:true,validation:true,
   problem:{select:{id:true,ownerClubId:true,isPublic:true,status:true,version:true,slug:true,title:true,difficultyBand:true,tags:true}}},
  orderBy:[{problemId:'asc'},{id:'asc'}],take:MAX_BANK+1,
 }
}
// The input arrays MUST be read from the authorized platform store in one
// complete consistent snapshot. This function does NOT authenticate their
// origin. In particular, no HTTP body may supply rows, policy hash or time.
export function selectDailyCandidate({now,policyHash,rows,history}) {
 const day=dayOf(now)
 if(!day||!hash(policyHash))return unavailable('NO_VERIFIED_EXECUTION_POLICY',day)
 const cutoff=openDay(day)
 if(!Array.isArray(rows)||rows.length>MAX_BANK||!Array.isArray(history)||history.length>MAX_HISTORY)
  return unavailable('SNAPSHOT_TOO_LARGE_OR_INCOMPLETE',day)
 const used=new Set(), dates=new Set()
 for(const entry of history){
  if(!midnight(entry?.date)||!id(entry.problemId)||dates.has(dayOf(entry.date)))return unavailable('INVALID_HISTORY',day)
  dates.add(dayOf(entry.date));used.add(entry.problemId)
 }
 // Existing schema cannot bind an immutable version to its assignment.
 // Never replace a stored day or silently attach a guessed version.
 if(dates.has(day))return unavailable('EXISTING_ASSIGNMENT_NOT_VERSION_BOUND',day)
 const seen=new Set(), candidates=[]
 for(const row of rows){
  if(!eligible(row,cutoff,policyHash))continue
  if(seen.has(row.problemId))return unavailable('AMBIGUOUS_PUBLICATION',day)
  seen.add(row.problemId)
  if(!used.has(row.problemId))candidates.push(row)
 }
 if(!candidates.length)return unavailable('NO_UNUSED_QUALIFIED_BANK',day)
 const target=TOPICS[Math.floor(cutoff.valueOf()/86400000)%TOPICS.length]
 const tagged=candidates.filter(x=>x.problem.tags.includes(target))
 const pool=tagged.length?tagged:candidates
 // Deterministic across query order; fallback only to another eligible,
 // unused public platform candidate, never to a draft, club content or repeat.
 const ranked=pool.map(row=>({row,score:digest(day+'|'+target+'|'+row.id)}))
 .sort((a,b)=>compare(a.score,b.score)||compare(a.row.id,b.row.id))
 const selected=ranked[0].row,p=selected.problem
 return Object.freeze({status:'PRIVATE_CANDIDATE_ONLY',day,timeZone:'UTC',preferredTopic:target,
  topicFallback:tagged.length===0,problemId:p.id,immutableVersionId:selected.id,
  version:selected.number,slug:p.slug,title:p.title,difficultyBand:p.difficultyBand,
  publicExposure:false,authorityVerified:false,
  // Metadata-only: no statement, answers, hidden cases, hints, editorial,
  // references, source, reviewer, rights text or validation artifact.
 })
}
// The enclosing API server must authenticate its own scheduler/operator,
// get the current verified runtime policy hash from executionAvailability,
// derive now from the server UTC clock and call within a serializable
// transaction. No caller outside that trusted boundary can be enabled.
// Existing DailyChallenge has no publication timestamp/version FK, so
// this read-only helper deliberately cannot schedule or expose a challenge.
export async function prepareDailyCandidate(tx,now,policyHash){
 const day=dayOf(now)
 if(!day||!hash(policyHash))return unavailable('NO_VERIFIED_EXECUTION_POLICY',day)
 const rows=await tx.practiceVersion.findMany(queryForDailyBank(day))
 const history=await tx.dailyChallenge.findMany({
  select:{date:true,problemId:true},orderBy:{date:'asc'},take:MAX_HISTORY+1,
 })
 return selectDailyCandidate({now,policyHash,rows,history})
}
