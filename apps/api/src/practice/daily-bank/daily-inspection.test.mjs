import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PracticePackage } from '@codeforge/shared'
import { dailyInspectionValidation as validation } from './daily-inspection-adapter.ts'
import { inspectDailyAssignmentGate, writeDailyAssignment } from './daily-inspection.mjs'

const uuid = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0')
const now = new Date('2027-01-02T12:00:00Z')
const dayOpen = new Date('2027-01-02T00:00:00Z')
const reviewed = new Date('2027-01-01T12:00:00Z')
const expiry = new Date('2027-01-02T12:10:00Z')
const A = uuid(1), R = uuid(2), P = uuid(3), V = uuid(4), J = uuid(5), AU = uuid(6)
const policy = { synthetic: 'fixture-only-not-a-real-runtime-policy' }
const policyHash = validation.hash(validation.canonical(policy))
const pkg = PracticePackage.parse({
  title: 'Synthetic practice fixture',
  statementMd: 'Fixture only, no actual execution.',
  constraints: 'Fixture bounds.',
  inputFormat: '', outputFormat: '',
  difficultyBand: 'easy', tags: ['array'], mode: 'STDIO', signature: null,
  languages: ['python'], limits: { timeMs: 1000, memoryKb: 65536, outputKb: 32 },
  checker: { kind: 'exact' }, cases: [
    { input: '1', output: '1', sample: true },
    { input: 'HIDDEN-FIXTURE', output: 'HIDDEN-FIXTURE', sample: false },
  ],
  references: [{ language: 'python', code: 'print("SYNTHETIC-REFERENCE")', complexity: 'O(1)' }],
  rightsBasis: 'Original synthetic fixture.',
})
const packageHash = validation.hash(validation.canonical(pkg))
const runtime = {
  id: 'synthetic-runtime', policy, policyHash, evidenceHash: 'a'.repeat(64),
  verifiedAt: reviewed, heartbeatAt: now, expiresAt: expiry,
}
function fixture() {
  const state = structuredClone({
    operator: { id: A, role: 'ADMIN', isBanned: false, emailVerifiedAt: reviewed },
    reviewer: { id: R, role: 'REVIEWER', isBanned: false, emailVerifiedAt: reviewed },
    runtime, legacy: [], current: [], clocks: [now, new Date(now.valueOf()+100)],
    candidate: {
      id: V, number: 1, status: 'PUBLISHED', withdrawnAt: null, problemId: P, authorId: uuid(7), reviewerId: R,
      packageHash, package: pkg, rightsBasis: pkg.rightsBasis, approvedAt: reviewed, publishedAt: reviewed,
      validation: { executed: true, packageHash, policyHash, jobs: [J] },
      problem: { id: P, ownerClubId: null, isPublic: true, status: 'PUBLISHED', version: 1,
        slug: 'synthetic-fixture', title: 'Synthetic practice fixture', difficultyBand: 'easy', tags: ['array'] },
    },
    audit: { id: AU, action: 'practice.publish', actorId: R, target: V, createdAt: reviewed,
      payload: { rightsConfirmed: true, packageHash, policyHash, rightsBasis: pkg.rightsBasis } },
    jobs: [{ id: J, versionId: V, kind: 'VALIDATE', scope: 'PRACTICE', state: 'TERMINAL', verdict: 'ACCEPTED',
      language: 'python', sourceHash: validation.hash(pkg.references[0].code),
      policy: { ...policy, packageHash }, privateResult: { executed: true, hidden: 'PRIVATE-RECEIPT' } }],
  })
  const calls = []
  const read = (name, value) => async args => {
    calls.push({ name, args })
    return structuredClone(value())
  }
  const tx = {
    $executeRaw: async (sql, ...params) => {
      assert.equal(sql.join(''), 'SET TRANSACTION READ ONLY')
      assert.deepEqual(params, [])
      calls.push({ name: 'readOnly' })
    },
    $queryRaw: async (sql, ...params) => {
      assert.equal(sql.join(''), 'SELECT statement_timestamp() AS "now"')
      assert.deepEqual(params, [])
      calls.push({ name: 'clock' })
      return [{ now: state.clocks.shift() }]
    },
    user: { findUnique: async args => {
      calls.push({ name: 'user', args })
      return structuredClone(args.where.id === A ? state.operator : state.reviewer)
    } },
    practiceJudgeRuntime: { findFirst: read('runtime', () => state.runtime) },
    dailyChallenge: { findMany: read('legacy', () => state.legacy) },
    dailyPracticeAssignment: { findMany: read('current', () => state.current) },
    practiceVersion: {
      findMany: read('bank', () => state.bank ?? [state.candidate]),
      findUnique: read('version', () => state.exact ?? state.candidate),
    },
    auditLog: { findMany: read('audit', () => state.audits ?? [state.audit]) },
    practiceJob: { findMany: read('jobs', () => state.jobs) },
  }
  const db = { $transaction: async (fn, options) => {
    assert.deepEqual(options, { isolationLevel: 'Serializable', timeout: 10000 })
    calls.push({ name: 'transaction' })
    return fn(tx)
  }}
  // This synthetic dependency is NOT a runtime certificate or production
  // verifier. It deliberately proves only that the gate matches a binding.
  const verifyRuntimeBinding = async (_tx, receipt) => ({
    status: 'VERIFIED_RUNTIME_BINDING', bindingId: 'fixture-only', runtimeId: receipt.id,
    policyHash: receipt.policyHash, evidenceHash: receipt.evidenceHash, verifiedAt: reviewed, expiresAt: expiry,
  })
  const deps = { validation, verifyRuntimeBinding }
  return { db, tx, deps, calls, state }
}
async function inspect(f) { return inspectDailyAssignmentGate(f.db, A, f.deps) }

