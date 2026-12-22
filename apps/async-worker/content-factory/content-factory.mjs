/**
 * Offline deterministic content factory foundation. No I/O except hashing,
 * network, external model, code execution, storage, publication or scheduling.
 * Outputs contain PRIVATE authoring answers and are never learner payloads.
 */
import { createHash } from 'node:crypto'

const VERSION = 'codeforge.original-templates.v1'
const LIMIT = Object.freeze({ requestBytes: 512, artifactBytes: 256 * 1024, minCases: 12, maxCases: 48 })
const FAMILIES = Object.freeze(['array-sum', 'range-sum', 'unit-price-mcq'])
const STYLES = Object.freeze(['general-dsa-screening', 'general-quantitative-placement'])
const styleFor = family => family === 'unit-price-mcq' ? STYLES[1] : STYLES[0]
const RIGHTS = 'Original CodeForge deterministic educational template; no third-party question text imported.'
const refusal = reason => ({ status: 'REJECTED', reason, publishable: false })
const integer = (n, low, high) => Number.isSafeInteger(n) && n >= low && n <= high
const utf8Bytes = value => Buffer.byteLength(value, 'utf8')
const digest = value => createHash('sha256').update(JSON.stringify(value), 'utf8').digest('hex')

/**
 * Compact JSON is a deliberate wire format: reject duplicate keys, whitespace
 * ambiguity, alternate number spellings and malformed input without echoing it.
 * Feed only trusted data serialized with JSON.stringify; never execute strings.
 */
function parseStrictWire(raw, cap) {
  if (typeof raw !== 'string' || utf8Bytes(raw) > cap) return null
  try {
    const obj = JSON.parse(raw)
    if (!obj || typeof obj !== 'object' || Array.isArray(obj) || JSON.stringify(obj) !== raw) return null
    return obj
  } catch {
    return null
  }
}
function requestFrom(raw) {
  const obj = parseStrictWire(raw, LIMIT.requestBytes)
  if (!obj || !FAMILIES.includes(obj.family) || obj.version !== 1 || !integer(obj.seed, 0, 0xffffffff)) return null
  const expected = obj.family === 'unit-price-mcq'
    ? ['family', 'seed', 'version'] : ['caseCount', 'family', 'seed', 'version']
  if (Object.keys(obj).sort().join(',') !== expected.join(',')) return null
  if (obj.family !== 'unit-price-mcq' && !integer(obj.caseCount, LIMIT.minCases, LIMIT.maxCases)) return null
  return obj.family === 'unit-price-mcq'
    ? { version: 1, family: obj.family, seed: obj.seed }
    : { version: 1, family: obj.family, seed: obj.seed, caseCount: obj.caseCount }
}

/** Fixed uint32 PRNG: no Date, Math.random, locale, external state or RNG. */
function prng(seed) {
  let state = seed >>> 0
  return (low, high) => {
    state = (state + 0x6d2b79f5) >>> 0
    let z = Math.imul(state ^ (state >>> 15), state | 1)
    z ^= z + Math.imul(z ^ (z >>> 7), z | 61)
    const word = (z ^ (z >>> 14)) >>> 0
    return low + (word % (high - low + 1))
  }
}

