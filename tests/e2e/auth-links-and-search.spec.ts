import { expect, test, type Page } from '@playwright/test'
import { mockProductsCatalog, seedConsent } from './helpers'

/** Answers every Supabase Auth call as the real service would for this account. */
async function mockAuthServer(page: Page, email: string) {
  const user = {
    id: '11111111-1111-4111-8111-111111111111',
    aud: 'authenticated',
    role: 'authenticated',
    email,
    app_metadata: {},
    user_metadata: {},
    created_at: '2026-05-20T00:00:00.000Z',
  }
  const calls: string[] = []
  await page.route('**/auth/v1/**', async (route) => {
    const url = new URL(route.request().url())
    if (route.request().method() !== 'OPTIONS') calls.push(url.pathname + url.search)
    const session = {
      access_token: 'server-access-token',
      refresh_token: 'server-refresh-token',
      expires_in: 3600,
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      token_type: 'bearer',
      user,
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' },
      body: JSON.stringify(url.pathname.endsWith('/token') ? session : user),
    })
  })
  return calls
}

const storedSession = (page: Page) =>
  page.evaluate(() =>
    Object.keys(localStorage).filter((key) => /^sb-.+-auth-token$/.test(key) && localStorage[key])
  )

test.describe('sign-in links', () => {
  test('a link with somebody else’s tokens does not sign the visitor in', async ({ page }) => {
    await seedConsent(page)
    await mockProductsCatalog(page)
    await mockAuthServer(page, 'attacker@example.com')

    await page.goto(
      '/account#access_token=attacker-token&refresh_token=r&expires_in=3600&token_type=bearer'
    )

    await expect(page.getByRole('alert').filter({ hasText: 'finish signing you in' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible()
    expect(await storedSession(page)).toEqual([])
    expect(page.url()).not.toContain('attacker-token')
  })

  test('a reset link opens the new-password form in the browser that asked', async ({ page }) => {
    await seedConsent(page)
    await mockProductsCatalog(page)
    const calls = await mockAuthServer(page, 'kavya@example.com')

    await page.goto('/account')
    await page.getByLabel('Email address').first().fill('kavya@example.com')
    await page.getByRole('button', { name: 'Forgot your password?' }).click()
    await expect(page.getByText(/Password reset email sent/)).toBeVisible()

    await page.goto('/account?code=one-time-code')
    await expect(page.getByRole('heading', { name: 'Set a new password' })).toBeVisible()
    expect(calls.some((call) => call.includes('grant_type=pkce'))).toBe(true)
    expect(page.url()).not.toContain('one-time-code')
  })
})

test.describe('header search', () => {
  test('shows one focus ring, on the pill', async ({ page }) => {
    await seedConsent(page)
    await mockProductsCatalog(page)
    await page.goto('/')
    const input = page.getByRole('searchbox', { name: 'Search products' }).first()
    await input.click()

    const outline = (el: Element) => getComputedStyle(el).outlineStyle
    expect(await input.evaluate(outline)).toBe('none')
    expect(await input.evaluate((el) => getComputedStyle(el).boxShadow)).toBe('none')
    expect(await page.getByRole('search').first().evaluate(outline)).toBe('solid')
    await expect(input).toHaveAttribute('autocomplete', 'off')

    await input.fill('serum')
    await page.getByRole('button', { name: 'Clear search' }).click()
    await expect(input).toHaveValue('')
    await expect(input).toBeFocused()
    await input.fill('serum')
    await input.press('Enter')
    await expect(page).toHaveURL(/\/products\?q=serum/)
  })
})
