/**
 * Manual local-only browser smoke of the genuine Next application.
 *
 * Start the local app separately with:
 * NEXT_PUBLIC_API_URL=http://127.0.0.1:18921/api pnpm --filter @codeforge/web exec next dev -H 127.0.0.1 -p 18920
 * Then: node apps/web/scripts/verify-student-ui.mjs
 *
 * No real account, production endpoint, credentials, paid service, judge job,
 * or contest action. Route interception denies non-loopback requests and mocks
 * only GET API projections in the behavioral phase. Screenshots are taken
 * before fixtures are enabled, with honest API-unavailable states.
 */
import assert from 'node:assert/strict'
import { mkdtemp, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, expect } from '@playwright/test'

function localUrl(value, label) {
  const url = new URL(value)
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || url.username || url.password) {
    throw new Error(`${label} must be an uncredentialed http://127.0.0.1 local endpoint`)
  }
  return url
}
const base = localUrl(process.env.CODEFORGE_UI_BASE ?? 'http://127.0.0.1:18920', 'App URL')
const api = localUrl(process.env.CODEFORGE_UI_API ?? 'http://127.0.0.1:18921/api', 'API URL')
assert.notEqual(base.origin, api.origin, 'Use distinct local app/API origins for the sandbox smoke')
assert.equal(api.pathname, '/api', 'The app must be built/started with the local /api base')
const output = await mkdtemp(join(tmpdir(), 'codeforge-student-ui-'))
await mkdir(output, { recursive: true })

// Explicitly local, hypothetical fixture data. Never shown in screenshots.
let fixturesEnabled = false
let tests = []
let capability = { enabled: false, reason: 'Local QA judge unavailable' }
let account = null
let failCollections = true
const browser = await chromium.launch({
  headless: true,
  ...(process.env.CODEFORGE_BROWSER_BINARY ? { executablePath: process.env.CODEFORGE_BROWSER_BINARY } : {}),
})
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, colorScheme: 'light' })
const page = await context.newPage()
const errors = []
page.on('pageerror', error => errors.push(error.message))