const arrayCases = [
  { data: [7], group: 'singleton' },
  { data: [-5], group: 'negative-singleton' },
  { data: [0], group: 'zero' },
  { data: [4, -9, 6], group: 'mixed-sign' },
  { data: [-1, -2, -3], group: 'all-negative' },
  { data: [9, 9, 9, 9], group: 'duplicates' },
  { data: [100000, -100000, 100000, -100000], group: 'value-limits' },
  { data: Array(32).fill(100000), group: 'max-length' },
  { data: [1, -1], group: 'cancellation' },
]
const rangeCases = [
  { data: [2, 5], group: 'positive-range' },
  { data: [-5, -2], group: 'negative-range' },
  { data: [-2, 3], group: 'mixed-sign' },
  { data: [0, 0], group: 'zero' },
  { data: [7, 7], group: 'singleton' },
  { data: [-1000, 1000], group: 'max-span' },
  { data: [-1000, -999], group: 'min-bound' },
  { data: [999, 1000], group: 'max-bound' },
  { data: [-1, 1], group: 'cancellation' },
]
function validArray(a) {
  return Array.isArray(a) && a.length >= 1 && a.length <= 32 && a.every(v => integer(v, -100000, 100000))
}
function validRange(a) {
  return Array.isArray(a) && a.length === 2 && a.every(v => integer(v, -1000, 1000)) && a[0] <= a[1]
}
function arrayPrimary(a) {
  let result = 0n
  for (const value of a) result += BigInt(value)
  return Number(result)
}
function arrayIndependent(a) {
  // Separate implementation: divide-and-conquer on bounded safe integers.
  function pairwise(start, end) {
    if (end <= start) return 0
    if (end - start === 1) return a[start]
    const middle = start + Math.floor((end - start) / 2)
    return pairwise(start, middle) + pairwise(middle, end)
  }
  return pairwise(0, a.length)
}
function rangePrimary([a, b]) {
  return Number(BigInt(b - a + 1) * BigInt(a + b) / 2n)
}
function rangeIndependent([a, b]) {
  let sum = 0
  for (let v = a; v <= b; v++) sum += v
  return sum
}
const ARRAY_MUTANTS = Object.freeze({
  omitLast: a => arrayPrimary(a.slice(0, -1)),
  discardNegatives: a => arrayPrimary(a.filter(v => v >= 0)),
  lastOnly: a => a[a.length - 1],
  countNotSum: a => a.length,
})
const RANGE_MUTANTS = Object.freeze({
  omitFirst: ([a, b]) => rangeIndependent([a + 1, b]),
  omitLast: ([a, b]) => rangeIndependent([a, b - 1]),
  countNotSum: ([a, b]) => b - a + 1,
  absoluteSum: a => Math.abs(rangeIndependent(a)),
})

const ARRAY_CONFIG = {
  title: 'Signed Ledger Totals',
  statementMd: 'A ledger contains signed integer adjustments. Return the sum of all adjustments, including negative values.',
  constraints: '1 ≤ N ≤ 32; each signed adjustment lies in [-100000, 100000].',
  inputFormat: 'Line 1 contains N. Line 2 contains exactly N space-separated signed integers.',
  outputFormat: 'Print one signed integer, the sum of all N adjustments.',
  editorial: 'Accumulate each signed integer exactly once. A running total uses constant auxiliary space.',
  tags: ['arrays', 'arithmetic'],
  starterCases: arrayCases,
  validate: validArray,
  oracles: [arrayPrimary, arrayIndependent],
  mutants: ARRAY_MUTANTS,
  random(r) { return Array.from({ length: r(1, 32) }, () => r(-100000, 100000)) },
  formatInput(a) { return a.length + '\n' + a.join(' ') + '\n' },
  reference: 'n = int(input())\na = list(map(int, input().split()))\nprint(sum(a))\n',
  complexity: 'O(N) time, O(1) auxiliary space beyond input',
}
const RANGE_CONFIG = {
  title: 'Inclusive Number-Line Total',
  statementMd: 'Given two signed integer endpoints, find the sum of every integer in the inclusive interval from the first endpoint to the second.',
  constraints: '-1000 ≤ A ≤ B ≤ 1000.',
  inputFormat: 'One line contains two space-separated signed integers A and B.',
  outputFormat: 'Print one signed integer, the sum including both endpoints.',
  editorial: 'There are B-A+1 terms. Pair endpoints to obtain (B-A+1)*(A+B)/2; alternatively iterate through the short bounded interval.',
  tags: ['arithmetic', 'math'],
  starterCases: rangeCases,
  validate: validRange,
  oracles: [rangePrimary, rangeIndependent],
  mutants: RANGE_MUTANTS,
  random(r) { return [r(-1000, 1000), r(-1000, 1000)].sort((a, b) => a - b) },
  formatInput(a) { return a.join(' ') + '\n' },
  reference: 'a, b = map(int, input().split())\nprint((b - a + 1) * (a + b) // 2)\n',
  complexity: 'O(1) time and auxiliary space',
}

