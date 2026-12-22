import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { PracticePackage } from '../../../packages/shared/src/schemas/practice.ts'
import { McqPayload } from '../../../packages/shared/src/schemas/quiz.ts'
import { createDraft, validateDraft } from './content-factory.mjs'
import { validateSchemaDraft, buildReviewProjection, inspectReleaseBankEnvelope } from './content-schema.mjs'

const code = (f,seed=5,caseCount=24)=>createDraft(JSON.stringify({version:1,family:f,seed,caseCount}))
const mcq=seed=>createDraft(JSON.stringify({version:1,family:'unit-price-mcq',seed}))
const wire=JSON.stringify
function canon(v){
  if(Array.isArray(v))return '['+v.map(canon).join(',')+']'
  if(v!==null&&typeof v==='object')return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canon(v[k])).join(',')+'}'
  return JSON.stringify(v)
}
const digest=v=>createHash('sha256').update(canon(v),'utf8').digest('hex')
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0')
const hex=n=>n.toString(16).padStart(64,'0')
const claim=(n,style='general-dsa-screening',artifactDigest=hex(n*10+1),schemaReceiptDigest=hex(n*10+2))=>({
  releaseVersionId:id(n),
  artifactDigest,schemaReceiptDigest,
  qualificationReceiptDigest:hex(n*10+3),rightsReviewReceiptDigest:hex(n*10+4),
  authorizationReceiptDigest:hex(n*10+5),
  status:'QUALIFIED_FOR_RELEASE',
  qualificationKind:style==='general-dsa-screening'?'SANDBOX_JUDGE_VERIFICATION':'DETERMINISTIC_OBJECTIVE_REVIEW',
  style,qualifiedAtUtc:'2026-12-22T10:00:00.000Z',
})
const envelope=(entries,scope={kind:'GLOBAL'})=>wire({version:1,scope,entries})

