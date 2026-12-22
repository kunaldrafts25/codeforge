import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createDraft, validateDraft, proposeDailyCandidate } from './content-factory.mjs'

const coding = (family, seed = 21, caseCount = 24) => createDraft(JSON.stringify({ version:1, family, seed, caseCount }))
const mcq = seed => createDraft(JSON.stringify({ version:1, family:'unit-price-mcq', seed }))
const sha = value => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const bank = artifacts => JSON.stringify({ artifacts: artifacts.map(a => JSON.stringify(a)) })
const request = (date, style, recentDigests = []) => JSON.stringify({ version:1, date, style, recentDigests })

test('strict bounded input rejects malformed, extraneous and ambiguous requests', () => {
  for (const value of [
    null, {}, '', '[]', 'null', 'not-json', ' '.repeat(513),
    '{"version":1,"family":"array-sum","seed":1,"caseCount":12,"extra":true}',
    '{"version":1,"family":"array-sum","seed":1,"seed":2,"caseCount":12}',
    '{"version":1,"family":"array-sum","seed":"1","caseCount":12}',
    '{"version":1,"family":"array-sum","seed":1,"caseCount":11}',
    '{"version":1,"family":"array-sum","seed":1,"caseCount":49}',
    '{"version":1,"family":"array-sum","seed":4294967296,"caseCount":12}',
    '{"version":1,"family":"array-sum","seed":-1,"caseCount":12}',
    '{"version":1,"family":"unknown","seed":1}',
    '{"version":1,"family":"unit-price-mcq","seed":1,"caseCount":12}',
    '{"version":1,"family":"array-sum","seed":1,"caseCount":12,"__proto__":{}}',
    '{ "version":1,"family":"array-sum","seed":1,"caseCount":12}',
  ]) assert.deepEqual(createDraft(value), { status:'REJECTED', reason:'INVALID_REQUEST', publishable:false })
})

test('same seed and family produce byte-identical canonical artifact and SHA-256', () => {
  const a=coding('array-sum'), b=coding('array-sum')
  assert.equal(JSON.stringify(a), JSON.stringify(b))
  const {artifactDigest, ...unsigned}=a
  assert.equal(artifactDigest, sha(unsigned))
  assert.equal(a.provenance.requestDigest, sha(a.provenance.request))
  assert.equal(a.status,'DRAFT_ONLY')
  assert.equal(a.publishable,false)
  assert.equal(a.artifactVisibility,'PRIVATE_AUTHORING_ONLY')
  assert.equal(a.provenance.model,'NOT_USED')
  assert.notEqual(a.artifactDigest,coding('array-sum',22).artifactDigest)
  assert.deepEqual(a.provenance.affiliations,[])
})

test('array family satisfies count, constraints, exact output, coverage and known mutations', () => {
  for (const seed of [0,1,21,4294967295]) for (const count of [12,24,48]) {
    const a=coding('array-sum', seed, count)
    assert.equal(a.status,'DRAFT_ONLY')
    assert.equal(a.kind,'PRACTICE_PACKAGE_CANDIDATE')
    assert.equal(a.candidate.cases.length,count)
    assert.equal(new Set(a.candidate.cases.map(c=>c.input)).size,count)
    for(const c of a.candidate.cases) {
      const [n, values, end] = c.input.split('\n')
      const v=values.split(' ').map(Number)
      assert.equal(end,'')
      assert.equal(Number(n),v.length)
      assert.ok(v.length>=1 && v.length<=32)
      assert.ok(v.every(x=>Number.isSafeInteger(x) && x>=-100000 && x<=100000))
      assert.equal(c.output, String(v.reduce((acc,x)=>acc+x,0))+'\n')
    }
    for (const g of ['singleton','negative-singleton','zero','mixed-sign','all-negative','duplicates','value-limits','max-length','cancellation','seeded-random']) assert.ok(a.evidence.groups[g]>=1)
    assert.equal(a.evidence.sampleCount,2)
    assert.equal(a.evidence.perCaseOracleAgreement,true)
    assert.equal(a.evidence.mutantsKilled.length,a.evidence.meaningfulMutants)
    assert.equal(a.evidence.referenceExecution,'NOT_RUN')
    assert.equal(a.evidence.performanceValidation,'NOT_RUN')
    assert.equal(a.candidate.mode,'STDIO')
    assert.equal(a.candidate.signature,null)
    assert.deepEqual(a.candidate.checker,{kind:'token',absolute:0,relative:0})
  }
})

