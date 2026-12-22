/* eslint-disable no-console -- Emit fixed synthetic fixture milestones and bounded throttle status only. */
import { expect, test, type Page, type Request, type Response } from '@playwright/test'
import { prisma, type Prisma } from '../../packages/db/src/index'

const apiOrigin = 'http://localhost:5000'
const mailOrigin = 'http://127.0.0.1:8025'
const reviewerPassword = process.env.SEED_REVIEWER_PASSWORD
const diagnosticPages = new WeakSet<Page>()
const milestone = (stage: string) => console.log(JSON.stringify({ event: 'phase1.fixture_stage', stage }))

function observeFixtureThrottle(page: Page) {
  if (diagnosticPages.has(page)) return
  diagnosticPages.add(page)
  page.on('console', message => {
    // Only the helper's exact fixed marker and bounded numeric window are
    // forwarded; never include arbitrary page messages, URLs or payloads.
    const match = /^CF_PHASE1_RATE_WAIT:(\d+(?:\.\d+)?):(retry-after|fallback-window)$/.exec(message.text())
    if (!match) return
    const seconds = Number(match[1])
    if (Number.isFinite(seconds) && seconds >= 1 && seconds <= 60)
      console.log(JSON.stringify({ event: 'phase1.fixture_throttle', status: 429, seconds, source: match[2] }))
  })
}

async function browserApi(page: Page, method: string, path: string, body?: unknown) {
  observeFixtureThrottle(page)
  return page.evaluate(
    async ({ method, path, body, apiOrigin }) => {
      async function pacedFetch(url: string, init: RequestInit) {
        let response = await fetch(url, init)
        if (response.status === 429) {
          // CORS may hide Retry-After; the configured global window is one minute.
          const retryAfter = response.headers.get('Retry-After')
          const waitSeconds = Number(retryAfter ?? 60)
          if (!Number.isFinite(waitSeconds) || waitSeconds > 60) {
            throw new Error('Rate-limit wait exceeds this test helper budget')
          }
          const seconds = Math.max(1, waitSeconds)
          console.info(`CF_PHASE1_RATE_WAIT:${seconds}:${retryAfter === null ? 'fallback-window' : 'retry-after'}`)
          await new Promise(resolve => setTimeout(resolve, seconds * 1000))
          response = await fetch(url, init)
        }
        return response
      }
      const headers: Record<string, string> = {}
      if (body !== undefined) headers['Content-Type'] = 'application/json'
      if (!['GET', 'HEAD'].includes(method)) {
        const browserState = window as Window & { codeforgeTestCsrf?: Promise<string> }
        browserState.codeforgeTestCsrf ??= pacedFetch(`${apiOrigin}/api/auth/csrf`, {
          credentials: 'include',
        }).then(async response => {
          if (!response.ok) throw new Error(`CSRF bootstrap failed: ${response.status}`)
          return ((await response.json()) as { csrfToken: string }).csrfToken
        })
        headers['X-CSRF-Token'] = await browserState.codeforgeTestCsrf
      }
      const response = await pacedFetch(`${apiOrigin}/api${path}`, {
        method,
        credentials: 'include',
        headers,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })
      return {
        status: response.status,
        body: (await response.json()) as {
          questions: { questionId: string; type: string }[]
          attemptId: string
        },
      }
    },
    { method, path, body, apiOrigin }
  )
}

