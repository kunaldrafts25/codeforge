/* eslint-disable no-console -- Fixed synthetic acceptance status and bounded throttle diagnostics only. */
import { expect, test, type Page, type Response } from '@playwright/test'
import { randomBytes } from 'node:crypto'
import { prisma } from '../../packages/db/src/index'
import { hashPassword } from '../../apps/api/src/auth/password'
import { PracticePackage } from '../../packages/shared/src/schemas/practice'
import { parseContestSummary, isUtcInstant } from '../../apps/web/src/lib/contest-discovery'

test('Phase 3 complete contest lifecycle: authoring, registration, real submissions, ICPC standings, freeze, finalization, ratings, disputes and replay', async ({
  browser,
}) => {
  test.setTimeout(600000)
  const database = new URL(process.env.DATABASE_URL ?? '')
  if (
    process.env.SEED_DISPOSABLE_DATABASE !== '1' ||
    !['localhost', '127.0.0.1'].includes(database.hostname)
  ) {
    throw new Error('Disposable browser environment required')
  }

  const fixture = randomBytes(4).toString('hex')
  const contestSlug = `p3-contest-${fixture}`
  const contestTitle = `Browser ICPC Grand Prix ${fixture}`
  const problemSlug = `p3-sum-${fixture}`

  const adminPassword = process.env.SEED_ADMIN_PASSWORD || 'StaffPassword123!'
  const reviewerPassword = process.env.SEED_REVIEWER_PASSWORD || 'ReviewerPassword123!'
  const compPassword = 'CandidatePassword123!'

  // Ensure Admin and Reviewer staff accounts exist with known passwords
  await prisma.user.upsert({
    where: { email: 'admin@gfgmitadt.in' },
    update: { passwordHash: await hashPassword(adminPassword) },
    create: {
      email: 'admin@gfgmitadt.in',
      username: `admin_${fixture}`,
      displayName: 'System Admin',
      passwordHash: await hashPassword(adminPassword),
      role: 'SUPER_ADMIN',
      emailVerifiedAt: new Date(),
      rating: 1500,
      maxRating: 1500,
    },
  })

  await prisma.user.upsert({
    where: { email: 'pilot-reviewer@codeforge.test' },
    update: { passwordHash: await hashPassword(reviewerPassword) },
    create: {
      email: 'pilot-reviewer@codeforge.test',
      username: `reviewer_${fixture}`,
      displayName: 'Pilot Reviewer',
      passwordHash: await hashPassword(reviewerPassword),
      role: 'REVIEWER',
      emailVerifiedAt: new Date(),
    },
  })

  // Three distinct authenticated competitors
  const comp1User = await prisma.user.upsert({
    where: { email: `p3-comp1-${fixture}@example.test` },
    update: { passwordHash: await hashPassword(compPassword) },
    create: {
      email: `p3-comp1-${fixture}@example.test`,
      username: `p3_comp1_${fixture}`,
      displayName: `Competitor One ${fixture}`,
      passwordHash: await hashPassword(compPassword),
      role: 'USER',
      emailVerifiedAt: new Date(),
      rating: 1500,
      maxRating: 1500,
      contestsCount: 0,
    },
  })

  const comp2User = await prisma.user.upsert({
    where: { email: `p3-comp2-${fixture}@example.test` },
    update: { passwordHash: await hashPassword(compPassword) },
    create: {
      email: `p3-comp2-${fixture}@example.test`,
      username: `p3_comp2_${fixture}`,
      displayName: `Competitor Two ${fixture}`,
      passwordHash: await hashPassword(compPassword),
      role: 'USER',
      emailVerifiedAt: new Date(),
      rating: 1600,
      maxRating: 1600,
      contestsCount: 0,
    },
  })

  const comp3User = await prisma.user.upsert({
    where: { email: `p3-comp3-${fixture}@example.test` },
    update: { passwordHash: await hashPassword(compPassword) },
    create: {
      email: `p3-comp3-${fixture}@example.test`,
      username: `p3_comp3_${fixture}`,
      displayName: `Competitor Three ${fixture}`,
      passwordHash: await hashPassword(compPassword),
      role: 'USER',
      emailVerifiedAt: new Date(),
      rating: 1400,
      maxRating: 1400,
      contestsCount: 0,
    },
  })

  const pkg = PracticePackage.parse({
    title: 'Browser Two Sum',
    statementMd: 'Compute sum of two numbers.',
    constraints: '1 <= N <= 100',
    inputFormat: 'Two numbers a and b',
    outputFormat: 'One number a + b',
    difficultyBand: 'easy',
    tags: ['math'],
    mode: 'STDIO',
    signature: null,
    languages: ['cpp', 'python'],
    limits: { timeMs: 1000, memoryKb: 131072, outputKb: 64 },
    checker: { kind: 'token', absolute: 0, relative: 0 },
    cases: [
      { input: '2 3\n', output: '5\n', sample: true, explanation: '2+3=5' },
      { input: '10 20\n', output: '30\n', sample: false, explanation: '10+20=30' },
    ],
    references: [
      {
        language: 'python',
        code: 'import sys; print(sum(map(int, sys.stdin.read().split())))',
        complexity: 'O(1)',
      },
    ],
    starters: {
      cpp: '#include <iostream>\nint main() { std::cout << 5 << std::endl; }',
      python: 'a,b=map(int,input().split());print(a+b)',
    },
    hints: [],
    editorial: '',
    rightsBasis: 'Original work',
  })
  // The wrapper starts a genuine isolated worker; this helper only observes its
  // results. No browser acceptance test writes verdicts or runtime evidence.
  async function waitForJudge(subId: string, verdict: string) {
    await expect
      .poll(
        async () => {
          const sub = await prisma.contestSubmission.findUniqueOrThrow({
            where: { id: subId },
            include: { job: true },
          })
          if (sub.job.state === 'DEAD_LETTER') throw new Error('Real judge job dead-lettered')
          return sub.job.state === 'TERMINAL' ? sub.job.verdict : null
        },
        { timeout: 180000 }
      )
      .toBe(verdict)
    const sub = await prisma.contestSubmission.findUniqueOrThrow({
      where: { id: subId },
      include: { job: true },
    })
    expect((sub.job.privateResult as Record<string, unknown>)?.executed).toBe(true)
    expect(sub.verdict).toBe(verdict)
  }

  // =========================================================================
  // 1. Admin creates contest & drafts problem manifest; Reviewer seals manifest
  // =========================================================================
  const adminCtx = await browser.newContext({ timezoneId: 'UTC' })
  const adminPage = await adminCtx.newPage()
  adminPage.setDefaultTimeout(20000)

  // Admin login
  await adminPage.goto('http://localhost:3001/login')
  await adminPage.getByLabel('Email', { exact: true }).fill('admin@gfgmitadt.in')
  await adminPage.getByLabel('Password', { exact: true }).fill(adminPassword)
  const adminLoginPromise = adminPage.waitForResponse(
    r => r.url().includes('/api/auth/login') && r.request().method() === 'POST'
  )
  await adminPage.getByRole('button', { name: 'Sign in', exact: true }).click()
  const adminLoginRes = await adminLoginPromise
  expect(adminLoginRes.status()).toBe(200)
  await expect(adminPage).toHaveURL(/admin/)

  async function staffPost(page: typeof adminPage, path: string, body: unknown) {
    const csrf = await page.request.get('http://localhost:5000/api/auth/csrf')
    const token = (await csrf.json()).csrfToken as string
    const res = await page.request.post(`http://localhost:5000/api${path}`, {
      data: body,
      headers: { 'x-csrf-token': token },
    })
    expect(res.status(), await res.text()).toBe(200)
    return res.json()
  }
  const version = await staffPost(adminPage, '/practice/staff/versions', {
    slug: `${problemSlug}-real`,
    package: pkg,
  })
  // The API owns the new problem ID. The earlier problem is an unused public metadata fixture.
  const realVersion = await prisma.practiceVersion.findUniqueOrThrow({ where: { id: version.id } })
  const validation = await staffPost(
    adminPage,
    `/practice/staff/versions/${version.id}/validate`,
    {}
  )
  for (const job of validation.jobs) {
    await expect
      .poll(
        async () => (await prisma.practiceJob.findUniqueOrThrow({ where: { id: job.id } })).verdict,
        { timeout: 180000 }
      )
      .toBe('ACCEPTED')
  }
  await expect
    .poll(
      async () =>
        (await prisma.practiceVersion.findUniqueOrThrow({ where: { id: version.id } })).status
    )
    .toBe('VALIDATED')

  // Admin navigates to Contest Management
  await adminPage.goto('http://localhost:3001/admin/contests')
  await expect(adminPage.getByText('Contest Management')).toBeVisible()

  // Open create contest form
  await adminPage.getByRole('button', { name: '+ New Contest' }).click()
  await expect(adminPage.getByRole('heading', { name: 'Create New Contest' })).toBeVisible()

  // Fill contest details
  await adminPage.getByPlaceholder('CodeForge Round 1 (ICPC Div. 2)').fill(contestTitle)
  await adminPage.getByPlaceholder('codeforge-round-1').fill(contestSlug)
  await adminPage
    .getByPlaceholder('ICPC rules contest featuring 6 algorithmic challenges.')
    .fill('Phase 3 browser journey competitive contest.')

  const startTimeIso = new Date(Date.now() + 30 * 60000).toISOString().slice(0, 16)
  const endTimeIso = new Date(Date.now() + 90 * 60000).toISOString().slice(0, 16)
  const freezeTimeIso = new Date(Date.now() + 60 * 60000).toISOString().slice(0, 16)

  const dateInputs = adminPage.locator('input[type="datetime-local"]')
  await dateInputs.nth(0).fill(startTimeIso)
  await dateInputs.nth(1).fill(endTimeIso)
  await dateInputs.nth(2).fill(freezeTimeIso)

  // Save & publish draft contest
  const createPromise = adminPage.waitForResponse(
    r => r.url().endsWith('/api/contests') && r.request().method() === 'POST'
  )
  await adminPage.getByRole('button', { name: 'Save & Publish Contest' }).click()
  const createRes = await createPromise
  expect(createRes.status()).toBe(200)
  await expect(adminPage.getByText(`Contest "${contestTitle}" created successfully!`)).toBeVisible()

  // Select the exact keyboard-accessible staff row, not the success notice.
  const createdContest = await createRes.json()
  expect(typeof createdContest.id).toBe('string')
  const selectStaffContest = async (page: Page) => {
    const detailPromise = page.waitForResponse(r =>
      new URL(r.url()).pathname === `/api/contests/staff/${createdContest.id}` &&
      r.request().method() === 'GET'
    )
    const row = page.getByRole('button', { name: `Select contest ${contestSlug}`, exact: true })
    await row.click()
    expect((await detailPromise).status()).toBe(200)
    await expect(row).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByRole('heading', { name: 'Contest Problem Manifest' })).toBeVisible()
  }
  await selectStaffContest(adminPage)

  // Fixture-only pacing for real, server-observed HTTP 429. All competitors
  // share the runner IP; do not bypass server rate limits or retry capacity,
  // account-lock, auth, CSRF or arbitrary failures. Use the same UI input.
  async function safeErrorCode(response: Response) {
    let body: unknown
    try { body = await response.json() } catch { return 'HTTP_' + response.status() }
    if (!body || typeof body !== 'object' || !('error' in body) ||
        !body.error || typeof body.error !== 'object' || !('code' in body.error) ||
        typeof body.error.code !== 'string' || !/^[A-Z][A-Z0-9_]{0,63}$/.test(body.error.code))
      return 'HTTP_' + response.status()
    return body.error.code
  }

  const fixtureContestId: string = createdContest.id
  async function pacedContestAction(page: Page, kind: 'register' | 'submit', userId: string) {
    const where = { contestId: fixtureContestId, userId }
    const ledgerCounts = async () => ({
      participants: await prisma.contestParticipant.count({ where }),
      submissions: await prisma.contestSubmission.count({ where }),
      jobs: await prisma.practiceJob.count({
        where: { contestId: fixtureContestId, ownerId: userId, scope: 'CONTEST' },
      }),
    })
    const before = await ledgerCounts()
    if (kind === 'register') expect(before.participants).toBe(0)
    else expect(before.participants).toBe(1)
    const button = page.getByRole('button', { name: kind === 'register' ? 'Register for Contest' : 'Submit Code', exact: true })
    const click = async () => {
      const promise = page.waitForResponse(response => {
        const url = new URL(response.url())
        return url.origin === 'http://localhost:5000' &&
          url.pathname === `/api/contests/${contestSlug}/${kind}` &&
          response.request().method() === 'POST'
      })
      await button.click()
      return promise
    }
    let response = await click()
    const originalBody = response.request().postData()
    let idempotencyKey: string | null = null
    if (kind === 'submit') {
      let body: unknown
      try { body = JSON.parse(originalBody ?? '') } catch { throw new Error('Fixture submission request is not JSON') }
      if (!body || typeof body !== 'object' || !('idempotencyKey' in body) ||
          typeof body.idempotencyKey !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(body.idempotencyKey))
        throw new Error('Fixture submission requires an exact stable admission key')
      idempotencyKey = body.idempotencyKey
    }

    if (response.status() === 429) {
      const code = await safeErrorCode(response)
      const retryAfter = response.headers()['retry-after'] ?? ''
      // JUDGE_CAPACITY is an application admission decision, not an IP
      // window. Never automatically retry it even if a header appears.
      expect(['JUDGE_CAPACITY', 'ACCOUNT_LOCKED'].includes(code), `${kind} HTTP 429 (${code}) is not a fixture throttle retry`).toBe(false)
      expect(/^(?:[1-9]|[1-5][0-9]|60)$/.test(retryAfter),
        `${kind} HTTP 429 (${code}) requires explicit bounded Retry-After`).toBe(true)
      // A rejected request must not have admitted any participant/submission/job.
      expect(await ledgerCounts(), 'Throttled request must not mutate the fixture ledgers').toEqual(before)
      if (idempotencyKey !== null)
        expect(await prisma.contestSubmission.count({ where: { ...where, idempotencyKey } })).toBe(0)
      console.log(JSON.stringify({ event: 'phase3.fixture_throttle', action: kind, status: 429,
        code, seconds: Number(retryAfter), duplicateBeforeRetry: false }))
      await page.waitForTimeout(Number(retryAfter) * 1000)
      // Verify the scoped ledgers remain unchanged right before retry as well.
      expect(await ledgerCounts(), 'No admission may appear during throttle wait').toEqual(before)
      response = await click()
      expect(response.request().postData() === originalBody, 'Retry must preserve identical request input/admission key').toBe(true)
    }
    const code = response.status() === 200 ? 'OK' : await safeErrorCode(response)
    console.log(JSON.stringify({ event: 'phase3.fixture_action_status', action: kind, status: response.status(), code }))
    expect(response.status(), `${kind} response: ${code}`).toBe(200)
    const after = await ledgerCounts()
    if (kind === 'register') {
      expect(after).toEqual({ ...before, participants: before.participants + 1 })
      expect((await prisma.contestParticipant.findUniqueOrThrow({
        where: { contestId_userId: where }, select: { status: true },
      })).status).toBe('REGISTERED')
    } else {
      expect(after).toEqual({ ...before, submissions: before.submissions + 1, jobs: before.jobs + 1 })
      if (idempotencyKey === null) throw new Error('Missing fixture admission key')
      const admitted = await prisma.contestSubmission.findUniqueOrThrow({
        where: { contestId_userId_idempotencyKey: { ...where, idempotencyKey } }, select: { id: true },
      })
      const result = (await response.json()) as { id: string }
      expect(result.id === admitted.id, 'Successful response must identify the single matching admission').toBe(true)
    }
    return response
  }

  // Draft problem manifest: add Problem A
  await adminPage.getByPlaceholder('e.g. 1a2b3c4d-...').fill(realVersion.problemId)
  await adminPage.getByPlaceholder('e.g. 9z8y7x6w-...').fill(version.id)
  await adminPage.getByPlaceholder('Two Sum').fill('Browser Two Sum')
  await adminPage.getByRole('button', { name: '+ Add Item' }).click()
  await expect(adminPage.getByText('Browser Two Sum').first()).toBeVisible()

  // Save draft manifest
  const draftPromise = adminPage.waitForResponse(
    r => r.url().includes('/manifest') && r.request().method() === 'PUT'
  )
  await adminPage.getByRole('button', { name: 'Save Draft' }).click()
  const draftRes = await draftPromise
  expect(draftRes.status()).toBe(200)
  await expect(adminPage.getByText('Draft manifest saved successfully')).toBeVisible()

  // Reviewer context: log in to review and seal manifest (4-eyes enforcement)
  const reviewerCtx = await browser.newContext({ timezoneId: 'UTC' })
  const reviewerPage = await reviewerCtx.newPage()
  reviewerPage.setDefaultTimeout(20000)

  await reviewerPage.goto('http://localhost:3001/login')
  await reviewerPage.getByLabel('Email', { exact: true }).fill('pilot-reviewer@codeforge.test')
  await reviewerPage.getByLabel('Password', { exact: true }).fill(reviewerPassword)
  const reviewerLoginPromise = reviewerPage.waitForResponse(
    r => r.url().includes('/api/auth/login') && r.request().method() === 'POST'
  )
  await reviewerPage.getByRole('button', { name: 'Sign in', exact: true }).click()
  const reviewerLoginRes = await reviewerLoginPromise
  expect(reviewerLoginRes.status()).toBe(200)

  // Reviewer visits contest management and selects contest
  await reviewerPage.goto('http://localhost:3001/admin/contests')
  await selectStaffContest(reviewerPage)
  await expect(reviewerPage.getByText('Browser Two Sum').first()).toBeVisible()

  // Reviewer seals manifest (handle browser confirmation dialog)
  reviewerPage.on('dialog', dialog => dialog.accept())
  const sealPromise = reviewerPage.waitForResponse(
    r => r.url().includes('/seal') && r.request().method() === 'POST'
  )
  await reviewerPage.getByRole('button', { name: 'Seal Manifest (Lock)' }).click()
  const sealRes = await sealPromise
  expect(sealRes.status()).toBe(200)
  await expect(reviewerPage.getByText(/Manifest sealed successfully!/i)).toBeVisible()

  // Registration takes place before contest start; the disposable clock advances below.

  // =========================================================================
  // 2. Three competitors discover contest and register before deadline
  // =========================================================================
  const comp1Ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  const comp2Ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  const comp3Ctx = await browser.newContext({ viewport: { width: 390, height: 844 } }) // Mobile viewport
  const page1 = await comp1Ctx.newPage()
  const page2 = await comp2Ctx.newPage()
  const page3 = await comp3Ctx.newPage()
  page1.setDefaultTimeout(20000)
  page2.setDefaultTimeout(20000)
  page3.setDefaultTimeout(20000)

  // Competitor 1 login
  await page1.goto('http://localhost:3000/login')
  await page1.getByLabel('Email', { exact: true }).fill(`p3-comp1-${fixture}@example.test`)
  await page1.getByLabel('Password', { exact: true }).fill(compPassword)
  const comp1LoginPromise = page1.waitForResponse(
    r => r.url().includes('/api/auth/login') && r.request().method() === 'POST'
  )
  await page1.getByRole('button', { name: 'Sign In', exact: true }).click()
  expect((await comp1LoginPromise).status()).toBe(200)
  await expect(page1).toHaveURL(/aptitude/)

  // Competitor 2 login
  await page2.goto('http://localhost:3000/login')
  await page2.getByLabel('Email', { exact: true }).fill(`p3-comp2-${fixture}@example.test`)
  await page2.getByLabel('Password', { exact: true }).fill(compPassword)
  const comp2LoginPromise = page2.waitForResponse(
    r => r.url().includes('/api/auth/login') && r.request().method() === 'POST'
  )
  await page2.getByRole('button', { name: 'Sign In', exact: true }).click()
  expect((await comp2LoginPromise).status()).toBe(200)

  // Competitor 3 login
  await page3.goto('http://localhost:3000/login')
  await page3.getByLabel('Email', { exact: true }).fill(`p3-comp3-${fixture}@example.test`)
  await page3.getByLabel('Password', { exact: true }).fill(compPassword)
  const comp3LoginPromise = page3.waitForResponse(
    r => r.url().includes('/api/auth/login') && r.request().method() === 'POST'
  )
  await page3.getByRole('button', { name: 'Sign In', exact: true }).click()
  expect((await comp3LoginPromise).status()).toBe(200)

  // Competitor 1 discovers a scheduled, sealed contest on the Upcoming tab.
  // The default Live Now tab deliberately contains RUNNING contests only.
  const listingPromise = page1.waitForResponse(response => {
    const url = new URL(response.url())
    return url.origin === 'http://localhost:5000' && url.pathname === '/api/contests' &&
      response.request().method() === 'GET'
  })
  await page1.goto('http://localhost:3000/contests')
  await expect(page1.getByRole('heading', { name: 'Competitive Contests' })).toBeVisible()
  const listingResponse = await listingPromise
  expect(listingResponse.status()).toBe(200)
  const publicRows = (await listingResponse.json()) as Array<{
    id: string; slug: string; title: string; status: string
  }>
  const listed = publicRows.find(row => row.id === createdContest.id)
  // Report only bounded expected public card fields, not the entire response.
  expect(listed && { id: listed.id, slug: listed.slug, title: listed.title, status: listed.status })
    .toEqual({ id: createdContest.id, slug: contestSlug, title: contestTitle, status: 'SCHEDULED' })
  const upcoming = page1.getByRole('button', { name: /^upcoming\b/i })
  await upcoming.click()
  await expect(upcoming).toHaveAttribute('aria-pressed', 'true')
  const contestCard = page1.getByRole('link').filter({
    has: page1.getByRole('heading', { name: contestTitle, exact: true }),
  })
  await expect(contestCard).toHaveAttribute('href', `/contests/${contestSlug}`)

  // Competitor 1 registers via the actual public listing card.
  await contestCard.click()
  await expect(page1).toHaveURL(`http://localhost:3000/contests/${contestSlug}`)
  await expect(page1.getByText(contestTitle).first()).toBeVisible()
  await pacedContestAction(page1, 'register', comp1User.id)
  await expect(page1.getByText('Registered').first()).toBeVisible()

  // Competitor 2 registers
  await page2.goto(`http://localhost:3000/contests/${contestSlug}`)
  await pacedContestAction(page2, 'register', comp2User.id)
  await expect(page2.getByText('Registered').first()).toBeVisible()

  // Competitor 3 registers on mobile viewport
  await page3.goto(`http://localhost:3000/contests/${contestSlug}`)
  await pacedContestAction(page3, 'register', comp3User.id)
  await expect(page3.getByText('Registered').first()).toBeVisible()
  expect(
    await page3.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
  ).toBe(true)

  // Advance only the disposable contest's clock after all three real registrations.
  await prisma.contest.update({
    where: { slug: contestSlug },
    data: { status: 'RUNNING', startTime: new Date(Date.now() - 60000) },
  })
  await Promise.all([page1.reload(), page2.reload(), page3.reload()])

  // =========================================================================
  // 3. Inspect problem statement, language choices, sample test cases, starter code
  // =========================================================================
  await page1.getByRole('button', { name: /Problems/i }).click()
  await expect(page1.getByText('Browser Two Sum').first()).toBeVisible()
  await expect(page1.getByText('1 pts').first()).toBeVisible()

  // Inspect problem statement Markdown, constraints, input/output
  await expect(page1.getByText('Compute sum of two numbers.').first()).toBeVisible()
  await expect(page1.getByText('1 <= N <= 100').first()).toBeVisible()
  await expect(page1.getByText('Two numbers a and b').first()).toBeVisible()
  await expect(page1.getByText('One number a + b').first()).toBeVisible()

  // Inspect sample test cases
  await expect(page1.getByText('2 3').first()).toBeVisible()
  await expect(page1.getByText('5').first()).toBeVisible()

  // Inspect language selector and switch to Python
  const langSelect = page1.locator('select').first()
  await expect(langSelect).toBeVisible()
  await langSelect.selectOption('python')

  // Inspect starter code loaded in textarea
  const codeArea1 = page1.locator('textarea').first()
  await expect(codeArea1).toHaveValue('a,b=map(int,input().split());print(a+b)')

  // Drafts survive reload for the same authenticated competitor/problem/language.
  await codeArea1.fill('a,b=map(int,input().split());print(a+b) # saved draft')
  // Observe real bootstrap/read responses on the same browser reload; never
  // log URLs with query parameters, response bodies, cookies or user/code data.
  async function observedEditorReload(attempt: number) {
    const expected = [
      ['csrf', '/api/auth/csrf'],
      ['session', '/api/auth/me'],
      ['detail', `/api/contests/${contestSlug}`],
    ] as const
    type Diagnostic = {
      route: typeof expected[number][0]
      status: number | null
      retrySeconds: number | null
      projection: { summary: boolean; slug: boolean; serverTime: boolean; problems: boolean } | null
    }
    const observed: Diagnostic[] = []
    const projections: Promise<void>[] = []
    let overflow = false
    function match(response: Response) {
      const url = new URL(response.url())
      return url.origin === 'http://localhost:5000' && response.request().method() === 'GET'
        ? expected.find(([, path]) => path === url.pathname) : undefined
    }
    const capture = (response: Response) => {
      const endpoint = match(response)
      if (!endpoint) return
      if (observed.length >= 24) { overflow = true; return }
      const status = response.status()
      const header = status === 429 ? response.headers()['retry-after'] ?? '' : ''
      const retrySeconds = /^(?:[1-9]|[1-5][0-9]|60)$/.test(header) ? Number(header) : null
      const row: Diagnostic = { route: endpoint[0], status, retrySeconds, projection: null }
      observed.push(row)
      if (endpoint[0] === 'detail' && status === 200) {
        projections.push((async () => {
          try {
            const data: unknown = await response.json()
            if (data === null || typeof data !== 'object' || Array.isArray(data)) return
            const value = data as Record<string, unknown>
            let summary = false
            try { parseContestSummary(value); summary = true } catch { /* boolean only */ }
            row.projection = { summary, slug: value.slug === contestSlug,
              serverTime: isUtcInstant(value.serverTime), problems: Array.isArray(value.problems) }
          } catch { /* unreadable response remains null; never print payload or exception */ }
        })())
      }
    }
    page1.on('response', capture)
    let selectorReady = false
    try {
      const pending = expected.map(([, path]) => page1.waitForResponse(response =>
        match(response)?.[1] === path, { timeout: 15000 }).catch(() => null))
      await page1.reload()
      await Promise.all(pending)
      selectorReady = await expect(page1.locator('select').first())
        .toHaveValue('cpp').then(() => true, () => false)
    } finally {
      page1.off('response', capture)
    }
    await Promise.all(projections)
    for (const [route] of expected) {
      if (!observed.some(row => row.route === route))
        observed.push({ route, status: null, retrySeconds: null, projection: null })
    }
    expect(overflow, 'Reload exceeded bounded observed response count').toBe(false)
    const detailError = await page1.getByText('Contest details could not be verified. Try again.', { exact: true }).isVisible()
    const rateLimited = await page1.getByText('Contest details are temporarily rate limited. Try again when available.', { exact: true }).isVisible()
    const notFound = await page1.getByText('Contest not found.', { exact: true }).isVisible()
    const sealed = await page1.getByRole('heading', { name: 'Problems are Sealed', exact: true }).isVisible()
    const empty = await page1.getByText('No problems have been released for this contest.', { exact: true }).isVisible()
    const login = new URL(page1.url()).pathname === '/login'
    console.log(JSON.stringify({
      event: 'phase3.editor_reload', attempt, observed,
      selectorReady, detailError, rateLimited, notFound, sealed, empty, login,
    }))
    return { observed, selectorReady }
  }

  let reloaded = await observedEditorReload(1)
  const throttled = reloaded.observed.filter(row => row.status === 429)
  if (throttled.length > 0) {
    expect(reloaded.observed.every(row => row.status === 200 || row.status === 429 || row.status === null),
      'Reload has non-throttle auth/detail error; do not retry').toBe(true)
    expect(throttled.every(row => row.retrySeconds !== null),
      'Reload HTTP 429 requires explicit bounded Retry-After').toBe(true)
    const seconds = Math.max(...throttled.map(row => row.retrySeconds!))
    console.log(JSON.stringify({ event: 'phase3.editor_reload_throttled', seconds }))
    await page1.waitForTimeout(seconds * 1000 + 250)
    // Reload once through the normal browser bootstrap; no auth or CSRF bypass.
    reloaded = await observedEditorReload(2)
  }
  expect(reloaded.observed.every(row => row.status === 200),
    'Reload must return successful CSRF/session/contest detail reads; see status-only diagnostic').toBe(true)
  expect(reloaded.selectorReady,
    'Reload editor missing or not initialized despite reads; see bounded UI diagnostic').toBe(true)
  await expect(page1.locator('select').first()).toHaveValue('cpp')
  await page1.locator('select').first().selectOption('python')
  await expect(codeArea1).toHaveValue('a,b=map(int,input().split());print(a+b) # saved draft')
  await expect(page1.locator('select').first().locator('option')).toHaveCount(2)

  // =========================================================================
  // 4. Competitors submit real code (exercising AC, WA)
  // =========================================================================

  // Competitor 1: Submits correct solution -> ACCEPTED
  const comp1SubRes = await pacedContestAction(page1, 'submit', comp1User.id)
  const comp1SubData = (await comp1SubRes.json()) as { id: string }
  await waitForJudge(comp1SubData.id, 'ACCEPTED')
  await expect(page1.getByText('ACCEPTED').first()).toBeVisible({ timeout: 15000 })

  // Competitor 2: Submits incorrect solution -> WRONG_ANSWER
  await page2.getByRole('button', { name: /Problems/i }).click()
  const langSelect2 = page2.locator('select').first()
  await langSelect2.selectOption('python')
  const codeArea2 = page2.locator('textarea').first()
  await codeArea2.fill('print(0)')

  const comp2SubRes1 = await pacedContestAction(page2, 'submit', comp2User.id)
  const comp2SubData1 = (await comp2SubRes1.json()) as { id: string }
  await waitForJudge(comp2SubData1.id, 'WRONG_ANSWER')
  await expect(page2.getByText('WRONG_ANSWER').first()).toBeVisible({ timeout: 15000 })

  // Competitor 2 fixes code and submits correct solution -> ACCEPTED (attempt 2)
  await codeArea2.fill('a,b=map(int,input().split());print(a+b)')
  const comp2SubRes2 = await pacedContestAction(page2, 'submit', comp2User.id)
  const comp2SubData2 = (await comp2SubRes2.json()) as { id: string }
  await waitForJudge(comp2SubData2.id, 'ACCEPTED')
  await expect(page2.getByText('ACCEPTED').first()).toBeVisible({ timeout: 15000 })

  // Competitor 3: Submits incorrect solution -> WRONG_ANSWER (unsolved)
  await page3.getByRole('button', { name: /Problems/i }).click()
  const langSelect3 = page3.locator('select').first()
  await langSelect3.selectOption('python')
  const codeArea3 = page3.locator('textarea').first()
  await codeArea3.fill('print(99)')

  const comp3SubRes = await pacedContestAction(page3, 'submit', comp3User.id)
  const comp3SubData = (await comp3SubRes.json()) as { id: string }
  await waitForJudge(comp3SubData.id, 'WRONG_ANSWER')
  await expect(page3.getByText('WRONG_ANSWER').first()).toBeVisible({ timeout: 15000 })

  // Assert the actual public server response before checking rendered rows.
  async function readPublicStandings(page: Page, action: 'open' | 'refresh') {
    const click = async (refresh: boolean) => {
      const button = page.getByRole('button', {
        name: refresh ? 'Refresh Standings' : 'Standings', exact: true,
      })
      await expect(button).toBeEnabled({timeout:20000})
      const [response] = await Promise.all([
        page.waitForResponse(r => {
          const url = new URL(r.url())
          return url.origin === 'http://localhost:5000' &&
            url.pathname === `/api/contests/${contestSlug}/leaderboard` && r.request().method() === 'GET'
        }, {timeout:20000}),
        button.click(),
      ])
      return response
    }
    let response = await click(action === 'refresh')
    if (response.status() === 429) {
      const code = await safeErrorCode(response)
      const retryAfter = response.headers()['retry-after'] ?? ''
      expect(['JUDGE_CAPACITY','ACCOUNT_LOCKED'].includes(code)).toBe(false)
      expect(/^(?:[1-9]|[1-5][0-9]|60)$/.test(retryAfter), 'Standings 429 requires bounded Retry-After').toBe(true)
      console.log(JSON.stringify({event:'phase3.standings_throttled',retryAfter:Number(retryAfter),code}))
      await page.waitForTimeout(Number(retryAfter)*1000 + 250)
      response = await click(true)
    }
    expect(response.status(), `Standings GET status ${response.status()}`).toBe(200)
    const data = await response.json() as {
      contest:{slug:string}; isFrozen:boolean; entries:Array<{
        userId:string; rank:number; score:number; penalty:number;
        problemResults:Record<string,{solved:boolean;attempts:number;isPending:boolean;solveTimeMinutes:number|null}>
      }>
    }
    expect(data.contest.slug).toBe(contestSlug)
    expect(Array.isArray(data.entries)).toBe(true)
    expect(data.entries.length).toBeLessThanOrEqual(100)
    console.log(JSON.stringify({event:'phase3.standings_read',status:response.status(),rows:data.entries.length,frozen:data.isFrozen}))
    return data
  }

  // =========================================================================
  // 5. Standings table updates live with ICPC scoring (+penalty)
  // =========================================================================
  const initialBoard = await readPublicStandings(page1, 'open')
  expect(initialBoard.isFrozen).toBe(false)
  for (const [userId,rank,solved,attempts] of [[comp1User.id,1,true,1],[comp2User.id,2,true,2],[comp3User.id,3,false,1]] as const) {
    const row = initialBoard.entries.find(entry => entry.userId === userId)
    expect(row).toMatchObject({rank,problemResults:{A:{solved,attempts,isPending:false}}})
    expect(typeof row?.penalty).toBe('number')
  }
  await expect(page1.getByText('Competitor').first()).toBeVisible()
  await expect(page1.getByText('Penalty').first()).toBeVisible()

  // Wait for competitor rows to render in standings table
  await expect(page1.getByText(`Competitor One ${fixture}`).first()).toBeVisible()
  await expect(page1.getByText(`Competitor Two ${fixture}`).first()).toBeVisible()
  await expect(page1.getByText(`Competitor Three ${fixture}`).first()).toBeVisible()

  // Competitor 1 has rank 1 (🥇 1) with clean solve (+0 / +)
  await expect(page1.getByText('🥇 1').first()).toBeVisible()

  // Competitor 2 has rank 2 (🥈 2) with 1 prior penalty attempt (+1)
  await expect(page1.getByText('🥈 2').first()).toBeVisible()
  await expect(page1.getByText('+1').first()).toBeVisible()

  // Competitor 3 has rank 3 (🥉 3) with unsolved attempt (-1)
  await expect(page1.getByText('🥉 3').first()).toBeVisible()
  await expect(page1.getByText('-1').first()).toBeVisible()

  // =========================================================================
  // 6. Scoreboard freeze activates, unverified/frozen submissions shown
  // =========================================================================
  // Activate freeze in database
  await prisma.contest.update({
    where: { slug: contestSlug },
    data: { freezeAt: new Date() },
  })

  // Competitor 3 submits correct code during freeze window
  await page3.getByRole('button', { name: /Problems/i }).click()
  await codeArea3.fill('a,b=map(int,input().split());print(a+b)')
  const comp3FreezeSubRes = await pacedContestAction(page3, 'submit', comp3User.id)
  const comp3FreezeData = (await comp3FreezeSubRes.json()) as { id: string }
  await waitForJudge(comp3FreezeData.id, 'ACCEPTED')

  // Competitor 1 refreshes standings during freeze
  const frozenBoard = await readPublicStandings(page1,'refresh')
  expect(frozenBoard.isFrozen).toBe(true)
  expect(frozenBoard.entries.find(entry => entry.userId === comp3User.id)).toMatchObject({
    score:0,penalty:0,problemResults:{A:{solved:false,attempts:1,isPending:true,solveTimeMinutes:null}},
  })
  await expect(page1.getByText(/Scoreboard is frozen/i)).toBeVisible()

  // Competitor 3 shows pending frozen badge (?) on problem A
  await expect(page1.getByText(/\?/).first()).toBeVisible()

  // =========================================================================
  // 7. Admin finalizes contest, unfreezes board
  // =========================================================================
  // End contest in database to satisfy finalization boundary
  await prisma.contest.update({
    where: { slug: contestSlug },
    data: { status: 'ENDED', endTime: new Date(Date.now() - 1000) },
  })

  // Admin navigates to contest details in admin panel and finalizes
  await adminPage.goto('http://localhost:3001/admin/contests')
  await selectStaffContest(adminPage)

  adminPage.on('dialog', dialog => dialog.accept())
  const finalizePromise = adminPage.waitForResponse(
    r => r.url().includes('/finalize') && r.request().method() === 'POST'
  )
  await adminPage.getByRole('button', { name: 'Finalize Contest & Compute Ratings' }).click()
  const finalizeRes = await finalizePromise
  expect(finalizeRes.status()).toBe(200)
  await expect(adminPage.getByText(/Contest finalized successfully!/i)).toBeVisible({
    timeout: 180000,
  })

  // Competitor 1 refreshes standings: board is unfrozen, freeze banner removed
  const finalBoard = await readPublicStandings(page1,'refresh')
  expect(finalBoard.isFrozen).toBe(false)
  expect(finalBoard.entries.find(entry => entry.userId === comp3User.id)?.problemResults.A).toMatchObject({solved:true,isPending:false})
  await expect(page1.getByText(/Scoreboard is frozen/i)).not.toBeVisible()

  // =========================================================================
  // 8. Ratings are updated, competitors view updated ratings and leaderboard
  // =========================================================================
  // Competitor 1 views profile
  await page1.goto('http://localhost:3000/profile')
  await expect(page1.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(page1.getByText('Rating').first()).toBeVisible()
  await expect(page1.getByText('Contests').first()).toBeVisible()

  // Competitor 1 visits global leaderboard
  await page1.goto('http://localhost:3000/leaderboard')
  await expect(page1.getByText('Global Competition Rankings')).toBeVisible()
  await expect(page1.getByText(`Competitor One ${fixture}`).first()).toBeVisible()

  // Security check: competitor cannot access staff admin portal
  await page1.goto('http://localhost:3001/admin/contests')
  await expect(page1).toHaveURL(/forbidden|login/)

  // =========================================================================
  // 9. Competitor files dispute, admin reviews dispute, rejudges submission, standings and ratings recalculate
  // =========================================================================
  // Competitor 3 opens contest page and files dispute
  await page3.goto(`http://localhost:3000/contests/${contestSlug}`)
  await page3.getByRole('button', { name: 'File Contest Dispute' }).click()
  await expect(page3.getByText('File Contest Dispute').first()).toBeVisible()

  await page3
    .getByPlaceholder('Explain the discrepancy or test case issue...')
    .fill('Test case output format had trailing whitespace discrepancy.')
  const disputePromise = page3.waitForResponse(
    r => r.url().includes('/disputes') && r.request().method() === 'POST'
  )
  await page3.getByRole('button', { name: 'Submit Dispute' }).click()
  const disputeRes = await disputePromise
  expect(disputeRes.status()).toBe(200)
  await expect(page3.getByText(/Contest dispute filed successfully!/i)).toBeVisible()

  // Admin reviews dispute on admin contests page
  await adminPage.goto('http://localhost:3001/admin/contests')
  await selectStaffContest(adminPage)

  // Open dispute resolution form
  await expect(adminPage.getByText('Contest Disputes').first()).toBeVisible()
  await adminPage.getByText('Problem A', { exact: true }).last().click()

  await adminPage
    .getByPlaceholder('Resolution details and explanation...')
    .fill('Dispute accepted. Submissions rejudged with corrected whitespace policy.')
  const resolvePromise = adminPage.waitForResponse(
    r => r.url().includes('/resolve') && r.request().method() === 'POST'
  )
  await adminPage.getByRole('button', { name: 'Submit Resolution' }).click()
  const resolveRes = await resolvePromise
  expect(resolveRes.status()).toBe(200)
  await expect(adminPage.getByText(/Dispute marked as/i)).toBeVisible()

  // Admin initiates rejudge of competitor 3's initial submission
  await adminPage
    .getByPlaceholder('e.g. 550e8400-e29b-41d4-a716-446655440000')
    .fill(comp3SubData.id)
  await adminPage
    .getByPlaceholder('Fixed test case 4 time limit / memory limits')
    .fill('Rejudge after whitespace dispute resolution')

  const rejudgePromise = adminPage.waitForResponse(
    r => r.url().includes('/rejudge') && r.request().method() === 'POST'
  )
  await adminPage.getByRole('button', { name: 'Rejudge Submission' }).click()
  const rejudgeRes = await rejudgePromise
  expect(rejudgeRes.status()).toBe(200)
  await expect(
    adminPage.getByText(/rejudge completed and dependent standings updated./i)
  ).toBeVisible({ timeout: 180000 })

  // A real worker re-evaluates the immutable original source. It remains WA;
  // a rejudge cannot silently change source or manufacture a corrected verdict.
  const rejudgedSub = await prisma.contestSubmission.findFirstOrThrow({
    where: {
      contestId: (await prisma.contest.findUniqueOrThrow({ where: { slug: contestSlug } })).id,
      userId: comp3User.id,
      generation: 2,
    },
  })
  await waitForJudge(rejudgedSub.id, 'WRONG_ANSWER')

  // Admin executes chronological replay to recalculate ratings & standings
  const replayPromise = adminPage.waitForResponse(
    r => r.url().includes('/replay') && r.request().method() === 'POST'
  )
  await adminPage.getByRole('button', { name: 'Replay All Dependent Contests' }).click()
  const replayRes = await replayPromise
  expect(replayRes.status()).toBe(200)
  await expect(adminPage.getByText(/Replay completed across/i)).toBeVisible({ timeout: 180000 })

  // Confirm generation 2 authoritative ledgers were written
  const contestRecord = await prisma.contest.findUniqueOrThrow({ where: { slug: contestSlug } })
  const gen2Ledgers = await prisma.contestRatingLedger.findMany({
    where: { contestId: contestRecord.id, generation: 2 },
  })
  expect(gen2Ledgers.length).toBe(3)
  const sumGen2Deltas = gen2Ledgers.reduce((sum, l) => sum + l.delta, 0)
  expect(sumGen2Deltas).toBe(0)
})
