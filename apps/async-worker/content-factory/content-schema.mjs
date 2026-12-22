/**
 * Trusted server-side authoring adapter — no routes, persistence or publishing.
 * Run the source with Node >=24 (native TypeScript stripping) in the approved
 * workspace whose shared schemas resolve the pinned pnpm Zod dependency.
 * For a production build, keep this module in the private content worker.
 */
import { createHash } from 'node:crypto'
import { PracticePackage } from '../../../packages/shared/src/schemas/practice.ts'
import { McqPayload } from '../../../packages/shared/src/schemas/quiz.ts'
import { validateDraft } from './content-factory.mjs'

const CONTRACT = 'codeforge.content-schema.v1'
const LOCKED_ZOD_VERSION = '3.25.76'
const ARTIFACT_CAP = 256 * 1024
const BANK_CAP = 64 * 1024
const BANK_MAX = 32
const STYLES = ['general-dsa-screening', 'general-quantitative-placement']
const reject = reason => ({ status: 'REJECTED', reason, publishable: false })

/** Canonical comparison for bounded, already parsed JSON data only. */
function canonical(value) {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']'
  if (value !== null && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+canonical(value[k])).join(',') + '}'
  }
  return JSON.stringify(value)
}
const digest = value => createHash('sha256').update(canonical(value),'utf8').digest('hex')
function exactKeys(value, keys) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).sort().join(',') === [...keys].sort().join(',')
}
function boundedWire(raw, cap) {
  if (typeof raw !== 'string' || Buffer.byteLength(raw,'utf8') > cap) return null
  try {
    const obj=JSON.parse(raw)
    // Deliberate internal compact wire contract rejects duplicate keys/alternate spellings.
    return obj && typeof obj==='object' && !Array.isArray(obj) && JSON.stringify(obj)===raw ? obj : null
  } catch { return null }
}
const hashString = v => typeof v==='string' && /^[0-9a-f]{64}$/.test(v)
const uuid = v => typeof v==='string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(v)
const boundedText = (v, min, max) => typeof v==='string' && v.length>=min && Buffer.byteLength(v,'utf8')<=max
function qualifiedAt(v) {
  if(typeof v!=='string' || !/^20\d{2}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)) return false
  const n=Date.parse(v)
  return Number.isFinite(n) && new Date(n).toISOString()===v
}

/** Validate against actual shared schemas, not reimplemented schema approximations.
 * Returns private checked object only for internal processing. All error output
 * uses fixed reasons so raw private test data, messages, and answers never leak.
 */
function checkedArtifact(raw) {
  if(typeof raw!=='string' || Buffer.byteLength(raw,'utf8')>ARTIFACT_CAP) return reject('INVALID_DRAFT')
  const verified=validateDraft(raw)
  if(verified.validated!==true) return reject('INVALID_DRAFT')
  const artifact=boundedWire(raw,ARTIFACT_CAP)
  if(!artifact || artifact.artifactDigest!==verified.artifactDigest ||
      artifact.status!=='DRAFT_ONLY' || artifact.publishable!==false ||
      artifact.artifactVisibility!=='PRIVATE_AUTHORING_ONLY') return reject('INVALID_DRAFT')
  const c=artifact.candidate
  let schemaId
  if(artifact.kind==='PRACTICE_PACKAGE_CANDIDATE') {
    const parsed=PracticePackage.safeParse(c)
    if(!parsed.success || canonical(parsed.data)!==canonical(c)) return reject('PRACTICE_SCHEMA_MISMATCH')
    // The actual generated family is intentionally limited to STDIO and token comparison.
    if(c.mode!=='STDIO' || c.signature!==null || c.checker.kind!=='token' ||
        !c.cases.some(x=>x.sample) || !c.cases.some(x=>!x.sample)) return reject('PRACTICE_CONTRACT_MISMATCH')
    schemaId='shared.PracticePackage'
  } else if(artifact.kind==='MCQ_SINGLE_CANDIDATE') {
    // Existing shared schema defines the payload; the private draft envelope is
    // validated here separately. Do not claim a full Question DB/schema import.
    if(!exactKeys(c,['type','topic','subtopic','stemMd','estimatedSeconds','payload','rightsBasis']) ||
      c.type!=='MCQ_SINGLE' || c.topic!=='quantitative-aptitude' || c.subtopic!=='unit-price' ||
      !boundedText(c.stemMd,1,10000) || !boundedText(c.rightsBasis,10,1000) ||
      !Number.isSafeInteger(c.estimatedSeconds) || c.estimatedSeconds<1 || c.estimatedSeconds>360) return reject('MCQ_ENVELOPE_MISMATCH')
    const parsed=McqPayload.safeParse(c.payload)
    if(!parsed.success || canonical(parsed.data)!==canonical(c.payload)) return reject('MCQ_SCHEMA_MISMATCH')
    const {options,correctIds}=parsed.data
    if(options.length!==4 || new Set(options.map(x=>x.id)).size!==options.length ||
        new Set(options.map(x=>x.text)).size!==options.length || correctIds.length!==1 ||
        !options.some(x=>x.id===correctIds[0])) return reject('MCQ_OBJECTIVE_CONTRACT_MISMATCH')
    schemaId='shared.McqPayload'
  } else return reject('INVALID_DRAFT_KIND')
  const body={
    status:'DRAFT_ONLY',
    publishable:false,
    schemaValidated:true,
    contract:CONTRACT,
    schemaId,
    expectedLockedZodVersion:LOCKED_ZOD_VERSION,
    artifactDigest:artifact.artifactDigest,
    candidateDigest:digest(c),
    practiceStyle:artifact.provenance.practiceStyle,
    model:'NOT_USED',
    authorityVerified:false,
    releaseEligible:false,
    releaseGate:'INDEPENDENT_EVIDENCE_RIGHTS_AUTHORIZED_RELEASE_REVIEW_REQUIRED',
  }
  const receipt={...body,schemaReceiptDigest:digest(body)}
  return {artifact,receipt}
}

