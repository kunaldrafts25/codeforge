/**
 * Synthetic local browser regression. No live auth/DB, real student, judge,
 * external API, screenshots, artifact upload, or production traffic.
 */
import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'

const base = new URL('http://127.0.0.1:18920')
const api = new URL('http://127.0.0.1:18921/api')
const accountA = {
  id: '10000000-0000-4000-8000-000000000001', email: 'learner-a@example.invalid',
  username: 'fixture_learner_a', displayName: 'Fixture learner A', avatarUrl: null,
  role: 'USER', rating: 1500, maxRating: 1500, problemsSolved: 0, contestsCount: 0, emailVerified: true,
}
const accountB = { ...accountA, id: '10000000-0000-4000-8000-000000000002',
  email: 'learner-b@example.invalid', username: 'fixture_learner_b', displayName: 'Fixture learner B' }
const row = (id, language) => ({ id, language, state: 'TERMINAL', verdict: 'ACCEPTED', createdAt: '2026-01-01T12:00:00.000Z' })
const first = row('20000000-0000-4000-8000-000000000001', 'fixture-a-first')
const second = row('20000000-0000-4000-8000-000000000002', 'fixture-a-second')
const later = row('20000000-0000-4000-8000-000000000003', 'fixture-a-page-two')
const other = row('20000000-0000-4000-8000-000000000004', 'fixture-b-only')
const code = r => 'synthetic private source: ' + r.language
let account = accountA
let failSecondPage = true
function deferred() {
  let seen, release, done
  return {
    seen: new Promise(resolve => { seen = resolve }),
    release: new Promise(resolve => { release = resolve }),
    done: new Promise(resolve => { done = resolve }),
    markSeen: () => seen(), unblock: () => release(), markDone: () => done(),
  }
}
const pageGate = deferred()
let jobGate = deferred()
const gates = [pageGate, jobGate]
async function waitSignal(promise, label) {
  let timer
  try {
    return await Promise.race([promise, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('Synthetic fixture timed out: ' + label)), 15_000)
    })])
  } finally { clearTimeout(timer) }
}
const browser = await chromium.launch({ headless: true })
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
const page = await context.newPage()
const errors = []
page.on('pageerror', error => errors.push(error.message))