test('private read-only inspection binds actual selector and validated package/jobs with narrow queries', async () => {
  const f = fixture()
  const out = await inspect(f)
  assert.equal(out.status, 'READY_FOR_OPERATOR_REVIEW')
  assert.equal(out.problemId, P)
  assert.equal(out.immutableVersionId, V)
  assert.equal(out.publicExposure, false)
  assert.equal(out.canSchedule, false)
  assert.deepEqual(f.calls.map(c => c.name), ['transaction','readOnly','clock','user','runtime','legacy','current','bank','version','user','audit','jobs','clock'])
  const bank = f.calls.find(c => c.name === 'bank').args
  assert.deepEqual(bank.where.problem, { ownerClubId: null, isPublic: true, status: 'PUBLISHED' })
  assert.equal(bank.where.publishedAt.lte.valueOf(), dayOpen.valueOf())
  assert.equal(bank.select.package, undefined)
  assert.equal(f.calls.find(c => c.name === 'legacy').args.take, 3661)
  assert.equal(f.calls.find(c => c.name === 'current').args.take, 3661)
  assert.equal(f.calls.find(c => c.name === 'current').args.where, undefined)
  const jobs = f.calls.find(c => c.name === 'jobs').args
  assert.deepEqual(jobs.where, { id: { in: [J] }, versionId: V, kind: 'VALIDATE',
    scope: 'PRACTICE', state: 'TERMINAL', verdict: 'ACCEPTED' })
  assert.equal(jobs.select.source, undefined)
  assert.equal(jobs.select.input, undefined)
  const publicText = JSON.stringify(out)
  for (const x of ['HIDDEN-FIXTURE', 'SYNTHETIC-REFERENCE', 'PRIVATE-RECEIPT', packageHash, policyHash, R, AU, J]) {
    assert.equal(publicText.includes(x), false)
  }
})

test('default and self-consistent runtime alone cannot authorize inspection', async () => {
  let f = fixture()
  assert.equal((await inspectDailyAssignmentGate(f.db,A)).reason,'NO_REVIEWED_VALIDATION_ADAPTER')
  f = fixture()
  assert.equal((await inspectDailyAssignmentGate(f.db,A,{validation})).reason,'NO_VERIFIED_RUNTIME_BINDING')
  assert.equal(f.calls.some(c=>c.name==='bank'), false)
  f = fixture()
  f.deps.verifyRuntimeBinding = async () => ({status:'VERIFIED_RUNTIME_BINDING',bindingId:'fake-hash-only',policyHash})
  assert.equal((await inspect(f)).reason,'NO_VERIFIED_RUNTIME_BINDING')
  f = fixture(); f.state.runtime.policyHash = 'b'.repeat(64)
  assert.equal((await inspect(f)).reason,'NO_VERIFIED_RUNTIME_BINDING')
  f = fixture(); f.state.runtime.expiresAt = now
  assert.equal((await inspect(f)).reason,'NO_VERIFIED_RUNTIME_BINDING')
})

