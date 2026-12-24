import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  isRateLimited: vi.fn(),
  verifyTurnstileFromRequest: vi.fn(),
  insert: vi.fn(),
  send: vi.fn(),
}))

vi.mock('@/lib/csrf', () => ({ requireSameOriginRequest: () => null }))
vi.mock('@/lib/rate-limit', () => ({ isRateLimited: mocks.isRateLimited }))
vi.mock('@/lib/turnstile', () => ({
  verifyTurnstileFromRequest: mocks.verifyTurnstileFromRequest,
  turnstileFailureMessage: () => 'Please complete the check',
}))
vi.mock('@/lib/supabase-admin', () => ({
  hasSupabaseAdminEnv: () => true,
  createSupabaseAdmin: () => ({
    from: () => ({
      insert: mocks.insert,
      update: () => ({ eq: async () => ({ error: null }) }),
    }),
  }),
}))
vi.mock('resend', () => ({
  Resend: class {
    emails = { send: mocks.send }
  },
}))

import { POST as contact } from '@/app/api/contact/route'
import { sendOrderConfirmationEmail } from '@/lib/order-email'

const contactRequest = (over: Record<string, unknown> = {}) =>
  new Request('https://www.verdebliss.com/api/contact', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      name: 'Asha',
      email: 'Asha@Example.com',
      topic: 'Other',
      message: 'Where is my parcel please?',
      ...over,
    }),
  })

beforeEach(() => {
  vi.clearAllMocks()
  mocks.isRateLimited.mockResolvedValue(false)
  mocks.verifyTurnstileFromRequest.mockResolvedValue({ ok: true })
  mocks.insert.mockResolvedValue({ error: null })
  mocks.send.mockResolvedValue({ data: { id: 'mail-1' }, error: null })
})

describe('contact form', () => {
  it('counts a typed address only after the bot check has passed', async () => {
    mocks.verifyTurnstileFromRequest.mockResolvedValue({ ok: false, reason: 'missing' })
    expect((await contact(contactRequest())).status).toBe(400)
    expect(mocks.isRateLimited.mock.calls.map((call) => call[1])).toEqual(['contact'])

    vi.clearAllMocks()
    mocks.verifyTurnstileFromRequest.mockResolvedValue({ ok: true })
    expect((await contact(contactRequest())).status).toBe(200)
    expect(mocks.isRateLimited.mock.lastCall?.slice(1)).toEqual([
      'contact_email',
      5,
      60,
      'asha@example.com',
    ])
  })

  it('never shows a database error to the visitor', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    mocks.insert.mockResolvedValue({ error: { message: 'relation "contact_tickets" is broken' } })

    const response = await contact(contactRequest())

    expect(response.status).toBeGreaterThanOrEqual(400)
    expect(await response.text()).not.toMatch(/relation|contact_tickets/)
  })
})

describe('order confirmation mail', () => {
  it('escapes everything the buyer typed', async () => {
    vi.stubEnv('RESEND_API_KEY', 're_test')
    const attack = '<a href="https://evil.example">Pay here</a>'
    await sendOrderConfirmationEmail({
      orderId: '0a1b2c3d-0000-0000-0000-000000000000',
      paymentId: attack,
      paymentMethod: 'Cash on Delivery',
      items: [{ id: '1', name: 'Serum', price: 895, qty: 1 }],
      status: 'COD Pending',
      totals: { subtotal: 895, shipping: 0, total: 895, pointsToEarn: 0 },
      address: {
        name: attack,
        email: 'asha@example.com',
        phone: '9800011122',
        line1: attack,
        line2: attack,
        city: attack,
        state: attack,
        pincode: '411001',
      },
    })
    vi.unstubAllEnvs()

    const { html } = mocks.send.mock.calls[0][0] as { html: string }
    expect(html).not.toContain('<a href="https://evil.example"')
    expect(html).toContain('&lt;a href=')
  })
})
