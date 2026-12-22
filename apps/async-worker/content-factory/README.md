# Offline CodeForge content factory — P3 private draft foundation

Status: **DRAFT_ONLY**, not connected to any public or administrative route,
database, scheduler, worker execution, model, contest, score/rank update or
publication workflow. Do not serialize these private artifacts to student
clients. They contain hidden cases, solutions, explanations, and MCQ answers.

## What runs

The dependency-free Node ESM module `content-factory.mjs` defines only three
bounded educational template families: signed integer array sum, inclusive
integer interval sum, and an integer unit-price MCQ. Original wording and source
literals were written for this work; no competitor/problem-content import, no
retrieval and no claim that elementary algorithms are novel or copyright
clearance is proven. Other topics, freeform LLM output, custom checkers,
interactive tasks, private inputs and model training are unsupported.

Use compact JSON via `JSON.stringify` (strict data-only wire format; the parser
rejects duplicate/unknown keys, whitespace ambiguity, oversized strings and
alternate representations). Example private offline usage:

```js
import {createDraft, validateDraft, proposeDailyCandidate} from './content-factory.mjs'
const a = createDraft(JSON.stringify({version:1, family:'array-sum', seed:7, caseCount:24}))
const b = createDraft(JSON.stringify({version:1, family:'range-sum', seed:14, caseCount:24}))
const q = createDraft(JSON.stringify({version:1, family:'unit-price-mcq', seed:28}))
const check = validateDraft(JSON.stringify(a))
const bank = JSON.stringify({artifacts:[a,b,q].map(x=>JSON.stringify(x))})
const daily = proposeDailyCandidate(JSON.stringify({
  version:1, date:'2026-12-22', style:'general-dsa-screening', recentDigests:[]
}), bank)
```

No dynamic code evaluation. Coding request seed is unsigned 32-bit integer,
caseCount 12–48; MCQ has no caseCount. Fixed deterministic PRNG, finite attempts,
explicit size bounds. Each draft has normalized request, source/version, generic
style (not an attribution to any company or real assessment), SHA-256 request
and artifact digests, qualification status and evidence. Hashes establish
reproducibility/integrity only, not authorization or signatures.

## Coding receipts

Each candidate mirrors the existing `PracticePackage` shape in
`packages/shared/src/schemas/practice.ts` for STDIO, token comparison, Python
reference *text* and explicit limits, but it has not been parsed through the
actual installed Zod schema or combined with API/database/runtime tests in this
read-only session. The core validator regenerates artifacts and verifies exact
canonical bytes; even a tampered candidate with a fresh checksum is rejected.

Both built-in methods run against every seeded/required boundary fixture:
array integer BigInt linear sum vs bounded numeric pairwise decomposition;
range BigInt closed-form series vs bounded explicit enumeration. Every case is
validated, unique, signed, bounded; both public sample and private fixtures
exist, sample outputs are computed by the same agreed results. Named
non-equivalent small mutants (omitted endpoints/items, count instead of sum,
negative handling etc.) must each be detected. This mutation sanity applies to
four known errors per family only, not a generalized mutation score or proof of
algorithm complexity. The fixed Python reference literals are not executed.
Language/runtime benchmarking, actual judge verification, blind problem review,
originality checks, and release policy all remain required. No code or payload
provided by an untrusted user or model is ever evaluated.

MCQ candidates align with the existing `McqPayload` field structure: options,
one correct ID, explanation. Multiplication is cross-checked by bounded repeated
addition; four distinct positive integer options with exactly one correct answer,
deterministically shuffled. No pricing, recruiter, company-affiliation or real
student performance claim; private authoring only.

## Daily challenge without synchronous generation

`proposeDailyCandidate` accepts an explicit UTC calendar date, a generic
placement style, and a bounded list of recent digests. It selects deterministically
from **existing supplied private draft artifacts** after independently verifying
exact reproducibility of every artifact. It does not mint new bank content,
invoke AI or persist anything. A sorted digest snapshot, style and exclusion set
bind the selection; duplicate, invalid or oversized banks and empty eligible
sets result in rejection. Returned receipt contains no answers or test cases,
only candidate digest/date/metadata, no score/ranking effect. Date calendar
validation, fixed bank, stable selection and prior exclusions permit an offline
scheduling plan.

**Production gate:** never feed this raw draft bank to a live daily route. A
future scheduler must only draw from a durable, authorized, independently
judge-validated/reviewed and immutable release bank, enforce no repeats via
transactional history, schedule ahead, and preserve exact release/test-set
identity. If qualified bank empty, mark activity unavailable rather than
generate content during the user's submission. Company-style descriptors must
stay generic and original unless explicit licensed content rights and affiliation
claims have been separately documented. Points, rankings and rewards are
separate server-authoritative judge/MCQ-scoring transactions based on real eligible
submissions; generation/scheduling receipts never award points or fake progress.

## Verification and limits

Run native tests when checked out:
`node --test apps/async-worker/content-factory/content-factory.test.mjs`.
No dependency install needed. In the read-only agent environment, Node v24.24.0
ran the exact module/test strings via data-URL imports over stdin, substituting
only the relative import target. 13 tests passed, including 24 coding seed/count
combinations, >300 MCQ seed entries, duplicate/oversize/invalid input,
deterministic hash/canonicalization, hidden answer tamper detection, receipt
identity, date eligibility and bank exclusion/refusal. No hosted CI or actual
shared schema validation, model, judge execution, deployment, autoscheduling,
public use or points awarded.

Next integration: an approved isolated server-side adapter to the existing
draft schema, actual sandbox execution of fixed references and additional
independent oracles, independent held-out content quality results, source/license
review, durable versions and authorization. Allow batch generation only after
controlled model qualification; all uncertain drafts quarantine, no publication.
