import { NextResponse } from 'next/server'
import { isRateLimited } from '@/lib/rate-limit'
import { requireSameOriginRequest } from '@/lib/csrf'
import { turnstileFailureMessage, verifyTurnstileFromRequest } from '@/lib/turnstile'
import { createSupabaseAdmin, hasSupabaseAdminEnv } from '@/lib/supabase-admin'
import { BUSINESS_COMPLIANCE } from '@/constants/businessCompliance'
import { isValidEmail } from '@/lib/email'
import { PublicError, publicErrorMessage } from '@/lib/public-error'

const TOPICS = new Set([
  'Product question',
  'Order issue',
  'Returns & refunds',
  'Press enquiry',
  'Partnership',
  'Other',
])

function tooManyRequests() {
  return NextResponse.json(
    { error: 'Too many requests. Please try again shortly.' },
    { status: 429 }
  )
}

export async function POST(request: Request) {
  try {
    const csrfFailure = requireSameOriginRequest(request)
    if (csrfFailure) return csrfFailure

    // Only the caller's IP is counted before the bot check: counting the typed
    // address here would let anyone lock another person out of the form.
    if (await isRateLimited(request, 'contact', 5, 60)) return tooManyRequests()

    const body = await request.json()

    // Bot defence: Turnstile token verified server-side. Honeypot check below
    // is kept for redundancy.
    const turnstile = await verifyTurnstileFromRequest(request, body)
    if (!turnstile.ok) {
      return NextResponse.json(
        { error: turnstileFailureMessage(turnstile.reason), code: turnstile.reason },
        { status: 400 }
      )
    }

    const name = String(body?.name ?? '').trim()
    const email = String(body?.email ?? '')
      .trim()
      .toLowerCase()
    const topic = String(body?.topic ?? 'Other').trim() || 'Other'
    const message = String(body?.message ?? '').trim()
    const honeypot = String(body?.website ?? '').trim()

    if (honeypot) return NextResponse.json({ ok: true })
    if (!name || name.length > 120) throw new PublicError('Please enter your name')
    if (!isValidEmail(email)) throw new PublicError('Please enter a valid email')
    if (!message || message.length < 10 || message.length > 4000) {
      throw new PublicError('Please enter a message between 10 and 4000 characters')
    }

    // Verified human + well-formed address: now limit per address as well, so
    // rotating IPs does not lift the limit.
    if (await isRateLimited(request, 'contact_email', 5, 60, email)) return tooManyRequests()

    if (!hasSupabaseAdminEnv()) {
      if (process.env.NODE_ENV === 'production') {
        return NextResponse.json(
          {
            error: `Contact service is not configured. Please email ${BUSINESS_COMPLIANCE.emails.support}.`,
          },
          { status: 503 }
        )
      }
      return NextResponse.json({ ok: true, stored: false, reason: 'supabase_admin_not_configured' })
    }

    const supabase = createSupabaseAdmin()
    const { error } = await supabase.from('contact_tickets').insert({
      name,
      email,
      topic: TOPICS.has(topic) ? topic : 'Other',
      message,
      source: 'website_contact_form',
      status: 'new',
    })

    if (error) throw new Error(error.message)
    return NextResponse.json({ ok: true, stored: true })
  } catch (error) {
    if (!(error instanceof PublicError)) console.error('[contact]', error)
    return NextResponse.json(
      {
        error: publicErrorMessage(
          error,
          `Unable to send your message right now. Please try again or email ${BUSINESS_COMPLIANCE.emails.support}.`
        ),
      },
      { status: 400 }
    )
  }
}