function codingDraft(request) {
  const cfg = request.family === 'array-sum' ? ARRAY_CONFIG : RANGE_CONFIG
  const r = prng(request.seed)
  // Fixed required edge groups first, then unique seeded cases. Finite attempts.
  const chosen = cfg.starterCases.map(c => ({ data: [...c.data], group: c.group }))
  const unique = new Set(chosen.map(c => cfg.formatInput(c.data)))
  for (let attempts = 0; chosen.length < request.caseCount && attempts < LIMIT.maxCases * 8; attempts++) {
    const data = cfg.random(r)
    const input = cfg.formatInput(data)
    if (!unique.has(input)) {
      unique.add(input)
      chosen.push({ data, group: 'seeded-random' })
    }
  }
  if (chosen.length !== request.caseCount || unique.size !== chosen.length) return refusal('GENERATION_CAP')
  const killed = Object.fromEntries(Object.keys(cfg.mutants).map(name => [name, false]))
  const coverage = {}
  const cases = []
  for (const [i, c] of chosen.entries()) {
    if (!cfg.validate(c.data)) return refusal('INVALID_CASE')
    const p = cfg.oracles[0](c.data)
    const independent = cfg.oracles[1](c.data)
    if (!Number.isSafeInteger(p) || p !== independent) return refusal('ORACLE_DISAGREEMENT')
    coverage[c.group] = (coverage[c.group] ?? 0) + 1
    for (const [name, mutant] of Object.entries(cfg.mutants)) {
      if (mutant(c.data) !== p) killed[name] = true
    }
    cases.push({
      input: cfg.formatInput(c.data),
      output: String(p) + '\n',
      sample: i === 0 || i === 3,
      explanation: i === 0 || i === 3 ? 'Computed by both deterministic reference methods.' : '',
    })
  }
  if (!Object.values(killed).every(Boolean)) return refusal('MUTATION_SANITY_FAILED')
  // PracticePackage candidate shape (shared schema). Reference source is a
  // fixed local literal for future reviewed sandbox verification, never run here.
  return {
    kind: 'PRACTICE_PACKAGE_CANDIDATE',
    candidate: {
      title: cfg.title,
      statementMd: cfg.statementMd,
      constraints: cfg.constraints,
      inputFormat: cfg.inputFormat,
      outputFormat: cfg.outputFormat,
      difficultyBand: 'easy',
      tags: [...cfg.tags],
      mode: 'STDIO',
      signature: null,
      languages: ['python'],
      limits: { timeMs: 1000, memoryKb: 131072, outputKb: 4 },
      checker: { kind: 'token', absolute: 0, relative: 0 },
      cases,
      references: [{ language: 'python', code: cfg.reference, complexity: cfg.complexity }],
      starters: {},
      hints: [],
      editorial: cfg.editorial,
      rightsBasis: RIGHTS,
    },
    evidence: {
      validatedCases: cases.length,
      uniqueInputs: unique.size,
      sampleCount: cases.filter(c => c.sample).length,
      groups: coverage,
      oracles: request.family === 'array-sum'
        ? ['bigint-linear', 'bounded-integer-pairwise'] : ['bigint-series-formula', 'bounded-integer-iteration'],
      perCaseOracleAgreement: true,
      meaningfulMutants: Object.keys(killed).length,
      mutantsKilled: Object.keys(killed).filter(k => killed[k]),
      referenceExecution: 'NOT_RUN',
      performanceValidation: 'NOT_RUN',
    },
  }
}
function mcqDraft(request) {
  const r = prng(request.seed)
  const units = r(2, 24)
  const price = r(3, 250)
  const correct = units * price
  let independent = 0
  for (let i = 0; i < units; i++) independent += price
  if (correct !== independent || !integer(correct, 6, 6000)) return refusal('ORACLE_DISAGREEMENT')
  // Distinct plausible numeric distractors, avoiding overlap with the truth.
  const candidates = [price + units, price * (units + 1), price * (units - 1), correct + units, correct - 1]
  const distractors = [...new Set(candidates)].filter(x => x !== correct && integer(x, 1, 6250)).slice(0, 3)
  if (distractors.length !== 3) return refusal('DISTRACTOR_SANITY_FAILED')
  const values = [correct, ...distractors]
  for (let i = values.length - 1; i > 0; i--) {
    const j = r(0, i)
    ;[values[i], values[j]] = [values[j], values[i]]
  }
  const options = values.map((v, i) => ({ id: 'option-' + (i + 1), text: String(v) + ' INR' }))
  const correctIds = options.filter((_, i) => values[i] === correct).map(o => o.id)
  if (correctIds.length !== 1 || new Set(options.map(o => o.text)).size !== 4) return refusal('DISTRACTOR_SANITY_FAILED')
  return {
    kind: 'MCQ_SINGLE_CANDIDATE',
    candidate: {
      type: 'MCQ_SINGLE',
      topic: 'quantitative-aptitude',
      subtopic: 'unit-price',
      stemMd: 'A shop sells identical notebooks for ' + price + ' INR each. What is the total cost of exactly ' + units + ' notebooks, with no discounts or additional charges?',
      estimatedSeconds: 30,
      payload: { options, correctIds, explanation: price + ' × ' + units + ' = ' + correct + ' INR.' },
      rightsBasis: RIGHTS,
    },
    evidence: {
      oracles: ['integer-multiplication', 'repeated-addition'],
      perCaseOracleAgreement: true,
      distinctOptionCount: 4,
      uniqueCorrectOptionCount: 1,
      referenceExecution: 'NOT_APPLICABLE',
      performanceValidation: 'NOT_APPLICABLE',
    },
  }
}