try {
  // Do not permit any remote GET, tracking, font, analytics, auth or data calls.
  await context.route('**/*', async route => {
    const req = route.request()
    const url = new URL(req.url())
    if (url.origin === base.origin && req.method() === 'GET') return route.continue()
    if (url.origin !== api.origin || !fixturesEnabled) return route.abort('blockedbyclient')
    const headers = {
      'access-control-allow-origin': base.origin,
      'access-control-allow-credentials': 'true',
      'access-control-allow-methods': 'GET, OPTIONS',
      'access-control-allow-headers': 'content-type',
      'content-type': 'application/json',
    }
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    if (req.method() !== 'GET') return route.abort('blockedbyclient')
    let data, status = 200
    switch (url.pathname) {
      case '/api/auth/csrf':
        data = { csrfToken: 'synthetic-local-only' }
        break
      case '/api/auth/me':
        data = account ? { user: account } : { message: 'Local QA guest' }
        status = account ? 200 : 401
        break
      case '/api/quiz/tests':
        data = tests
        break
      case '/api/practice/capabilities':
        data = capability
        break
      case '/api/leaderboard':
        data = failCollections
          ? { message: 'Local QA unavailable' }
          : { revision: '00000000000000000000000000000000', users: [], total: 0, page: 1, totalPages: 1, asOfTime: '2026-12-22T00:00:00Z' }
        status = failCollections ? 503 : 200
        break
      case '/api/contests':
        data = failCollections ? { message: 'Local QA unavailable' } : []
        status = failCollections ? 503 : 200
        break
      default:
        data = { message: 'No fixture for this read route' }
        status = 404
    }
    return route.fulfill({ status, headers, body: JSON.stringify(data) })
  })

  async function visit(path) {
    const response = await page.goto(new URL(path, base).href, { waitUntil: 'domcontentloaded', timeout: 120000 })
    assert(response?.ok(), `Actual local route failed: ${path}`)
  }
  async function viewportFits() {
    assert(await page.evaluate(() => {
      const width = document.documentElement.clientWidth
      return document.documentElement.scrollWidth <= width &&
        ['.cf-nav-inner', '.cf-hero', '.cf-sprint', '.cf-route-grid'].every(selector => {
          const rect = document.querySelector(selector)?.getBoundingClientRect()
          return !rect || (rect.left >= -1 && rect.right <= width + 1)
        })
    }), 'Viewport has horizontal overflow/clipping')
  }

  await visit('/')
  await expect(page.getByRole('heading', { name: /make practice a habit/i })).toBeVisible({ timeout: 30000 })
  await expect(page.getByText('Could not verify catalog', { exact: true })).toBeVisible({ timeout: 30000 })
  await page.getByRole('button', { name: 'Light theme' }).click()
  await expect(page.locator('html')).toHaveClass(/\blight\b/)
  await viewportFits()
  await page.screenshot({ path: join(output, 'home-desktop-light-api-unavailable.png') })
  await page.getByRole('button', { name: 'Dark theme' }).click()
  await expect(page.locator('html')).toHaveClass(/\bdark\b/)
  await page.screenshot({ path: join(output, 'home-desktop-dark-api-unavailable.png') })

  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: 'Light theme' }).click()
  await viewportFits()
  await page.screenshot({ path: join(output, 'home-mobile-light-api-unavailable.png') })
  const menu = page.getByRole('button', { name: 'Open navigation' })
  await menu.click()
  await expect(page.getByRole('button', { name: 'Close navigation' })).toHaveAttribute('aria-expanded', 'true')
  await page.keyboard.press('Escape')
  await expect(menu).toHaveAttribute('aria-expanded', 'false')
  await expect(menu).toBeFocused()

  await visit('/aptitude')
  await expect(page.getByRole('heading', { name: 'Could not load the catalog' })).toBeVisible({ timeout: 30000 })
  await page.screenshot({ path: join(output, 'aptitude-mobile-api-unavailable.png') })

  // Actual route rendering with synthetic read-only fixtures to test behavior.
  // No screenshots in this phase; the data is not real student activity.
  fixturesEnabled = true
  tests = [{ slug: 'qa-reviewed-fixture', title: 'Local QA assessment', description: null, durationMinutes: 12, questionCount: 5 }]
  await visit('/')
  await expect(page.getByRole('link', { name: /Local QA assessment/i })).toHaveAttribute('href', '/aptitude/qa-reviewed-fixture')
  const coding = page.getByRole('button', { name: 'Coding', exact: true })
  await coding.click()
  await expect(coding).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText('Execution unavailable', { exact: true })).toBeVisible()
  capability = { enabled: true }
  await visit('/')
  await page.getByRole('button', { name: 'Coding', exact: true }).click()
  await expect(page.getByText('Judge available', { exact: true })).toBeVisible()

  await visit('/leaderboard')
  await expect(page.getByRole('alert').filter({ hasText: 'The rankings could not be loaded' })).toContainText('The rankings could not be loaded')
  await expect(page.getByText('0 active rated competitors', { exact: true })).toHaveCount(0)
  await visit('/contests')
  await expect(page.getByRole('alert').filter({ hasText: 'Contest availability could not be loaded' })).toContainText('Contest availability could not be loaded')
  failCollections = false
  await visit('/leaderboard')
  await expect(page.getByText('No rated competitors on the global leaderboard yet.')).toBeVisible()
  await expect(page.getByText('0 active rated competitors', { exact: true })).toBeVisible()
  tests = []
  await visit('/aptitude')
  await expect(page.getByRole('heading', { name: 'No reviewed tests are available yet.' })).toBeVisible()
  account = {
    id: 'local-fixture', email: 'local-qa@example.invalid', username: 'qa_fixture',
    displayName: 'Local QA learner', avatarUrl: null, role: 'USER',
    rating: 1500, maxRating: 1500, problemsSolved: 2, contestsCount: 1, emailVerified: true,
  }
  await visit('/')
  await expect(page.getByRole('heading', { name: 'Local QA learner' })).toBeVisible()
  await expect(page.locator('.cf-progress-totals strong')).toHaveText(['2', '1'])
  assert.deepEqual(errors, [], 'Actual app route raised browser page errors')
  console.log(`Student UI local smoke passed. Genuine unavailable-state screenshots: ${output}`)
} finally {
  await context.close()
  await browser.close()
}
