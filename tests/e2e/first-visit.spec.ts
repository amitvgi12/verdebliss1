import { expect, test, type Page } from '@playwright/test'
import { mockProductsCatalog, seedConsent } from './helpers'

const storedChoice = (page: Page) =>
  page.evaluate(() => window.localStorage.getItem('vb_cookie_consent'))
const banner = (page: Page) => page.getByRole('region', { name: 'Privacy Overview' })

test.describe('cookie banner on a first visit', () => {
  test.beforeEach(async ({ page }) => {
    await mockProductsCatalog(page)
    await page.goto('/')
  })

  test('does not interrupt someone who is typing', async ({ page }) => {
    const input = page.getByRole('searchbox', { name: 'Search products' }).first()
    await input.click()
    await input.pressSequentially('ser')
    await expect(page.getByRole('heading', { name: 'Privacy Overview' })).toBeVisible()
    // Longer than the banner needs to settle, so a late focus() is caught too.
    await page.waitForTimeout(500)

    await expect(input).toBeFocused()
    await page.keyboard.type('um')
    await expect(input).toHaveValue('serum')
    await page.keyboard.press('Escape')
    expect(await storedChoice(page)).toBeNull()
  })

  test('leaves the page usable and records nothing until a choice is made', async ({ page }) => {
    await expect(banner(page)).toBeVisible()
    expect(await page.evaluate(() => getComputedStyle(document.body).overflow)).not.toBe('hidden')
    await page.locator('h1').click()
    await expect(banner(page)).toBeVisible()
    expect(await storedChoice(page)).toBeNull()

    await banner(page).getByRole('button', { name: 'Reject', exact: true }).click()
    await expect(banner(page)).toBeHidden()
    expect(JSON.parse((await storedChoice(page)) ?? '{}')).toMatchObject({
      marketing: false,
      functional_third_party: false,
    })
  })

  test('is the next stop after the skip link for keyboard users', async ({ page }) => {
    await expect(banner(page)).toBeVisible()
    await page.keyboard.press('Tab')
    await expect(page.getByRole('link', { name: 'Skip to main content' })).toBeFocused()
    await page.keyboard.press('Tab')
    expect(await banner(page).evaluate((el) => el.contains(document.activeElement))).toBe(true)
  })
})

test('cookie preferences opened from the footer still take and hold the focus', async ({
  page,
}) => {
  await seedConsent(page)
  await mockProductsCatalog(page)
  await page.goto('/')
  await page.getByRole('button', { name: 'Cookie preferences' }).click()
  const dialog = page.getByRole('dialog', { name: 'Privacy Overview' })
  await expect(dialog).toBeVisible()
  await expect.poll(() => dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true)
})

test.describe('return from the newsletter confirmation link', () => {
  test('says that the subscription is confirmed, once', async ({ page }) => {
    await seedConsent(page)
    await mockProductsCatalog(page)
    await page.goto('/?newsletter=confirmed')

    await expect(page.getByRole('status').filter({ hasText: 'You’re subscribed' })).toBeVisible()
    await expect(page).toHaveURL(/\/$/)
    await page.reload()
    await expect(page.locator('h1')).toBeVisible()
    await expect(page.getByText('You’re subscribed')).toHaveCount(0)
  })
})