try {
  await context.route('**/*', async route => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.origin === base.origin && request.method() === 'GET') return route.continue()
    if (url.origin !== api.origin) return route.abort('blockedbyclient')
    const headers = {
      'access-control-allow-origin': base.origin,
      'access-control-allow-credentials': 'true',
      'access-control-allow-methods': 'GET, POST, OPTIONS',
      'access-control-allow-headers': 'content-type,x-csrf-token',
      'content-type': 'application/json',
    }
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    let data, status = 200, gate
    if (url.pathname === '/api/auth/logout' && request.method() === 'POST') {
      account = null; data = { ok: true }
    } else if (url.pathname === '/api/auth/login' && request.method() === 'POST') {
      const input = request.postDataJSON()
      assert.equal(input.email, accountB.email)
      assert.equal(input.password, 'synthetic-fixture-password')
      account = accountB; data = { ok: true }
    } else if (request.method() !== 'GET') return route.abort('blockedbyclient')
    else if (url.pathname === '/api/auth/csrf') data = { csrfToken: 'synthetic-local-only' }
    else if (url.pathname === '/api/auth/me') {
      data = account ? { user: account } : { message: 'Synthetic guest' }
      status = account ? 200 : 401
    } else if (url.pathname === '/api/quiz/tests') data = []
    else if (url.pathname === '/api/practice/history' && account) {
      const requestedPage = Number(url.searchParams.get('page'))
      if (account === accountB) data = { rows: [other], page: 1, total: 1, totalPages: 1 }
      else if (requestedPage === 1) data = { rows: [first, second], page: 1, total: 3, totalPages: 2 }
      else if (requestedPage === 2 && failSecondPage) {
        gate = pageGate; status = 503; data = { message: 'Synthetic unavailable page' }
      } else if (requestedPage === 2) data = { rows: [later], page: 2, total: 3, totalPages: 2 }
      else { status = 404; data = { message: 'Unexpected fixture page' } }
    } else if (url.pathname.startsWith('/api/practice/jobs/')) {
      const id = url.pathname.split('/').at(-1)
      const selected = (account === accountA ? [first, second, later] : account === accountB ? [other] : []).find(r => r.id === id)
      if (!selected) { status = 404; data = { message: 'Fixture job not found' } }
      else {
        data = { ...selected, source: code(selected), diagnostics: '' }
        if (selected === first) gate = jobGate
      }
    } else { status = 404; data = { message: 'No fixture route' } }
    if (gate) {
      gate.markSeen()
      await gate.release
    }
    try { await route.fulfill({ status, headers, body: JSON.stringify(data) }) }
    catch (error) {
      // A deliberately delayed read may be cancelled by the application's
      // AbortController. All expected visible responses are separately asserted.
      if (!gate) throw error
    } finally { gate?.markDone() }
  })

  const visit = async path => {
    const response = await page.goto(new URL(path, base).href, { waitUntil: 'domcontentloaded', timeout: 30_000 })
    assert(response?.ok(), 'Local Next route failed')
  }
  const firstButton = page.getByRole('button', { name: /fixture-a-first/ })
  const secondButton = page.getByRole('button', { name: /fixture-a-second/ })
  await visit('/practice/history')
  await expect(firstButton).toBeVisible()
  await expect(secondButton).toBeVisible()
  await page.getByRole('button', { name: 'Next', exact: true }).click()
  await waitSignal(pageGate.seen, 'new history page requested')
  await expect(page.getByText('Page 2', { exact: true })).toBeVisible()
  await expect(page.getByText('Loading practice history…', { exact: true })).toBeVisible()
  await expect(firstButton).toHaveCount(0)
  pageGate.unblock()
  await expect(page.getByRole('alert').filter({ hasText: 'History could not be loaded.' })).toBeVisible()
  await expect(firstButton).toHaveCount(0)
  failSecondPage = false
  await page.getByRole('button', { name: 'Retry history' }).click()
  await expect(page.getByRole('button', { name: /fixture-a-page-two/ })).toBeVisible()
  await page.getByRole('button', { name: 'Previous', exact: true }).click()
  await expect(firstButton).toBeVisible()

  await firstButton.click()
  await waitSignal(jobGate.seen, 'first detail requested')
  await expect(page.getByText('Loading selected job…', { exact: true })).toBeVisible()
  await secondButton.click()
  await expect(page.getByText(code(second), { exact: true })).toBeVisible()
  jobGate.unblock()
  await waitSignal(jobGate.done, 'obsolete detail settled')
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  await expect(page.getByText(code(first), { exact: true })).toHaveCount(0)
  await expect(page.getByText(code(second), { exact: true })).toBeVisible()
  assert.equal(new URL(page.url()).searchParams.get('job'), second.id)

  jobGate = deferred(); gates.push(jobGate)
  await firstButton.click()
  await waitSignal(jobGate.seen, 'detail pending before sign-out')
  await expect(page.getByText(code(second), { exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Sign out', exact: true }).click()
  await expect(page.getByRole('link', { name: 'Sign in to view your private history' })).toBeVisible()
  jobGate.unblock()
  await waitSignal(jobGate.done, 'signed-out obsolete detail settled')
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  await expect(page.getByText(code(first), { exact: true })).toHaveCount(0)
  await expect(page.getByText(code(second), { exact: true })).toHaveCount(0)
  await page.getByRole('link', { name: 'Sign in to view your private history' }).click()
  await expect(page.getByRole('button', { name: 'Sign In', exact: true })).toBeEnabled()
  await page.getByLabel('Email').fill(accountB.email)
  await page.getByLabel('Password').fill('synthetic-fixture-password')
  await page.getByRole('button', { name: 'Sign In', exact: true }).click()
  await expect(page.getByRole('link', { name: 'Profile: fixture_learner_b' })).toBeVisible()
  await visit('/practice/history')
  await expect(page.getByRole('button', { name: /fixture-b-only/ })).toBeVisible()
  await expect(firstButton).toHaveCount(0)
  await expect(secondButton).toHaveCount(0)
  await page.getByRole('button', { name: /fixture-b-only/ }).click()
  await expect(page.getByText(code(other), { exact: true })).toBeVisible()
  await expect(page.getByText(code(first), { exact: true })).toHaveCount(0)
  await expect(page.getByText(code(second), { exact: true })).toHaveCount(0)
  assert.deepEqual(errors, [])
  console.log('PASS: local practice history page/error/retry, obsolete selection, sign-out and second synthetic account; no live API or screenshots.')
} finally {
  for (const gate of gates) gate.unblock()
  await context.close()
  await browser.close()
}