test('verified global admin required, and failures are opaque', async () => {
  for (const mutate of [s => {s.operator.role='REVIEWER'}, s=>{s.operator.isBanned=true}, s=>{s.operator.emailVerifiedAt=null}]) {
    const f=fixture(); mutate(f.state)
    assert.equal((await inspect(f)).reason,'OPERATOR_REQUIRED')
    assert.equal(f.calls.some(c=>c.name==='runtime'),false)
  }
  const f=fixture()
  f.tx.dailyChallenge.findMany = async()=>{throw new Error('PRIVATE DB ERROR')}
  const out=await inspect(f)
  assert.equal(out.reason,'STORE_UNAVAILABLE')
  assert.equal(JSON.stringify(out).includes('PRIVATE DB ERROR'),false)
})

test('legacy and tombstoned reservations cannot be reused or truncated', async () => {
  let f=fixture(); f.state.legacy=[{date:dayOpen,problemId:uuid(10)}]
  assert.equal((await inspect(f)).reason,'LEGACY_DAY_RESERVED')
  f=fixture(); f.state.current=[{day:dayOpen,problemId:uuid(10),withdrawal:{assignmentId:uuid(11)}}]
  assert.equal((await inspect(f)).reason,'DAY_WITHDRAWN')
  f=fixture(); f.state.current=[{day:dayOpen,problemId:uuid(10),withdrawal:null}]
  assert.equal((await inspect(f)).reason,'DAY_RESERVED')
  f=fixture(); f.state.current=[{day:new Date('2027-01-01T00:00:00Z'),problemId:P,withdrawal:{assignmentId:uuid(11)}}]
  assert.equal((await inspect(f)).reason,'NO_UNUSED_QUALIFIED_BANK')
  f=fixture(); f.state.legacy=[{date:new Date('2027-01-01T00:00:00Z'),problemId:P}]
  assert.equal((await inspect(f)).reason,'NO_UNUSED_QUALIFIED_BANK')
  f=fixture(); f.state.legacy=[{date:new Date('2026-12-30T00:00:00Z'),problemId:uuid(21)},
    {date:new Date('2026-12-31T00:00:00Z'),problemId:uuid(21)}]
  assert.equal((await inspect(f)).status,'READY_FOR_OPERATOR_REVIEW')
  f=fixture(); f.state.legacy=Array(3661).fill({date:dayOpen,problemId:P})
  assert.equal((await inspect(f)).reason,'SNAPSHOT_TOO_LARGE_OR_INCOMPLETE')
  f=fixture(); f.state.legacy=[{date:new Date('2027-01-01T00:00:00Z'),problemId:P}]
  f.state.current=[{day:new Date('2027-01-01T00:00:00Z'),problemId:uuid(12),withdrawal:null}]
  assert.equal((await inspect(f)).reason,'INVALID_HISTORY')
})

test('current exact package scope, reviewer, and unique publication audit are rechecked', async () => {
  let f=fixture(); f.state.exact=structuredClone(f.state.candidate); f.state.exact.problem.ownerClubId=uuid(20)
  assert.equal((await inspect(f)).reason,'RELEASE_NOT_CURRENT')
  f=fixture(); f.state.reviewer.role='USER'
  assert.equal((await inspect(f)).reason,'REVIEWER_NOT_VERIFIED')
  f=fixture(); f.state.reviewer.isBanned=true
  assert.equal((await inspect(f)).reason,'REVIEWER_NOT_VERIFIED')
  for (const mutate of [
    s=>{s.audit.payload.rightsConfirmed=false}, s=>{s.audit.payload.policyHash='b'.repeat(64)},
    s=>{s.audit.actorId=A}, s=>{s.audit.createdAt=now}, s=>{s.audits=[s.audit,s.audit]},
  ]) {
    f=fixture(); mutate(f.state)
    assert.equal((await inspect(f)).reason,'PUBLICATION_EVIDENCE_INVALID')
  }
})

