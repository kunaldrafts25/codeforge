# CodeForge source-only promotion and test lanes

This is a source promotion workflow, not a deployment, hosted judge rollout,
artifact publication, production verification, or permission to spend money.

## Current normal CI

`.github/workflows/ci.yml` runs genuine lint, TypeScript, unit, build and a
redacted Gitleaks scan on main and pull requests targeting main. Public standard
Ubuntu runners only; pinned actions, frozen pnpm lock, no persisted checkout
credentials, no GitHub secret environment variable, no uploaded reports,
artifacts, cache, deployment or publication. The existing touched-file API
coverage check remains a PR test step. Synthetic fixed test JWT/CSRF and
loopback database defaults are not live credentials. Privileged judge execution
is never triggered automatically from a PR or normal main push.

Gitleaks v8.30.1 uses its public [official release](https://github.com/gitleaks/gitleaks/releases/tag/v8.30.1)
Linux x64 archive, SHA-256
`551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb`,
from the [official release asset metadata](https://api.github.com/repos/gitleaks/gitleaks/releases/tags/v8.30.1).
The workflow checks the exact archive digest before extracting the executable,
scans candidate HEAD and current origin/main ancestry with full redaction,
does not upload a report, and removes the temporary download. A finding or an
unavailable scanner fails the gate; do not suppress an actual finding or
present a failed scan as a pass.

## Explicit heavy acceptance remains required

Use the existing single consolidated `develop/codeforge-campus` path-filtered
test-only qualification workflow at
`.github/workflows/ci-campus-qualification.yml`. Only a separately reviewed
change to that file triggers the selected heavy jobs, with exact repository,
push event and branch guards. No manual dispatch or additional branch is
necessary. Keep pinned actions, standard free runners, no artifact/cache
upload, no secret environment, and the reviewed disposable engine/DB guards
and cleanup. Test results are bound to the exact commit and fixture executed.

Retained scripts and lane choices:

- `scripts/verify-phase1-legacy-browser.sh`: fresh DB, actual browser, judge
  disabled, explicit fixture flag.
- `scripts/verify-phase2-data.sh` (optional `--browser`): actual disposable
  PostgreSQL data/restore/browser, no claim of isolated judge execution.
- `scripts/verify-phase2-judge.sh` plus reviewed `scripts/setup-judge.sh`:
  actual isolated gVisor worker, recovery, 1,000-job capacity, browser and
  exact restore. Only explicitly reviewed trusted-branch execution; never PR.
- `scripts/verify-phase3-data.sh`: actual disposable data lifecycle/restore.
- `scripts/verify-phase3-judge.sh` plus reviewed setup and cleanup: actual
  disposable scope fixture, isolated worker, 100-submission API restore,
  mandatory full contest browser. Example known reviewed workflow at
  [39a56fd5](https://github.com/kunaldrafts25/codeforge/blob/39a56fd58ac85b5146910dafc6748c38f060a7a5/.github/workflows/ci-campus-qualification.yml).

The normal-only gate does not replace these release acceptance gates.
[Global staff scope qualification](GLOBAL_STAFF_SCOPE_QUALIFICATION.md)
documents actual full Phase3 and focused legacy evidence. The historical
1,000-job capacity and representative 48-table restore receipts remain
distinct; never claim an exact 1,000-job restore unless its own gate passed.

## Main history preservation

At review on 22 December 2026, main
`6ab6e25ce455255a8ee08a6dc33d5629197c1d8a`
and qualified campus head `82afc73d18d13b7f3964b22519dbdadff88516d7`
were diverged, 92 campus commits ahead and eight main commits behind.
The exact merge-base `0d0dfe33cdb473453924220f51631c3dc45c0837`
and main shared tree `8a22c59d08634bb6a6c6877aa25107a0b2812dea`.
Thus the eight main-only history commits had no net tree difference.
This is a point-in-time observation, not continuing authorization.

Before promoting, recheck the actual main and dev refs, ancestry, merge-base
and tree equality. Verify the candidate's exact green normal/secret scan and
prior applicable heavy receipts; check repository protections. Only an
owner-authorized two-parent merge with first parent unchanged main and second
parent the reviewed candidate, tree exactly the reviewed candidate, preserves
both histories without inventing a resolution or dropping main contents.
Advance main non-force only if it still points to the verified expected parent.
If tree equality or branch/ref assumptions changed, do not assume a safe merge;
review actual differences and requalify. Main's new CI runs safe normal checks
only; no hosted release, tag or deploy is implied.