test('actual PracticePackage schema accepts exact generated coding drafts across bounded families and seeds',()=>{
  for(const f of ['array-sum','range-sum']) for(const seed of [0,1,5,4294967295]) for(const count of [12,48]){
    const a=code(f,seed,count)
    assert.equal(validateDraft(wire(a)).validated,true)
    const parsed=PracticePackage.safeParse(a.candidate)
    assert.equal(parsed.success,true)
    assert.equal(canon(parsed.data),canon(a.candidate))
    const r=validateSchemaDraft(wire(a))
    assert.equal(r.status,'DRAFT_ONLY')
    assert.equal(r.publishable,false)
    assert.equal(r.releaseEligible,false)
    assert.equal(r.authorityVerified,false)
    assert.equal(r.schemaValidated,true)
    assert.equal(r.schemaId,'shared.PracticePackage')
    assert.equal(r.expectedLockedZodVersion,'3.25.76')
    assert.equal(r.artifactDigest,a.artifactDigest)
    assert.equal(r.candidateDigest,digest(a.candidate))
    const {schemaReceiptDigest,...rest}=r
    assert.equal(schemaReceiptDigest,digest(rest))
    assert.deepEqual(r,validateSchemaDraft(wire(a)))
  }
})
test('actual McqPayload schema accepts exact original objective payloads with single answer',()=>{
  for(const seed of [0,1,5,4294967295,...Array.from({length:100},(_,i)=>i)]){
    const a=mcq(seed)
    assert.equal(validateDraft(wire(a)).validated,true)
    const parsed=McqPayload.safeParse(a.candidate.payload)
    assert.equal(parsed.success,true)
    assert.equal(canon(parsed.data),canon(a.candidate.payload))
    const r=validateSchemaDraft(wire(a))
    assert.equal(r.schemaValidated,true)
    assert.equal(r.schemaId,'shared.McqPayload')
    assert.equal(r.status,'DRAFT_ONLY')
    assert.equal(r.candidateDigest,digest(a.candidate))
    assert.equal(r.releaseEligible,false)
    assert.equal(r.authorityVerified,false)
  }
})
test('rejects invalid/tampered drafts with fixed reason even when digest recomputed',()=>{
  const a=code('array-sum')
  // Spoof the original factory digest using its own JSON order. Validation still
  // regenerates the exact canonical artifact from the original bounded request.
  a.candidate.cases.find(c=>!c.sample).output='SECRET-MARKER\n'
  const {artifactDigest:_,...rest}=a
  a.artifactDigest=createHash('sha256').update(wire(rest)).digest('hex')
  const bad=[wire(a),wire({...mcq(1),publishable:true}),'{}','[]','not-json',null,'x'.repeat(262145)]
  for(const raw of bad){
    assert.deepEqual(validateSchemaDraft(raw),{status:'REJECTED',reason:'INVALID_DRAFT',publishable:false})
    assert.deepEqual(buildReviewProjection(raw),{status:'REJECTED',reason:'INVALID_DRAFT',publishable:false})
    assert.ok(!wire(validateSchemaDraft(raw)).includes('SECRET-MARKER'))
  }
})
test('coding review projection only contains explicit sample fixtures and allowed display metadata',()=>{
  for(const f of ['array-sum','range-sum']){
    const a=code(f,7,48)
    const r=buildReviewProjection(wire(a))
    assert.equal(r.status,'DRAFT_ONLY')
    assert.equal(r.publishable,false)
    assert.equal(r.releaseEligible,false)
    assert.equal(r.visibility,'PRIVATE_REVIEW_ONLY')
    const p=r.preview
    assert.equal(p.kind,'PRACTICE_REVIEW_PREVIEW')
    assert.deepEqual(p.samples,a.candidate.cases.filter(c=>c.sample).map(c=>({input:c.input,output:c.output,explanation:c.explanation})))
    assert.deepEqual(Object.keys(p).sort(),['kind','title','statementMd','constraints','inputFormat','outputFormat','difficultyBand','tags','mode','signature','languages','limits','samples'].sort())
    for(const item of a.candidate.cases.filter(c=>!c.sample)) assert.ok(!p.samples.some(s=>s.input===item.input))
    assert.equal('references' in p,false)
    assert.equal('editorial' in p,false)
    assert.equal('cases' in p,false)
    assert.equal('candidate' in r,false)
    assert.equal('provenance' in r,false)
    assert.ok(!wire(r).includes(a.candidate.references[0].code))
  }
})
test('MCQ learner-shaped projection excludes correctIds, correctness flags and explanation',()=>{
  const a=mcq(29), r=buildReviewProjection(wire(a)), p=r.preview
  assert.equal(r.publishable,false)
  assert.equal(r.visibility,'PRIVATE_REVIEW_ONLY')
  assert.equal(p.kind,'MCQ_REVIEW_PREVIEW')
  assert.deepEqual(p.options,a.candidate.payload.options)
  assert.deepEqual(Object.keys(p).sort(),['kind','type','topic','subtopic','stemMd','estimatedSeconds','options'].sort())
  assert.ok(!('correctIds' in p)&&!('payload' in p)&&!('explanation' in p))
  assert.ok(p.options.every(option=>Object.keys(option).sort().join(',')==='id,text'))
  assert.ok(!wire(r).includes('"correctIds"')&&!wire(r).includes('"explanation"'))
  assert.equal(r.schemaReceiptDigest,validateSchemaDraft(wire(a)).schemaReceiptDigest)
})
test('schema receipt itself never contains private case inputs/outputs/references or MCQ keys',()=>{
  for(const a of [code('array-sum'),mcq(10)]){
    const r=validateSchemaDraft(wire(a)), s=wire(r)
    for(const key of ['candidate','cases','correctIds','references','output','explanation','payload','options']) assert.ok(!Object.hasOwn(r,key))
    assert.ok(!s.includes('"correctIds"')&&!s.includes('"cases"')&&!s.includes('"references"'))
  }
})
test('syntactically qualified global envelope is explicitly untrusted and stable across order',()=>{
  const a=claim(1),b=claim(2,'general-quantitative-placement')
  const r=inspectReleaseBankEnvelope(envelope([a,b]))
  assert.equal(r.status,'REQUIRES_AUTHORITY_VERIFICATION')
  assert.equal(r.publishable,false)
  assert.equal(r.releaseEligible,false)
  assert.equal(r.authorityVerified,false)
  assert.equal(r.metadataValid,true)
  assert.equal(r.claimedQualifiedCount,2)
  assert.equal(r.envelopeDigest,inspectReleaseBankEnvelope(envelope([b,a])).envelopeDigest)
  assert.ok(r.requiredChecks.includes('verified-independent-judge-or-objective-receipt'))
})
test('club scope is explicit and comparison is bound into envelope digest',()=>{
  const a=claim(1)
  const global=inspectReleaseBankEnvelope(envelope([a]))
  const club=inspectReleaseBankEnvelope(envelope([a],{kind:'CLUB',clubId:id(100)}))
  assert.equal(club.metadataValid,true)
  assert.equal(club.releaseEligible,false)
  assert.notEqual(club.envelopeDigest,global.envelopeDigest)
  for(const scope of [{kind:'CLUB'},{kind:'CLUB',clubId:'bad'},{kind:'GLOBAL',clubId:id(100)},{kind:'PRIVATE'}]){
    assert.equal(inspectReleaseBankEnvelope(envelope([a],scope)).status,'REJECTED')
  }
})
test('real draft and schema receipt digests do NOT establish authority when claimed as qualified input',()=>{
  const a=code('range-sum'), r=validateSchemaDraft(wire(a))
  assert.equal(r.releaseEligible,false)
  const forged=claim(9,'general-dsa-screening',a.artifactDigest,r.schemaReceiptDigest)
  const result=inspectReleaseBankEnvelope(envelope([forged]))
  assert.equal(result.metadataValid,true)
  assert.equal(result.status,'REQUIRES_AUTHORITY_VERIFICATION')
  assert.equal(result.authorityVerified,false)
  assert.equal(result.releaseEligible,false)
  assert.equal(result.publishable,false)
})
test('release envelope rejects raw draft, incorrect qualification kinds, invalid dates and receipt aliases',()=>{
  const a=claim(1)
  const bad=[
    [code('array-sum')],[{...a,status:'DRAFT_ONLY'}],[{...a,qualificationKind:'DETERMINISTIC_OBJECTIVE_REVIEW'}],
    [{...a,style:'google-real-interview'}],[{...a,qualifiedAtUtc:'2026-02-29T10:00:00.000Z'}],
    [{...a,qualifiedAtUtc:'2026-12-22T10:00:00Z'}],[{...a,rightsReviewReceiptDigest:a.schemaReceiptDigest}],
    [{...a,authorizationReceiptDigest:'bad'}],[{...a,releaseVersionId:'bad'}],[{...a,extra:true}],
  ]
  for(const entries of bad) assert.deepEqual(inspectReleaseBankEnvelope(envelope(entries)),{status:'REJECTED',reason:'INVALID_RELEASE_BANK_ENVELOPE',publishable:false})
})
test('duplicate immutable version and artifact identities reject entire bank; no partial acceptance',()=>{
  const a=claim(1),b=claim(2)
  assert.equal(inspectReleaseBankEnvelope(envelope([a,a])).reason,'DUPLICATE_RELEASE_BANK_ENTRY')
  assert.equal(inspectReleaseBankEnvelope(envelope([a,{...b,artifactDigest:a.artifactDigest}])).reason,'DUPLICATE_RELEASE_BANK_ENTRY')
})
test('bounded canonical bank validation rejects empty/oversized/ambiguous envelopes',()=>{
  for(const raw of [
    envelope([]),envelope(Array.from({length:33},(_,i)=>claim(i+1))),
    'x'.repeat(65537),'[]','{}',null,
    '{"version":1,"version":1,"scope":{"kind":"GLOBAL"},"entries":[]}',
  ]) assert.equal(inspectReleaseBankEnvelope(raw).reason,'INVALID_RELEASE_BANK_ENVELOPE')
})