test('actual shared validation adapter rejects forged, missing, wrong policy and failed jobs/packages', async () => {
  for (const mutate of [
    s=>{s.jobs=[]}, s=>{s.jobs[0].sourceHash='f'.repeat(64)},
    s=>{s.jobs[0].verdict='WRONG_ANSWER'}, s=>{s.jobs[0].scope='CONTEST'},
    s=>{s.jobs[0].privateResult.executed=false}, s=>{s.jobs[0].policy.synthetic='wrong'},
    s=>{s.candidate.package.statementMd='forged despite frozen hash'},
    s=>{s.candidate.package.references=[]}, s=>{s.candidate.validation.jobs.push(uuid(88))},
  ]) {
    const f=fixture(); mutate(f.state)
    assert.equal((await inspect(f)).reason,'REFERENCE_VALIDATION_UNAVAILABLE')
  }
})

test('new SQL statement clock detects midnight and runtime binding expiry', async () => {
  let f=fixture(); f.state.clocks=[now,new Date('2027-01-03T00:00:00Z')]
  assert.equal((await inspect(f)).reason,'UTC_DAY_CHANGED')
  f=fixture(); f.state.clocks=[now,expiry]
  assert.equal((await inspect(f)).reason,'NO_VERIFIED_RUNTIME_BINDING')
})


const approval = Object.freeze({day:'2027-01-02',problemId:P,immutableVersionId:V})
function writerFixture() {
  const f=fixture()
  f.state.clocks=[now,new Date(now.valueOf()+100),new Date(now.valueOf()+200),new Date(now.valueOf()+400)]
  const original=f.db.$transaction
  // Synthetic rollback fixture: stage create until callback resolves, then commit.
  // Actual PostgreSQL transaction/constraints need separate local integration.
  let staged=null
  f.tx.dailyPracticeAssignment.create=async ({data,select})=>{
    f.calls.push({name:'create',data,select})
    assert.equal(staged,null)
    assert.equal(data.assignedAt,undefined)
    staged={...structuredClone(data), id:uuid(30),assignedAt:new Date(now.valueOf()+300),withdrawal:null}
    return structuredClone(staged)
  }
  f.db.$transaction=async (fn,options)=>{
    staged=null
    try {
      const value=await original(fn,options)
      if(staged) f.state.current.push(staged)
      return value
    } finally { staged=null }
  }
  return f
}
const write=(f,request=approval)=>writeDailyAssignment(f.db,A,request,f.deps)
const didWrite=f=>f.calls.some(c=>c.name==='create')

test('writer performs one internal append, does not expose raw provenance, and revalidates idempotent replay',async()=>{
  const f=writerFixture()
  const first=await write(f)
  assert.equal(first.status,'ASSIGNED_INTERNAL')
  assert.equal(first.assignmentId,uuid(30))
  assert.equal(first.publicExposure,false)
  assert.equal(first.canSchedule,false)
  assert.equal(f.state.current.length,1)
  assert.equal(f.calls.some(c=>c.name==='readOnly'),false)
  assert.equal(f.calls.filter(c=>c.name==='runtime').length,2)
  assert.equal(f.calls.filter(c=>c.name==='create').length,1)
  assert.equal(f.state.current[0].publicationAuditId,AU)
  assert.equal(f.state.current[0].packageHash,packageHash)
  assert.equal(f.state.current[0].policyHash,policyHash)
  assert.equal(f.state.current[0].assignedById,A)
  for (const marker of [packageHash,policyHash,AU,R,'HIDDEN-FIXTURE','SYNTHETIC-REFERENCE','PRIVATE-RECEIPT'])
    assert.equal(JSON.stringify(first).includes(marker),false)
  f.calls.length=0
  f.state.clocks=[new Date(now.valueOf()+500),new Date(now.valueOf()+600),new Date(now.valueOf()+700)]
  const replay=await write(f)
  assert.equal(replay.status,'ALREADY_ASSIGNED_INTERNAL')
  assert.equal(replay.assignmentId,first.assignmentId)
  assert.equal(didWrite(f),false)
  assert.equal(f.calls.some(c=>c.name==='jobs'),true)
  assert.equal(f.state.current.length,1)
})