/** Create a PRIVATE draft artifact from a bounded, canonical JSON request. */
export function createDraft(requestJson) {
  const request = requestFrom(requestJson)
  if (!request) return refusal('INVALID_REQUEST')
  const result = request.family === 'unit-price-mcq' ? mcqDraft(request) : codingDraft(request)
  if (result.status === 'REJECTED') return result
  const unsigned = {
    status: 'DRAFT_ONLY',
    publishable: false,
    artifactVisibility: 'PRIVATE_AUTHORING_ONLY',
    provenance: {
      contract: VERSION,
      request,
      generator: 'builtin-deterministic',
      model: 'NOT_USED',
      source: 'original-local-template',
      practiceStyle: styleFor(request.family),
      affiliations: [], // Generic placement style; never a claim about a company or actual exam.
      requestDigest: digest(request),
    },
    ...result,
  }
  const artifact = { ...unsigned, artifactDigest: digest(unsigned) }
  if (utf8Bytes(JSON.stringify(artifact)) > LIMIT.artifactBytes) return refusal('ARTIFACT_CAP')
  return artifact
}

/**
 * Validate by regenerating the complete canonical artifact from its request.
 * Merely recomputing the digest of a tampered record never makes it valid.
 * This verifies this factory's reproducibility, NOT judge or release readiness.
 */
export function validateDraft(artifactJson) {
  const obj = parseStrictWire(artifactJson, LIMIT.artifactBytes)
  if (!obj || obj.status !== 'DRAFT_ONLY' || obj.publishable !== false) return refusal('INVALID_ARTIFACT')
  let requestJson
  try {
    requestJson = JSON.stringify(obj.provenance?.request)
  } catch {
    return refusal('INVALID_ARTIFACT')
  }
  const regenerated = createDraft(requestJson)
  if (regenerated.status !== 'DRAFT_ONLY' || JSON.stringify(regenerated) !== artifactJson) {
    return refusal('INVALID_ARTIFACT')
  }
  return { status: 'DRAFT_ONLY', publishable: false, artifactDigest: regenerated.artifactDigest, validated: true }
}

