# Student experience — first frontend iteration (P3)

Baseline: `4aec9cce950d7473dfe159d4cd55c92261a42a2c`. This is a frontend-only
iteration; no backend, auth, grading, publication, billing, judge execution,
or deployment settings were changed.

## What students can do

- Choose coding or aptitude in the study-session panel. The two independent
  requests read the existing public `/quiz/tests` and `/practice/capabilities`
  projections. Only a validated returned catalog creates real assessment links;
  loading, errors, empty catalog, and disabled judge are distinct. A coding
  catalog link remains useful even when the judge is not accepting work.
- Navigate to existing problems, aptitude, contests, rankings, private practice
  history and profile. Keyboard focus, reduced-motion, responsive navigation,
  labeled light/dark/system theme controls and an Escape-close mobile menu are
  implemented. No external web font, copied problem or company logo is added.
- See account totals only from the existing signed-in account state; no invented
  streak, global rank, completed test, performance metric or submission verdict.
- Browse contests using server status rather than treating a local-clock
  estimate as a live event. Failed schedules/rankings no longer masquerade as
  empty schedules or zero competitors; rankings retain server revision handling.

## Not yet part of this iteration

Daily fresh questions, a dated challenge assignment, server-validated streaks,
aptitude progress history, personalized/company-style preparation tracks,
review reminders, and richer learning analytics require genuine backend
contracts and content publication rules. Do not display synthetic progress to
approximate them. Core practice remains accessible through existing routes;
the normal auth, eligibility and verified-runtime conditions still apply.
Nothing in this frontend establishes judge isolation, production content
availability, grading/ranking correctness or operational readiness.

## Verification

- Exact public baseline fetched shallowly for local source work.
- `study.test.ts` adds Vitest projection regression cases. The same three
  grouped checks (13 assertions) ran successfully against the actual
  `study.ts` using the installed Node 24 native TypeScript loader.
- `git diff --check` passed.
- No student records, external API calls, real submissions, production settings,
  secrets or hosted resources were used. Full frontend dependency installation,
  typecheck/build and browser screenshots are separate verification gates; only
  claim them if the locked local toolchain completes and tests run.