test('writer rejects false authority, stale approval, reservations and provenance without writes',async()=>{
  const cases=[
    [f=>{delete f.deps.verifyRuntimeBinding},approval,'NO_VERIFIED_RUNTIME_BINDING'],
    [f=>{f.deps.verifyRuntimeBinding=async()=>({status:'VERIFIED_RUNTIME_BINDING',policyHash})},approval,'NO_VERIFIED_RUNTIME_BINDING'],
    [f=>{f.state.operator.isBanned=true},approval,'OPERATOR_REQUIRED'],
    [f=>{f.state.reviewer.isBanned=true},approval,'REVIEWER_NOT_VERIFIED'],
    [f=>{f.state.audit.payload.rightsConfirmed=false},approval,'PUBLICATION_EVIDENCE_INVALID'],
    [f=>{f.state.jobs=[]},approval,'REFERENCE_VALIDATION_UNAVAILABLE'],
    [f=>{}, {...approval,day:'2027-01-03'},'APPROVED_DAY_NOT_CURRENT'],
    [f=>{}, {...approval,immutableVersionId:uuid(99)},'APPROVED_CANDIDATE_CHANGED'],
    [f=>{f.state.legacy=[{date:dayOpen,problemId:P}]},approval,'LEGACY_DAY_RESERVED'],
    [f=>{f.state.current=[{day:dayOpen,problemId:P,versionId:V,withdrawal:{assignmentId:uuid(30)}}]},approval,'DAY_WITHDRAWN'],
    [f=>{f.state.current=[{day:dayOpen,problemId:P,versionId:uuid(99),withdrawal:null}]},approval,'DAY_CONFLICT'],
    [f=>{f.state.current=[{day:dayOpen,problemId:P,versionId:V,withdrawal:null}]},approval,'STORED_PROVENANCE_MISMATCH'],
  ]
  for (const [mutate,req,reason] of cases) {
    const f=writerFixture();mutate(f)
    assert.equal((await write(f,req)).reason,reason)
    assert.equal(didWrite(f),false)
  }
  const f=writerFixture()
  assert.equal((await write(f,{day:'2027-02-31',problemId:P,immutableVersionId:V})).reason,'EXACT_APPROVAL_REQUIRED')
  assert.equal(f.calls.length,0)
})

test('writer rechecks independent binding and UTC clock before/after mutation; rolls back on failure',async()=>{
  let f=writerFixture(), calls=0
  const verify=f.deps.verifyRuntimeBinding
  f.deps.verifyRuntimeBinding=async(...args)=>++calls===1?verify(...args):null
  assert.equal((await write(f)).reason,'NO_VERIFIED_RUNTIME_BINDING')
  assert.equal(didWrite(f),false)
  f=writerFixture();f.state.clocks[2]=new Date('2027-01-03T00:00:00Z')
  assert.equal((await write(f)).reason,'UTC_DAY_CHANGED')
  assert.equal(didWrite(f),false)
  f=writerFixture();f.state.clocks[3]=new Date('2027-01-03T00:00:00Z')
  assert.equal((await write(f)).reason,'UTC_DAY_CHANGED')
  assert.equal(didWrite(f),true);assert.equal(f.state.current.length,0)
  f=writerFixture();f.state.clocks[3]=expiry
  assert.equal((await write(f)).reason,'NO_VERIFIED_RUNTIME_BINDING')
  assert.equal(didWrite(f),true);assert.equal(f.state.current.length,0)
  f=writerFixture()
  const create=f.tx.dailyPracticeAssignment.create
  f.tx.dailyPracticeAssignment.create=async args=>({...await create(args),versionId:uuid(99)})
  assert.equal((await write(f)).reason,'STORED_PROVENANCE_MISMATCH')
  assert.equal(f.state.current.length,0)
})

test('writer reports serializable and unique races and opaque outages; never retries or changes identity',async()=>{
  for(const code of ['P2034','P2002','P9999']) {
    const f=writerFixture();let attempts=0
    f.tx.dailyPracticeAssignment.create=async()=>{attempts++;throw Object.assign(new Error('PRIVATE DATABASE ERROR'),{code})}
    const out=await write(f)
    assert.equal(out.reason,code==='P9999'?'STORE_UNAVAILABLE':'ASSIGNMENT_RACE_RETRY_REQUIRED')
    assert.equal(attempts,1)
    assert.equal(f.state.current.length,0)
    assert.equal(JSON.stringify(out).includes('PRIVATE DATABASE ERROR'),false)
  }
  const f=writerFixture()
  f.db.$transaction=async(fn)=>{await fn(f.tx);throw Object.assign(new Error('serialization at commit'),{code:'P2034'})}
  assert.equal((await write(f)).reason,'ASSIGNMENT_RACE_RETRY_REQUIRED')
  assert.equal(f.calls.filter(c=>c.name==='create').length,1)
  assert.equal(f.state.current.length,0)
})