const DAILY_LIMIT = Object.freeze({ requestBytes: 4096, bankBytes: 1024 * 1024, bankSize: 16, recentMax: 31 })
const hexHash = v => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v)
function utcDate(value) {
  if (typeof value !== 'string' || !/^20\d{2}-\d{2}-\d{2}$/.test(value)) return false
  const ts = Date.parse(value + 'T00:00:00.000Z')
  return Number.isFinite(ts) && new Date(ts).toISOString().slice(0, 10) === value
}

/**
 * PROPOSAL ONLY: deterministic daily selection from the provided, previously
 * created private *draft* bank. Every candidate is rechecked for reproducibility;
 * this is NOT independent judge qualification or an authorized published bank.
 * A future scheduler MUST select from separately adjudicated immutable release
 * versions, retain this receipt, enforce access/availability, and do all actual
 * points/ranking from authoritative submissions rather than this metadata.
 *
 * bankJson is a canonical JSON object {artifacts: [<canonical artifact strings>]}.
 * No LLM calls, new bank content, publication, timers, users or scores; the
 * deterministic validator may regenerate existing artifacts solely for comparison.
 */
export function proposeDailyCandidate(requestJson, bankJson) {
  const req = parseStrictWire(requestJson, DAILY_LIMIT.requestBytes)
  if (!req || Object.keys(req).sort().join(',') !== 'date,recentDigests,style,version' ||
      req.version !== 1 || !utcDate(req.date) || !STYLES.includes(req.style) ||
      !Array.isArray(req.recentDigests) || req.recentDigests.length > DAILY_LIMIT.recentMax ||
      !req.recentDigests.every(hexHash) || new Set(req.recentDigests).size !== req.recentDigests.length) {
    return refusal('INVALID_DAILY_REQUEST')
  }
  const bank = parseStrictWire(bankJson, DAILY_LIMIT.bankBytes)
  if (!bank || Object.keys(bank).join(',') !== 'artifacts' ||
      !Array.isArray(bank.artifacts) || bank.artifacts.length < 1 || bank.artifacts.length > DAILY_LIMIT.bankSize) {
    return refusal('INVALID_DRAFT_BANK')
  }
  const all = []
  const seen = new Set()
  for (const raw of bank.artifacts) {
    const checked = validateDraft(raw)
    if (checked.validated !== true || seen.has(checked.artifactDigest)) return refusal('INVALID_DRAFT_BANK')
    const artifact = JSON.parse(raw)
    seen.add(checked.artifactDigest)
    all.push({ digest: checked.artifactDigest, style: artifact.provenance.practiceStyle })
  }
  all.sort((a, b) => a.digest < b.digest ? -1 : a.digest > b.digest ? 1 : 0)
  const bankDigest = digest(all)
  const recentDigests = [...req.recentDigests].sort()
  const eligible = all.filter(a => a.style === req.style && !recentDigests.includes(a.digest))
  if (!eligible.length) return refusal('NO_ELIGIBLE_DRAFT')
  const basis = { contract: VERSION, date: req.date, style: req.style, bankDigest, recentDigests }
  const index = parseInt(digest(basis).slice(0, 8), 16) % eligible.length
  const receipt = {
    status: 'DRAFT_ONLY',
    publishable: false,
    selection: 'PRIVATE_DAILY_PROPOSAL_ONLY',
    dateUtc: req.date,
    style: req.style,
    affiliations: [],
    bankDigest,
    eligibleCount: eligible.length,
    selectedArtifactDigest: eligible[index].digest,
    selectionBasisDigest: digest(basis),
    qualification: 'BUILTIN_DRAFT_REPRODUCED_NOT_RELEASE_QUALIFIED',
    releaseGate: 'PREVALIDATED_RELEASE_BANK_REQUIRED',
    scorePolicy: 'AUTHORITATIVE_JUDGE_REQUIRED',
    pointsAwarded: null,
    rankingUpdated: false,
  }
  return { ...receipt, receiptDigest: digest(receipt) }
}