test('range family satisfies exact inclusive enumerated outputs and boundary coverage', () => {
  for (const seed of [0,1,21,4294967295]) for (const count of [12,24,48]) {
    const a=coding('range-sum',seed,count)
    assert.equal(a.status,'DRAFT_ONLY')
    assert.equal(a.candidate.cases.length,count)
    assert.equal(new Set(a.candidate.cases.map(c=>c.input)).size,count)
    for(const c of a.candidate.cases) {
      const coords=c.input.trim().split(' ').map(Number)
      assert.equal(coords.length,2)
      const [start,end]=coords
      assert.ok(Number.isSafeInteger(start) && Number.isSafeInteger(end) && -1000<=start && start<=end && end<=1000)
      let expected=0n
      for(let i=start;i<=end;i++) expected+=BigInt(i)
      assert.equal(c.output, String(expected)+'\n')
    }
    for(const g of ['positive-range','negative-range','mixed-sign','zero','singleton','max-span','min-bound','max-bound','cancellation','seeded-random']) assert.ok(a.evidence.groups[g]>=1)
    assert.equal(a.evidence.sampleCount,2)
    assert.equal(a.evidence.perCaseOracleAgreement,true)
    assert.equal(a.evidence.mutantsKilled.length,a.evidence.meaningfulMutants)
  }
})

test('all authored samples exactly agree with independent fixture computation and remain separate', () => {
  for (const family of ['array-sum','range-sum']) {
    const a=coding(family)
    assert.equal(a.candidate.cases.filter(c=>c.sample).length,2)
    assert.ok(a.candidate.cases.some(c=>!c.sample))
    assert.ok(a.candidate.cases.every(c=>c.sample ? c.explanation.length>0 : c.explanation===''))
    assert.equal(a.candidate.references.length,1)
    assert.equal(a.candidate.references[0].language,'python')
  }
})

test('deterministic MCQ always has exactly one unique correct answer and four distinct positive options', () => {
  for (const seed of [0,1,42,123456789,4294967295,...Array.from({length:300},(_,i)=>i)]) {
    const a=mcq(seed)
    assert.equal(a.status,'DRAFT_ONLY')
    assert.equal(a.candidate.type,'MCQ_SINGLE')
    assert.equal(a.provenance.practiceStyle,'general-quantitative-placement')
    assert.deepEqual(a.provenance.affiliations,[])
    const [_,price,units]=a.candidate.stemMd.match(/for (\d+) INR each.+exactly (\d+) notebooks/)
    const correct=Number(price)*Number(units)
    const {options, correctIds}=a.candidate.payload
    assert.equal(options.length,4)
    assert.equal(new Set(options.map(x=>x.id)).size,4)
    assert.equal(new Set(options.map(x=>x.text)).size,4)
    assert.equal(correctIds.length,1)
    assert.equal(options.find(x=>x.id===correctIds[0]).text,correct+' INR')
    assert.equal(options.filter(x=>x.text===correct+' INR').length,1)
    assert.ok(options.every(x=>/^\d+ INR$/.test(x.text) && Number(x.text.split(' ')[0])>0))
    assert.ok(a.candidate.payload.explanation.endsWith(correct+' INR.'))
    assert.equal(a.evidence.uniqueCorrectOptionCount,1)
  }
  assert.equal(JSON.stringify(mcq(21)),JSON.stringify(mcq(21)))
})

