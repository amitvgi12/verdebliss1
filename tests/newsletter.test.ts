import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  requireSameOriginRequest: vi.fn(),
  isRateLimited: vi.fn(),
  verifyTurnstileFromRequest: vi.fn(),
  hasSupabaseAdminEnv: vi.fn(),
  from: vi.fn(),
  capturedUpsert: null as Record<string, unknown> | null,
  capturedUpdate: null as Record<string, unknown> | null,
}))

vi.mock('@/lib/csrf', () => ({
  requireSameOriginRequest: mocks.requireSameOriginRequest,
}))

vi.mock('@/lib/rate-limit', () => ({
  isRateLimited: mocks.isRateLimited,
}))

vi.mock('@/lib/turnstile', () => ({
  verifyTurnstileFromRequest: mocks.verifyTurnstileFromRequest,
}))

vi.mock('@/lib/supabase-admin', () => ({
  hasSupabaseAdminEnv: mocks.hasSupabaseAdminEnv,
  createSupabaseAdmin: () => ({ from: mocks.from }),
}))

import {
  GET as openConfirmPage,
  POST as confirmNewsletter,
} from '@/app/api/newsletter/confirm/route'
import { POST as subscribeNewsletter } from '@/app/api/newsletter/route'

describe('newsletter double opt-in', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.capturedUpsert = null
    mocks.capturedUpdate = null
    mocks.requireSameOriginRequest.mockReturnValue(null)
    mocks.isRateLimited.mockResolvedValue(false)
    mocks.verifyTurnstileFromRequest.mockResolvedValue({ ok: true })
    mocks.hasSupabaseAdminEnv.mockReturnValue(true)
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it('stores newsletter signup as pending confirmation, not immediate consent', async () => {
    mocks.from.mockReturnValue(newsletterTable({ existing: null }))

    const response = await subscribeNewsletter(
      makePostRequest({ email: 'Kavya@VerdeBliss.Test', source: 'homepage_newsletter' })
    )

    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toMatchObject({
      ok: true,
      stored: true,
      status: 'confirmation_required',
      confirmationSent: false,
    })
    expect(mocks.capturedUpsert).toMatchObject({
      email: 'kavya@verdebliss.test',
      consent_type: 'newsletter',
      source: 'homepage_newsletter',
      consented: false,
    })
    expect(String(mocks.capturedUpsert?.confirmation_token_hash)).toHaveLength(64)
    expect(mocks.capturedUpsert?.confirmation_expires_at).toBeTruthy()
  })

  it('answers the same for a new, a pending and a confirmed address', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    vi.stubEnv('NEWSLETTER_CONFIRMATION_WEBHOOK_URL', 'https://mail.example/send')
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{}'))
    )
    const answers: unknown[] = []
    for (const existing of [
      null,
      { id: 'c1', consented: false, confirmation_sent_at: new Date().toISOString() },
      { id: 'c1', consented: true },
    ]) {
      mocks.from.mockReturnValue(newsletterTable({ existing }))
      const response = await subscribeNewsletter(makePostRequest({ email: 'a@example.com' }))
      answers.push([response.status, await response.json()])
    }

    expect(answers[1]).toEqual(answers[0])
    expect(answers[2]).toEqual(answers[0])
    // Only the new address gets a mail: the pending one is inside the cooldown.
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('keeps a recorded withdrawal until the mailbox owner confirms', async () => {
    mocks.from.mockReturnValue(newsletterTable({ existing: { id: 'c1', consented: false } }))

    await subscribeNewsletter(makePostRequest({ email: 'a@example.com' }))

    expect(mocks.capturedUpsert).toBeNull()
    expect(Object.keys(mocks.capturedUpdate ?? {}).sort()).toEqual([
      'confirmation_expires_at',
      'confirmation_sent_at',
      'confirmation_token_hash',
    ])
  })

  it('records nothing when a mail scanner opens the confirmation link', async () => {
    const response = await openConfirmPage(new Request(`${CONFIRM_URL}?token=${TOKEN}`))

    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('text/html')
    expect(await response.text()).toContain('method="post"')
    expect(mocks.from).not.toHaveBeenCalled()
  })

  it('never reflects a malformed token into the confirmation page', async () => {
    const response = await openConfirmPage(
      new Request(
        `${CONFIRM_URL}?token=${encodeURIComponent('"><script>alert(1)</script>'.repeat(2))}`
      )
    )
    expect(response.status).toBe(303)
    expect(response.headers.get('location')).toContain('newsletter=invalid')
  })

  it('confirms a pending newsletter token and clears the token hash', async () => {
    mocks.from.mockReturnValue(
      newsletterTable({
        confirmationRow: {
          id: 'consent-1',
          confirmation_expires_at: new Date(Date.now() + 60_000).toISOString(),
        },
      })
    )

    const response = await confirmNewsletter(
      new Request(CONFIRM_URL, { method: 'POST', body: new URLSearchParams({ token: TOKEN }) })
    )

    expect(response.status).toBe(303)
    expect(response.headers.get('location')).toContain('newsletter=confirmed')
    expect(mocks.capturedUpdate).toMatchObject({
      consented: true,
      revoked_at: null,
      confirmation_token_hash: null,
      confirmation_expires_at: null,
    })
    expect(mocks.capturedUpdate?.consented_at).toBeTruthy()
    expect(mocks.capturedUpdate?.confirmed_at).toBeTruthy()
  })
})

const CONFIRM_URL = 'https://www.verdebliss.com/api/newsletter/confirm'
const TOKEN = 'test-token-value-long-enough'

function makePostRequest(body: Record<string, unknown>) {
  return new Request('https://www.verdebliss.com/api/newsletter', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-vb-client': 'web',
    },
    body: JSON.stringify(body),
  })
}

function newsletterTable({
  existing,
  confirmationRow,
}: {
  existing?: { id: string; consented: boolean; confirmation_sent_at?: string } | null
  confirmationRow?: Record<string, unknown> | null
}) {
  return {
    select: vi.fn(() => eqChain(existing ?? confirmationRow ?? null)),
    upsert: vi.fn(async (row: Record<string, unknown>) => {
      mocks.capturedUpsert = row
      return { error: null }
    }),
    update: vi.fn((row: Record<string, unknown>) => {
      mocks.capturedUpdate = row
      const chain = Object.assign(Promise.resolve({ error: null }), { eq: () => chain })
      return chain
    }),
  }
}

function eqChain(data: unknown) {
  const chain = {
    eq: vi.fn(() => chain),
    maybeSingle: vi.fn(async () => ({ data, error: null })),
  }
  return chain
}
