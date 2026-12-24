import { NextResponse } from 'next/server'
import { isRateLimited } from '@/lib/rate-limit'
import { requireSameOriginRequest } from '@/lib/csrf'
import { turnstileFailureMessage, verifyTurnstileFromRequest } from '@/lib/turnstile'
import { createSupabaseAdmin, hasSupabaseAdminEnv } from '@/lib/supabase-admin'
import {
  createNewsletterConfirmationToken,
  hashNewsletterConfirmationToken,
  newsletterConfirmationExpiresAt,
  newsletterConfirmationUrl,
} from '@/lib/newsletter-confirmation'
import { isValidEmail } from '@/lib/email'
import { PublicError, publicErrorMessage } from '@/lib/public-error'

/** At most one confirmation mail per address in this window. */
const RESEND_COOLDOWN_MS = 60 * 60_000

interface ConsentRow {
  id: string
  consented: boolean | null
  confirmation_sent_at?: string | null
}

/**
 * One answer for every address: new, pending, cooling down or already
 * subscribed. A different answer would tell any visitor who is subscribed.
 */
function signupAccepted(devDetails: Record<string, unknown> = {}) {
  return NextResponse.json({
    ok: true,
    stored: true,
    status: 'confirmation_required',
    ...(process.env.NODE_ENV === 'production' ? {} : devDetails),
  })
}

export async function POST(request: Request) {
  try {
    const csrfFailure = requireSameOriginRequest(request)
    if (csrfFailure) return csrfFailure

    // IP only: counting the typed address here would let anyone lock another
    // person out. Mail per address is bounded by RESEND_COOLDOWN_MS below.
    if (await isRateLimited(request, 'newsletter', 5, 60)) {
      return NextResponse.json(
        { error: 'Too many requests. Please try again shortly.' },
        { status: 429 }
      )
    }

    const body = await request.json()

    // Bot defence: Turnstile + honeypot.
    const turnstile = await verifyTurnstileFromRequest(request, body)
    if (!turnstile.ok) {
      return NextResponse.json(
        { error: turnstileFailureMessage(turnstile.reason), code: turnstile.reason },
        { status: 400 }
      )
    }

    const email = String(body?.email ?? '')
      .trim()
      .toLowerCase()
    const source = String(body?.source ?? 'homepage_newsletter').slice(0, 100)
    const honeypot = String(body?.website ?? '').trim()

    if (honeypot) return NextResponse.json({ ok: true })
    if (!isValidEmail(email)) throw new PublicError('Please enter a valid email')

    if (!hasSupabaseAdminEnv()) {
      if (process.env.NODE_ENV === 'production') {
        return NextResponse.json(
          { error: 'Newsletter service is not configured. Please try again later.' },
          { status: 503 }
        )
      }
      return NextResponse.json({ ok: true, stored: false, reason: 'supabase_admin_not_configured' })
    }

    if (process.env.NODE_ENV === 'production' && !process.env.NEWSLETTER_CONFIRMATION_WEBHOOK_URL) {
      return NextResponse.json(
        { error: 'Newsletter confirmation email is not configured. Please try again later.' },
        { status: 503 }
      )
    }

    const supabase = createSupabaseAdmin()
    const { data: existing, error: existingError } = await supabase
      .from('customer_consents')
      .select('id, consented, confirmation_sent_at')
      .eq('email', email)
      .eq('consent_type', 'newsletter')
      .maybeSingle()

    if (existingError) throw new Error(existingError.message)

    const row = existing as ConsentRow | null
    if (row?.consented) return signupAccepted()

    const lastSentAt = Date.parse(String(row?.confirmation_sent_at ?? ''))
    if (Number.isFinite(lastSentAt) && Date.now() - lastSentAt < RESEND_COOLDOWN_MS) {
      return signupAccepted()
    }

    const token = createNewsletterConfirmationToken()
    const confirmationUrl = newsletterConfirmationUrl(request.url, token)

    const tokenHash = hashNewsletterConfirmationToken(token)
    const pendingConfirmation = {
      confirmation_token_hash: tokenHash,
      confirmation_sent_at: new Date().toISOString(),
      confirmation_expires_at: newsletterConfirmationExpiresAt(),
    }

    // Nobody has proved they own this mailbox yet, so an existing row keeps its
    // consent history (a recorded withdrawal included) until the owner confirms.
    const { error } = row
      ? await supabase
          .from('customer_consents')
          .update(pendingConfirmation)
          .eq('id', row.id)
          .eq('consented', false)
      : await supabase.from('customer_consents').upsert(
          {
            email,
            consent_type: 'newsletter',
            source,
            consented: false,
            ...pendingConfirmation,
          },
          // A concurrent first sign-up won the insert: keep its row and token.
          { onConflict: 'email,consent_type', ignoreDuplicates: true }
        )

    if (error) throw new Error(error.message)

    try {
      const emailResult = await sendNewsletterConfirmation(email, confirmationUrl)
      return signupAccepted({ confirmationSent: emailResult.sent, confirmationUrl })
    } catch (sendError) {
      // No mail went out, so the cooldown must not block the next attempt.
      await supabase
        .from('customer_consents')
        .update({ confirmation_sent_at: null })
        .eq('confirmation_token_hash', tokenHash)
      throw sendError
    }
  } catch (error) {
    if (!(error instanceof PublicError)) console.error('[newsletter]', error)
    return NextResponse.json(
      {
        error: publicErrorMessage(
          error,
          'Unable to subscribe right now. Please try again shortly.'
        ),
      },
      { status: 400 }
    )
  }
}

async function sendNewsletterConfirmation(email: string, confirmationUrl: string) {
  const endpoint = process.env.NEWSLETTER_CONFIRMATION_WEBHOOK_URL
  if (!endpoint) return { sent: false }

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(process.env.NEWSLETTER_CONFIRMATION_WEBHOOK_SECRET
        ? { authorization: `Bearer ${process.env.NEWSLETTER_CONFIRMATION_WEBHOOK_SECRET}` }
        : {}),
    },
    body: JSON.stringify({
      email,
      confirmationUrl,
      source: 'verdebliss_newsletter_double_opt_in',
    }),
  })

  if (!response.ok) {
    throw new PublicError('Unable to send confirmation email. Please try again shortly.')
  }

  return { sent: true }
}