/** Actual shared-schema evidence for a reproducible private draft.
 * Nothing here qualifies a problem, judge, release or authorizes publication.
 */
export function validateSchemaDraft(raw) {
  const result=checkedArtifact(raw)
  return result.receipt ?? result
}

/** Learner-shaped *private review* projection; never returns the draft itself.
 * This is an allowlist, not deleting keys from a private artifact.
 * Production must independently authorize a released version before serving.
 */
export function buildReviewProjection(raw) {
  const result=checkedArtifact(raw)
  if(!result.receipt) return result
  const {artifact,receipt}=result
  const c=artifact.candidate
  const preview=artifact.kind==='PRACTICE_PACKAGE_CANDIDATE' ? {
    kind:'PRACTICE_REVIEW_PREVIEW',
    title:c.title,
    statementMd:c.statementMd,
    constraints:c.constraints,
    inputFormat:c.inputFormat,
    outputFormat:c.outputFormat,
    difficultyBand:c.difficultyBand,
    tags:[...c.tags],
    mode:c.mode,
    signature:c.signature,
    languages:[...c.languages],
    limits:{timeMs:c.limits.timeMs,memoryKb:c.limits.memoryKb,outputKb:c.limits.outputKb},
    samples:c.cases.filter(x=>x.sample===true).map(x=>({input:x.input,output:x.output,explanation:x.explanation})),
  } : {
    kind:'MCQ_REVIEW_PREVIEW',
    type:c.type,
    topic:c.topic,
    subtopic:c.subtopic,
    stemMd:c.stemMd,
    estimatedSeconds:c.estimatedSeconds,
    options:c.payload.options.map(x=>({id:x.id,text:x.text})),
  }
  return {
    status:'DRAFT_ONLY',
    publishable:false,
    releaseEligible:false,
    visibility:'PRIVATE_REVIEW_ONLY',
    artifactDigest:receipt.artifactDigest,
    schemaReceiptDigest:receipt.schemaReceiptDigest,
    preview,
  }
}

function validScope(scope) {
  if(exactKeys(scope,['kind']) && scope.kind==='GLOBAL') return true
  return exactKeys(scope,['kind','clubId']) && scope.kind==='CLUB' && uuid(scope.clubId)
}
function validBankEntry(e) {
  if(!exactKeys(e,['releaseVersionId','artifactDigest','schemaReceiptDigest','qualificationReceiptDigest',
    'rightsReviewReceiptDigest','authorizationReceiptDigest','status','qualificationKind','style','qualifiedAtUtc'])) return false
  if(!uuid(e.releaseVersionId) || !qualifiedAt(e.qualifiedAtUtc) || e.status!=='QUALIFIED_FOR_RELEASE' ||
    !STYLES.includes(e.style)) return false
  if(e.qualificationKind!==(e.style==='general-dsa-screening' ? 'SANDBOX_JUDGE_VERIFICATION' : 'DETERMINISTIC_OBJECTIVE_REVIEW')) return false
  const hashes=[e.artifactDigest,e.schemaReceiptDigest,e.qualificationReceiptDigest,e.rightsReviewReceiptDigest,e.authorizationReceiptDigest]
  return hashes.every(hashString) && new Set(hashes).size===hashes.length
}

/**
 * Syntax-only contract for a future trusted-server release-bank loader.
 *
 * A raw shape, hash, UUID, timestamp, or self-declared QUALIFIED status is not
 * proof of authority. This function NEVER returns a release-eligible bank.
 * A future authorized DB/audit adapter must load immutable versioned records,
 * independently verify actual linked receipts, tenant/global scope, current
 * approval/revocation and qualification before selection or release. No keys,
 * signatures, user input or real metadata are accepted as authorization here.
 */
export function inspectReleaseBankEnvelope(raw) {
  const obj=boundedWire(raw,BANK_CAP)
  if(!exactKeys(obj,['version','scope','entries']) || obj.version!==1 || !validScope(obj.scope) ||
      !Array.isArray(obj.entries) || obj.entries.length<1 || obj.entries.length>BANK_MAX ||
      !obj.entries.every(validBankEntry)) return reject('INVALID_RELEASE_BANK_ENVELOPE')
  if(new Set(obj.entries.map(x=>x.releaseVersionId)).size!==obj.entries.length ||
      new Set(obj.entries.map(x=>x.artifactDigest)).size!==obj.entries.length) return reject('DUPLICATE_RELEASE_BANK_ENTRY')
  const normalized={version:1,scope:obj.scope,entries:[...obj.entries].sort((a,b)=>a.releaseVersionId<b.releaseVersionId?-1:a.releaseVersionId>b.releaseVersionId?1:0)}
  return {
    status:'REQUIRES_AUTHORITY_VERIFICATION',
    publishable:false,
    metadataValid:true,
    authorityVerified:false,
    releaseEligible:false,
    claimedQualifiedCount:obj.entries.length,
    envelopeDigest:digest(normalized),
    requiredChecks:[
      'trusted-immutable-version-lookup',
      'scope-and-current-owner-authorization',
      'verified-schema-receipt-bound-to-artifact',
      'verified-independent-judge-or-objective-receipt',
      'verified-rights-and-provenance-review',
      'active-not-revoked-release-and-availability',
      'atomic-scheduling-and-authoritative-scoring',
    ],
  }
}
