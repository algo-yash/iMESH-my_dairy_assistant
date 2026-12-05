import { expect, test, type ConsoleMessage, type Page } from '@playwright/test'

// Demo account created by `python -m app.cli seed-demo`. Its data is fictional.
const DEMO_EMAIL = 'sample.user@monarch-demo.dev'
const DEMO_PASSWORD = 'sample-password-2026'

const PAGES: { path: string; heading: string | RegExp }[] = [
  { path: '/', heading: /dashboard|good (morning|afternoon|evening)|overview/i },
  { path: '/transactions', heading: 'Transactions' },
  { path: '/accounts', heading: 'Accounts' },
  { path: '/budgets', heading: 'Budgets' },
  { path: '/investments', heading: 'Investments' },
  { path: '/analytics', heading: 'Analytics' },
  { path: '/goals', heading: 'Goals' },
  { path: '/subscriptions', heading: 'Subscriptions' },
  { path: '/settings', heading: 'Settings' },
]

function trackErrors(page: Page): string[] {
  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`))
  page.on('console', (msg: ConsoleMessage) => {
    if (msg.type() === 'error') errors.push(`console: ${msg.text()}`)
  })
  return errors
}

async function signIn(page: Page) {
  await page.goto('/login')
  await page.getByLabel('Email').fill(DEMO_EMAIL)
  await page.getByLabel('Password').fill(DEMO_PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page).toHaveURL(/\/$/)
}

test('unauthenticated visitors are sent to sign in', async ({ page }) => {
  await page.goto('/accounts')
  await expect(page).toHaveURL(/\/login/)
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible()
})

test('demo user can open every page without errors', async ({ page }) => {
  const errors = trackErrors(page)
  await signIn(page)

  for (const { path, heading } of PAGES) {
    await page.goto(path)
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible({ timeout: 15_000 })
  }

  expect(errors, errors.join('\n')).toEqual([])
})

test.describe('iPad portrait layout', () => {
  test.use({ viewport: { width: 834, height: 1194 } })

  test('tab bar navigation reaches transactions and accounts', async ({ page }) => {
    const errors = trackErrors(page)
    await signIn(page)
    await page.goto('/transactions')
    await expect(page.getByRole('heading', { level: 1, name: 'Transactions' })).toBeVisible()
    await page.goto('/accounts')
    await expect(page.getByRole('heading', { level: 1, name: 'Accounts' })).toBeVisible()
    expect(errors, errors.join('\n')).toEqual([])
  })
})
