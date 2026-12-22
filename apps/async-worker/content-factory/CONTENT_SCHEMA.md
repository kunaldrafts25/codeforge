# Server-side schema and release-bank adapter (P3 continuation)

Status: **private DRAFT_ONLY foundation, no release, no authentication or
publication authority**. This module lives in the async-worker boundary,
not the browser. It must not be imported into routes or public clients until
an independently reviewed, tenant-authorized, immutable release workflow
exists. No code execution, model, cron, user scores, migrations or external
services are invoked.

## The real shared schema contract

The adapter imports the actual canonical source modules
`packages/shared/src/schemas/practice.ts` and
`packages/shared/src/schemas/quiz.ts`. From the content factory commit
`fd37b93a9cb1bed3b8df2d0a7a868cdb4d04ba08` their exact Git blobs were
`6ca5e617784e9d123742856cc5c41eca452aa1d8` (Practice) and
`83c4cebd2f8c3ce1028048534ac6d95d78b8155d` (Quiz).
Dependency resolution in the reviewed base lock is Zod **3.25.76**.
The adapter checks the underlying reproducible private artifact before calling
the actual schema. Parsed values must match the canonical original exactly
(no silent stripping/coercion/default drift). For a coding draft this is
`PracticePackage` with STDIO/token checks and public + private cases; for an
objective question only the existing `McqPayload` is actually a shared schema,
so the small private MCQ envelope and single-answer/unique-option invariants
are checked explicitly. Neither is a DB import.

```js
import {createDraft} from './content-factory.mjs'
import {validateSchemaDraft, buildReviewProjection, inspectReleaseBankEnvelope} from './content-schema.mjs'
const draft = createDraft(JSON.stringify({version:1,family:'array-sum',seed:7,caseCount:24}))
const receipt = validateSchemaDraft(JSON.stringify(draft))
const privatePreview = buildReviewProjection(JSON.stringify(draft))
```

Receipt binds exact artifact identity, canonical candidate identity, actual
schema name, expected pinned Zod version, generic style and a canonical
SHA-256 digest. It has no raw answers, hidden tests, code or solution data.
Validation failure is a fixed reject reason, not error text that could include
private content. A checksum is reproducibility/integrity, never authority.

The review projection builds an explicit allowlist:
- Coding: title, statement, formats/constraints, display metadata and **only**
  sample input/output/explanation; no hidden tests, references, editorials,
  hints, private source provenance or entire candidate.
- MCQ: stem, topic and option IDs/text; no answer ID, explanation, correctness
  flags or underlying candidate payload.

Despite having a learner-shaped projection, output remains `PRIVATE_REVIEW_ONLY`,
`DRAFT_ONLY`, and release-ineligible. An actual student endpoint must look up
and authorize the independently accepted released version before returning
a separately tested projection. This function does not do that.

## Release bank input contract (syntax only, not authority)

The proposed bank envelope contains exactly
`{version:1, scope, entries}`. Scope is either `{kind:'GLOBAL'}` or
`{kind:'CLUB',clubId:<uuid>}`. Each proposed entry requires:

| Field | Intended authoritative source |
|---|---|
| releaseVersionId | Actual immutable released version in server-owned DB |
| artifactDigest | Immutable canonical draft identity |
| schemaReceiptDigest | Verified schema receipt tied to artifact |
| qualificationReceiptDigest | Actual independent sandbox judge/reference/test-set receipt for coding, or deterministic objective verification and review for MCQ |
| rightsReviewReceiptDigest | Verified content/rights/provenance review |
| authorizationReceiptDigest | Current authorized publisher/club/global approval record |
| status | Persisted `QUALIFIED_FOR_RELEASE` decision, never caller assertion alone |
| qualificationKind | `SANDBOX_JUDGE_VERIFICATION` or `DETERMINISTIC_OBJECTIVE_REVIEW`, matched to generic style |
| style | Generic `general-dsa-screening` or `general-quantitative-placement`; no company affiliation |
| qualifiedAtUtc | Canonical UTC timestamp from trusted receipt store |

Max 32 entries/64 KiB, duplicate versions/artifacts and per-entry aliased
receipt identities rejected, exact syntactic schema and deterministic envelope
digest. The parser **never** authorizes a bank: accepting metadata shape yields
`REQUIRES_AUTHORITY_VERIFICATION`, `authorityVerified:false`,
`releaseEligible:false`, `publishable:false`. Tests expressly prove that
forging a qualified claim with real draft/schema digests does not authorize it.

Future authorized storage/selector work must load independently verified,
current immutable versions through server-owned tenant authority, enforce
club/global rights and approved scope, bind actual receipts by exact IDs/digests
to source/test/toolchain/qualification version, detect all revocations,
freeze schedule/version transactionally, and maintain atomic no-repeat history.
If genuine qualified bank unavailable, daily challenge stays unavailable; no
synchronous model generation or pretending a draft is released. All points,
streaks and ranks must flow solely from authoritative eligible real submission
and attempt results/idempotent score updates, not this bank metadata.

## Reproduce tests and limits

This native ESM adapter requires Node 24 (or equivalent >=22.18 native TypeScript
stripping) and checked-out shared source with the pinned dependency installed.
Run:
`node --test apps/async-worker/content-factory/content-schema.test.mjs`.
No async-worker dependency manifests or package lock were changed. Future
production TypeScript build/CI must exercise this module separately.

For read-only development verification, exact source blobs are loaded in memory.
The official `https://registry.npmjs.org/zod/-/zod-3.25.76.tgz` package
was verified against lock SHA-512
`gzUt/qt81nXsFGKIFcC3YnfEAx5NkunCfnDlvuBSSFS02bcXu4Lmea0AFIUwbLWxWPx3d9p8S5QoaujKcNQxcQ==`.
Only its verified CJS entry/v3 members were loaded using an in-memory,
relative-only module loader, no package install or lifecycle scripts. Native
Node v24.24.0 strips TypeScript syntax from the exact shared schema source;
test import specifiers were resolved as data URLs because filesystem is
read-only. This proves actual shared-schema validation against the locked
upstream version; it is not a normal installed workspace build/hosted CI result.
Actual result: **12/12 native tests passed** (16 coding seed/count combinations,
104 objective seed iterations, exact schema and digest checks, hidden-answer
projection allowlists, malformed/tampered drafts and authority-failure cases).
Official tarball size 583,600 bytes; 14 CJS members; no dependencies installed.
No generated reference/contestant code executed, no router/auth/db or
release record integrated, no publication or ranking. Release remains blocked
until qualified sandbox and authority, privacy, pilot and operating acceptance.