test('draft validation reproduces artifact; hash-only edits cannot approve', () => {
  for (const a of [coding('range-sum'),coding('array-sum'),mcq(21)]) {
    assert.deepEqual(validateDraft(JSON.stringify(a)),{status:'DRAFT_ONLY',publishable:false,artifactDigest:a.artifactDigest,validated:true})
    const changed=structuredClone(a)
    changed.publishable=true
    assert.equal(validateDraft(JSON.stringify(changed)).status,'REJECTED')
    const tampered=structuredClone(a)
    tampered.candidate.rightsBasis='foreign data'
    const {artifactDigest:_,...rest}=tampered
    tampered.artifactDigest=sha(rest)
    assert.equal(validateDraft(JSON.stringify(tampered)).status,'REJECTED')
  }
})
test('draft validation rejects hidden answer tampering even with fresh digest', () => {
  const a=coding('array-sum')
  a.candidate.cases.find(c=>!c.sample).output='999999\n'
  const {artifactDigest:_,...rest}=a
  a.artifactDigest=sha(rest)
  assert.equal(validateDraft(JSON.stringify(a)).status,'REJECTED')
})
test('invalid draft artifacts rejected without leaking input, oversized or malformed', () => {
  for(const raw of [null,'{}','[]','x'.repeat(262145),'not-json',JSON.stringify({status:'DRAFT_ONLY',publishable:false}),JSON.stringify({status:'PUBLISHED',publishable:true})]) {
    assert.deepEqual(validateDraft(raw),{status:'REJECTED',reason:'INVALID_ARTIFACT',publishable:false})
  }
})
test('daily candidate uses earlier private bank, stable UTC date, provenance and no points', () => {
  const items=[coding('array-sum',1),coding('range-sum',2),mcq(3)]
  const req=request('2028-02-29','general-dsa-screening')
  const result=proposeDailyCandidate(req,bank(items))
  assert.equal(result.status,'DRAFT_ONLY')
  assert.equal(result.publishable,false)
  assert.equal(result.eligibleCount,2)
  assert.ok(items.slice(0,2).some(a=>a.artifactDigest===result.selectedArtifactDigest))
  assert.equal(result.dateUtc,'2028-02-29')
  assert.equal(result.qualification,'BUILTIN_DRAFT_REPRODUCED_NOT_RELEASE_QUALIFIED')
  assert.equal(result.releaseGate,'PREVALIDATED_RELEASE_BANK_REQUIRED')
  assert.equal(result.scorePolicy,'AUTHORITATIVE_JUDGE_REQUIRED')
  assert.equal(result.pointsAwarded,null)
  assert.equal(result.rankingUpdated,false)
  const {receiptDigest,...unsigned}=result
  assert.equal(receiptDigest,sha(unsigned))
  assert.equal(JSON.stringify(result),JSON.stringify(proposeDailyCandidate(req,bank([...items].reverse()))))
})
test('daily selection respects recent exclusions and does not mint new bank content', () => {
  const a=coding('array-sum',1), b=coding('range-sum',2), c=mcq(3)
  const raw=bank([a,b,c])
  const result=proposeDailyCandidate(request('2026-12-22','general-dsa-screening',[a.artifactDigest]),raw)
  assert.equal(result.selectedArtifactDigest,b.artifactDigest)
  assert.equal(proposeDailyCandidate(request('2026-12-22','general-dsa-screening',[a.artifactDigest,b.artifactDigest]),raw).reason,'NO_ELIGIBLE_DRAFT')
  assert.equal(proposeDailyCandidate(request('2026-12-22','general-quantitative-placement'),raw).selectedArtifactDigest,c.artifactDigest)
})
test('daily rejects invalid calendar dates, unaffiliated style claims, malformed exclusion list', () => {
  const raw=bank([mcq(1)])
  for (const req of [
    request('2026-02-29','general-quantitative-placement'),
    request('2026-04-31','general-quantitative-placement'),
    request('2026-12-31T00:00:00Z','general-quantitative-placement'),
    request('2026-12-31','company-specific-real-questions'),
    request('2026-12-31','general-quantitative-placement',['invalid']),
    request('2026-12-31','general-quantitative-placement',['a'.repeat(64),'a'.repeat(64)]),
  ]) assert.equal(proposeDailyCandidate(req,raw).reason,'INVALID_DAILY_REQUEST')
})
test('daily rejects tampered, duplicate, oversize, empty and fake approved bank entries', () => {
  const a=mcq(1), req=request('2026-12-22','general-quantitative-placement')
  const changed=structuredClone(a)
  changed.status='APPROVED'
  for(const raw of [bank([a,a]),bank([changed]),bank([]),bank(Array.from({length:17},(_,i)=>mcq(i))), 'x'.repeat(1048577),JSON.stringify({artifacts:[{approved:true}]})]) {
    assert.deepEqual(proposeDailyCandidate(req,raw),{status:'REJECTED',reason:'INVALID_DRAFT_BANK',publishable:false})
  }
})