async function registerAndLogin(page: Page, email: string, username: string, password: string) {
  await page.goto('/register')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Username').fill(username)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByLabel('Confirm Password').fill(password)
  await page.getByRole('button', { name: 'Create Account' }).click()
  await expect(page).toHaveURL(/check-inbox/)
  expect((await browserApi(page, 'POST', '/auth/verification/resend', { email })).status).toBe(200)
  let body = ''
  await expect
    .poll(async () => {
      const response = await page.request.get(
        `${mailOrigin}/messages?to=${encodeURIComponent(email)}`
      )
      const messages = (await response.json()) as { body: string }[]
      body = messages.at(-1)?.body ?? ''
      return messages.length
    })
    .toBeGreaterThan(1)
  const link = body.match(/http:\/\/localhost:3000\/auth\/verify#token=[^\s]+/)?.[0]
  expect(link).toBeTruthy()
  const verification = page.waitForResponse(
    response =>
      response.url().endsWith('/api/auth/verify-email') && response.request().method() === 'POST'
  )
  await page.goto(link!)
  const verificationResponse = await verification
  const verificationBody = (await verificationResponse.json()) as { error?: { code: string } }
  expect(
    verificationResponse.status(),
    verificationBody.error?.code ?? 'Verification must succeed'
  ).toBe(200)
  await expect(page.getByRole('heading', { name: 'Email verified' })).toBeVisible()
  expect(
    (
      await browserApi(page, 'POST', '/auth/verify-email', {
        token: new URLSearchParams(new URL(link!).hash.slice(1)).get('token'),
      })
    ).status
  ).toBe(400)
  await page.goto('/login')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign In' }).click()
  await expect(page).toHaveURL(/aptitude/)
}

test('review, mail, candidate resume, isolated score, withdrawal and access rules', async ({
  page,
  browser,
  request,
}) => {
  // Several independent fixture requests already respect a bounded 60s rate
  // window; allow those waits without altering per-action or production limits.
  test.setTimeout(360_000)
  milestone('begin')
  if (!reviewerPassword) throw new Error('SEED_REVIEWER_PASSWORD is required')
  await request.delete(`${mailOrigin}/messages`)
  const reviewer = await browser.newContext()
  const reviewerPage = await reviewer.newPage()
  const original = await prisma.quizQuestion.findUniqueOrThrow({
    where: { id: '018f8148-2201-7630-9da3-055be4d71851' },
  })
  try {
    await reviewerPage.setViewportSize({ width: 390, height: 844 })
    await reviewerPage.goto('http://localhost:3001/login')
    await reviewerPage.getByLabel('Email').fill('pilot-reviewer@codeforge.test')
    await reviewerPage.getByLabel('Password').fill(reviewerPassword!)
    const reviewerLogin = reviewerPage.waitForResponse(
      response =>
        response.url().endsWith('/api/auth/login') && response.request().method() === 'POST'
    )
    await reviewerPage.getByRole('button', { name: 'Sign in' }).click()
    const reviewerLoginResponse = await reviewerLogin
    const reviewerLoginBody = (await reviewerLoginResponse.json()) as { error?: { code: string } }
    expect(
      reviewerLoginResponse.status(),
      reviewerLoginBody.error?.code ?? 'Reviewer login must succeed'
    ).toBe(200)
    expect((await browserApi(reviewerPage, 'GET', '/auth/me')).status).toBe(200)
    await expect(reviewerPage.getByRole('heading', { name: 'Quiz review' })).toBeVisible()
    expect(
      await reviewerPage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
    ).toBe(true)
    await reviewerPage
      .getByLabel('License or original-work basis')
      .fill('Original CodeForge pilot content')
    await reviewerPage.getByLabel(/I checked the answers/).check()
    await reviewerPage.getByRole('button', { name: 'Publish reviewed test' }).focus()
    await reviewerPage.keyboard.press('Enter')
    await expect(reviewerPage.getByText(/published\. The audit log/)).toBeVisible()
    milestone('reviewer-published')

    const suffix = Date.now().toString(36)
    const password = `PilotPass${suffix}1!`
    await registerAndLogin(
      page,
      `candidate-${suffix}@codeforge.test`,
      `candidate_${suffix}`,
      password
    )
    const disallowedOrigin = await request.get(`${apiOrigin}/api/quiz/tests`, {
      headers: { Origin: 'https://untrusted.example' },
    })
    expect(disallowedOrigin.headers()['access-control-allow-origin']).toBeUndefined()
    expect((await browserApi(page, 'GET', '/quiz/review/tests')).status).toBe(403)
    expect(
      (
        await browserApi(page, 'POST', '/quiz/review/tests/reasoning-demo/withdraw', {
          reason: 'Candidate must not withdraw tests',
        })
      ).status
    ).toBe(403)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/aptitude/reasoning-demo')
    await expect(page.getByRole('heading', { name: 'Reasoning fundamentals' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Start test' })).toBeVisible()
    await page.getByRole('button', { name: 'Start test' }).focus()
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/\/aptitude\/attempts\/[^/]+$/)
    const attemptId = page.url().split('/').at(-1)!
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
    ).toBe(true)

    const publicState = await browserApi(page, 'GET', `/quiz/attempts/${attemptId}`)
    expect(publicState.status).toBe(200)
    expect(JSON.stringify(publicState.body)).not.toMatch(
      /correctIds|"correct"|explanation|scoringPolicy/
    )
    const firstQuestion = publicState.body.questions.find(
      (q: { type: string }) => q.type === 'MCQ_SINGLE'
    )
    expect(firstQuestion).toBeTruthy()
    const firstId = firstQuestion!.questionId
    const saved = page.waitForResponse(
      response =>
        response.url().endsWith(`/quiz/attempts/${attemptId}/answer`) && response.status() === 200
    )
    await page.getByRole('radio', { name: '250 km' }).check()
    await saved
    await page.reload()
    await expect(page.getByRole('radio', { name: '250 km' })).toBeChecked()
    await expect(page.getByText(/Server time at last sync/)).toBeVisible()
    const savedTwo = page.waitForResponse(
      response =>
        response.url().endsWith(`/quiz/attempts/${attemptId}/answer`) && response.status() === 200
    )
    await page.getByRole('radio', { name: 'False' }).check()
    await savedTwo

    // A later bank edit cannot change what this attempt displays or how it scores.
    await prisma.quizQuestion.update({
      where: { id: firstId },
      data: {
        stemMd: 'Changed after start',
        payload: {
          options: [
            { id: 'a', text: '200 km' },
            { id: 'b', text: '250 km' },
          ],
          correctIds: ['a'],
        },
      },
    })
    await page.reload()
    await expect(page.getByText(/A train travels 150 km/)).toBeVisible()
    await page.getByRole('button', { name: 'Submit test' }).click()
    await expect(page).toHaveURL(new RegExp(`/aptitude/attempts/${attemptId}/result`))
    await expect(page.getByText('Score: 2 / 2')).toBeVisible()
    const duplicateSubmits = await Promise.all(
      Array.from({ length: 3 }, () =>
        browserApi(page, 'POST', `/quiz/attempts/${attemptId}/submit`)
      )
    )
    expect(duplicateSubmits.map(response => response.status)).toEqual([200, 200, 200])
    expect(
      (await prisma.quizAttempt.findUniqueOrThrow({ where: { id: attemptId } })).rawScore
    ).toBe(2)

    milestone('candidate-journey-complete')
    const other = await browser.newContext()
    const otherPage = await other.newPage()
    try {
      await registerAndLogin(
        otherPage,
        `other-${suffix}@codeforge.test`,
        `other_${suffix}`,
        password
      )
      const forbidden = await browserApi(otherPage, 'GET', `/quiz/attempts/${attemptId}/result`)
      expect(forbidden.status).toBe(404)
      expect(
        (
          await browserApi(otherPage, 'PUT', `/quiz/attempts/${attemptId}/answer`, {
            questionId: '018f8148-2201-7630-9da3-055be4d71852',
            answer: { value: false },
          })
        ).status
      ).toBe(404)
      expect(
        (await browserApi(otherPage, 'POST', `/quiz/attempts/${attemptId}/submit`)).status
      ).toBe(404)
      const starts = await Promise.all(
        Array.from({ length: 6 }, () =>
          browserApi(otherPage, 'POST', '/quiz/tests/reasoning-demo/start')
        )
      )
      expect(starts.map(response => response.status)).toEqual([200, 200, 200, 200, 200, 200])
      expect(new Set(starts.map(response => response.body.attemptId)).size).toBe(1)
      const secondId = starts[0]!.body.attemptId as string
      const secondAttempt = await prisma.quizAttempt.findUniqueOrThrow({ where: { id: secondId } })
      expect(
        await prisma.quizAttempt.count({
          where: {
            testId: secondAttempt.testId,
            userId: secondAttempt.userId,
            submittedAt: null,
          },
        })
      ).toBe(1)
      const otherRead = await browserApi(otherPage, 'GET', `/quiz/attempts/${attemptId}`)
      expect(otherRead.status).toBe(404)
      const race = await Promise.all([
        browserApi(otherPage, 'PUT', `/quiz/attempts/${secondId}/answer`, {
          questionId: '018f8148-2201-7630-9da3-055be4d71852',
          answer: { value: false },
        }),
        browserApi(otherPage, 'POST', `/quiz/attempts/${secondId}/submit`),
      ])
      expect([200, 409]).toContain(race[0]!.status)
      expect(race[1]!.status).toBe(200)
      const raceResult = await browserApi(otherPage, 'GET', `/quiz/attempts/${secondId}/result`)
      expect(raceResult.status).toBe(200)
      const response = await prisma.quizResponse.findFirst({
        where: { attemptId: secondId, questionId: '018f8148-2201-7630-9da3-055be4d71852' },
      })
      expect(
        (await prisma.quizAttempt.findUniqueOrThrow({ where: { id: secondId } })).rawScore
      ).toBe(response?.pointsAwarded ?? 0)
      expect(
        (await browserApi(otherPage, 'POST', `/quiz/attempts/${secondId}/submit`)).status
      ).toBe(200)
    } finally {
      await other.close()
    }

    milestone('isolated-candidate-complete')
    const expired = await browser.newContext()
    const expiredPage = await expired.newPage()
    try {
      const expiredEmail = `expired-${suffix}@codeforge.test`
      milestone('expired-candidate-register-begin')
      await registerAndLogin(expiredPage, expiredEmail, `expired_${suffix}`, password)
      milestone('expired-candidate-login-complete')
      const started = await browserApi(expiredPage, 'POST', '/quiz/tests/reasoning-demo/start')
      expect(started.status).toBe(200)
      const expiredId = started.body.attemptId
      await prisma.quizAttempt.update({
        where: { id: expiredId },
        data: {
          startedAt: new Date(Date.now() - 11 * 60_000),
          deadlineAt: new Date(Date.now() - 60_000),
        },
      })
      expect(
        (
          await browserApi(expiredPage, 'PUT', `/quiz/attempts/${expiredId}/answer`, {
            questionId: '018f8148-2201-7630-9da3-055be4d71852',
            answer: { value: false },
          })
        ).status
      ).toBe(409)
      expect(
        (await browserApi(expiredPage, 'GET', `/quiz/attempts/${expiredId}/result`)).status
      ).toBe(200)
      expect(
        (await prisma.quizAttempt.findUniqueOrThrow({ where: { id: expiredId } })).rawScore
      ).toBe(0)
      expect(
        await prisma.auditLog.count({
          where: {
            target: `quizAttempt:${expiredId}`,
            action: 'quiz.attempt.timeout',
          },
        })
      ).toBe(1)
      expect(
        (
          await browserApi(expiredPage, 'POST', '/auth/password-reset/request', {
            email: expiredEmail,
          })
        ).status
      ).toBe(200)
      milestone('timeout-and-reset-request-complete')
      let resetBody = ''
      await expect
        .poll(async () => {
          const response = await request.get(
            `${mailOrigin}/messages?to=${encodeURIComponent(expiredEmail)}`
          )
          const messages = (await response.json()) as { subject: string; body: string }[]
          resetBody =
            messages.find(message => message.subject.includes('password reset'))?.body ?? ''
          return resetBody.length
        })
        .toBeGreaterThan(0)
      const resetToken = resetBody.match(/\/auth\/reset#token=([^\s]+)/)?.[1]
      expect(resetToken).toBeTruthy()
      const replacementPassword = `Replacement${suffix}2!`
      expect(
        (
          await browserApi(expiredPage, 'POST', '/auth/password-reset/confirm', {
            token: resetToken,
            password: replacementPassword,
          })
        ).status
      ).toBe(200)
      expect(
        (
          await browserApi(expiredPage, 'POST', '/auth/password-reset/confirm', {
            token: resetToken,
            password: replacementPassword,
          })
        ).status
      ).toBe(400)
      expect((await browserApi(expiredPage, 'GET', '/auth/me')).status).toBe(401)
      milestone('reset-confirmed-replay-denied-old-session-revoked')
      milestone('replacement-login-begin')
      let lastCsrfStatus: number | null = null
      let lastLoginStatus: number | null = null
      let lastMeStatus: number | null = null
      const meResponses: Response[] = []
      let loginRequestObserved = false
      const observeReplacementRequest = (request: Request) => {
        const url = new URL(request.url())
        if (url.origin === apiOrigin && url.pathname === '/api/auth/login' && request.method() === 'POST')
          loginRequestObserved = true
      }
      const observeReplacementAuth = (response: Response) => {
        const url = new URL(response.url())
        const method = response.request().method()
        if (url.origin !== apiOrigin) return
        if (url.pathname === '/api/auth/csrf' && method === 'GET') lastCsrfStatus = response.status()
        else if (url.pathname === '/api/auth/login' && method === 'POST') lastLoginStatus = response.status()
        else if (url.pathname === '/api/auth/me' && method === 'GET') {
          lastMeStatus = response.status()
          if (meResponses.length < 8) meResponses.push(response)
        }
        else return
        console.log(JSON.stringify({event:'phase1.replacement_auth_response',method,path:url.pathname,status:response.status()}))
      }
      const safeAuthCode = async (response: Response) => {
        let body: unknown
        try { body = await response.json() } catch { return 'HTTP_' + response.status() }
        if (!body || typeof body !== 'object' || !('error' in body) ||
            !body.error || typeof body.error !== 'object' || !('code' in body.error) ||
            typeof body.error.code !== 'string' || !/^[A-Z][A-Z0-9_]{0,63}$/.test(body.error.code))
          return 'HTTP_' + response.status()
        return body.error.code
      }
      expiredPage.on('response', observeReplacementAuth)
      expiredPage.on('request', observeReplacementRequest)
      try {
        const navigateAndObserveBootstrap = async () => {
          lastCsrfStatus = lastLoginStatus = lastMeStatus = null
          meResponses.length = 0
          loginRequestObserved = false
          const [csrfResponse,navigation] = await Promise.all([
            expiredPage.waitForResponse(response => {
              const url = new URL(response.url())
              return url.origin === apiOrigin && url.pathname === '/api/auth/csrf' &&
                response.request().method() === 'GET'
            }, {timeout:20_000}),
            expiredPage.goto('/login',{waitUntil:'domcontentloaded',timeout:20_000}),
          ])
          expect(navigation?.status()).toBe(200)
          // Inspect only a boolean derived from actual document HTML; never
          // print document content or auth payloads in assertion failures.
          const html = await navigation!.text()
          expect(/<fieldset\b[^>]*\bdisabled(?:=""|="disabled"|\s|>)/i.test(html),
            'Actual SSR login fieldset must be disabled before hydration').toBe(true)
          console.log(JSON.stringify({event:'phase1.replacement_login_page_loaded',status:200,ssrDisabled:true,csrf:csrfResponse.status()}))
          return csrfResponse
        }
        let bootstrap = await navigateAndObserveBootstrap()
        let recoveredBootstrap = false
        if (bootstrap.status() === 429) {
          const code = await safeAuthCode(bootstrap)
          const retryAfter = bootstrap.headers()['retry-after'] ?? ''
          expect(code,'CSRF GET must not retry account lock').not.toBe('ACCOUNT_LOCKED')
          expect(/^(?:[1-9]|[1-5][0-9]|60)$/.test(retryAfter),
            `CSRF GET 429 (${code}) requires explicit bounded Retry-After`).toBe(true)
          await expect(expiredPage.getByText('Secure sign-in is temporarily unavailable.',{exact:false})).toBeVisible({timeout:20_000})
          await expect(expiredPage.getByRole('button',{name:'Sign In',exact:true})).toBeDisabled()
          expect(loginRequestObserved,'No credential POST before successful bootstrap').toBe(false)
          console.log(JSON.stringify({event:'phase1.replacement_csrf_throttle',status:429,seconds:Number(retryAfter)}))
          await expiredPage.waitForTimeout(Number(retryAfter)*1000+250)
          recoveredBootstrap = true
          bootstrap = await navigateAndObserveBootstrap()
        }
        expect(bootstrap.status(),'Fresh actual bootstrap CSRF GET must succeed').toBe(200)
        // Form readiness depends on hydration, successful CSRF bootstrap and
        // completion of /auth/me. Never fill or submit server-rendered controls.
        const signIn = expiredPage.getByRole('button',{name:'Sign In',exact:true})
        await expect(signIn).toBeEnabled({timeout:20_000})
        expect(meResponses.length,'One real session GET per mounted bootstrap').toBe(1)
        const observedSession = meResponses[0]!
        if (observedSession.status() === 429 && !recoveredBootstrap) {
          const code = await safeAuthCode(observedSession)
          const retryAfter = observedSession.headers()['retry-after'] ?? ''
          expect(code,'Session GET must not retry account lock').not.toBe('ACCOUNT_LOCKED')
          expect(/^(?:[1-9]|[1-5][0-9]|60)$/.test(retryAfter),
            `Session GET 429 (${code}) requires explicit bounded Retry-After`).toBe(true)
          expect(loginRequestObserved,'No credential POST before verified revoked session').toBe(false)
          console.log(JSON.stringify({event:'phase1.replacement_session_throttle',status:429,seconds:Number(retryAfter)}))
          await expiredPage.waitForTimeout(Number(retryAfter)*1000+250)
          recoveredBootstrap = true
          bootstrap = await navigateAndObserveBootstrap()
          expect(bootstrap.status(),'Fresh actual bootstrap CSRF GET must succeed').toBe(200)
          await expect(signIn).toBeEnabled({timeout:20_000})
          expect(meResponses.length,'One real session GET after fresh bootstrap').toBe(1)
        }
        expect(lastMeStatus,'Revoked session must be logged out after bootstrap').toBe(401)
        expect(loginRequestObserved).toBe(false)
        milestone('replacement-login-ready')
        const submitReplacementLogin = async () => {
          await expect(signIn).toBeEnabled({timeout:20_000})
          await expiredPage.getByLabel('Email').fill(expiredEmail,{timeout:20_000})
          await expiredPage.getByLabel('Password').fill(replacementPassword,{timeout:20_000})
          lastLoginStatus = null
          loginRequestObserved = false
          milestone('replacement-login-ui-submit')
          try {
            const [response] = await Promise.all([
              expiredPage.waitForResponse(response => {
                const url = new URL(response.url())
                return url.origin === apiOrigin && url.pathname === '/api/auth/login' &&
                  response.request().method() === 'POST'
              },{timeout:20_000}),
              signIn.click({timeout:20_000}),
            ])
            return response
          } catch {
            throw new Error(`Replacement login failed to return an exact POST response within 20s (requestObserved=${loginRequestObserved}, CSRF=${lastCsrfStatus ?? 'none'}, login=${lastLoginStatus ?? 'none'}, me=${lastMeStatus ?? 'none'})`)
          }
        }
        let replacementLogin = await submitReplacementLogin()
        if (replacementLogin.status() === 429 && !recoveredBootstrap) {
          const code = await safeAuthCode(replacementLogin)
          const retryAfter = replacementLogin.headers()['retry-after'] ?? ''
          expect(code,'Replacement login must not retry an account lock').not.toBe('ACCOUNT_LOCKED')
          expect(/^(?:[1-9]|[1-5][0-9]|60)$/.test(retryAfter),
            `Login HTTP 429 (${code}) requires explicit bounded Retry-After`).toBe(true)
          console.log(JSON.stringify({event:'phase1.replacement_login_throttle',status:429,seconds:Number(retryAfter)}))
          await expiredPage.waitForTimeout(Number(retryAfter)*1000+250)
          replacementLogin = await submitReplacementLogin()
        }
        const loginCode = replacementLogin.status() === 200 ? 'OK' : await safeAuthCode(replacementLogin)
        console.log(JSON.stringify({event:'phase1.replacement_login_status',status:replacementLogin.status(),code:loginCode}))
        expect(replacementLogin.status(),`Replacement login response: ${loginCode}`).toBe(200)
        await expect(expiredPage).toHaveURL(/aptitude/)
      } finally {
        expiredPage.off('response', observeReplacementAuth)
        expiredPage.off('request', observeReplacementRequest)
      }
      milestone('replacement-login-navigation-complete')
      const refreshRace = await Promise.all([
        browserApi(expiredPage, 'POST', '/auth/refresh'),
        browserApi(expiredPage, 'POST', '/auth/refresh'),
      ])
      expect(refreshRace.some(response => response.status === 200)).toBe(true)
      expect(refreshRace.every(response => [200, 401].includes(response.status))).toBe(true)
      milestone('refresh-race-complete')
      const expiredAttempt = await prisma.quizAttempt.findUniqueOrThrow({
        where: { id: expiredId },
      })
      expect(
        await prisma.userSession.count({
          where: {
            userId: expiredAttempt.userId,
            revokedAt: null,
          },
        })
      ).toBe(1)
      expect((await browserApi(expiredPage, 'POST', '/auth/logout')).status).toBe(200)
      expect((await browserApi(expiredPage, 'GET', '/auth/me')).status).toBe(401)
      milestone('logout-revocation-complete')
    } finally {
      await expired.close()
    }

    milestone('expired-candidate-context-closed')
    await reviewerPage.reload()
    await reviewerPage
      .getByLabel('Withdrawal reason')
      .fill('Pilot review found the item requires correction.')
    await reviewerPage.getByRole('button', { name: 'Withdraw test' }).click()
    await expect(reviewerPage.getByText(/withdrawn\. Existing results/)).toBeVisible()
    expect((await browserApi(page, 'POST', '/quiz/tests/reasoning-demo/start')).status).toBe(404)
    expect((await browserApi(page, 'GET', `/quiz/attempts/${attemptId}/result`)).status).toBe(200)
    milestone('withdrawal-regression-complete')
  } finally {
    await prisma.quizQuestion.update({
      where: { id: original.id },
      data: { stemMd: original.stemMd, payload: original.payload as Prisma.InputJsonValue },
    })
    await reviewer.close()
  }
})
