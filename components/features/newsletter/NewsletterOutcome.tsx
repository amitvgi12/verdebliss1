'use client'

import { useEffect, useState } from 'react'
import { CircleAlert, CircleCheck, X } from 'lucide-react'
import { NEWSLETTER_CONFIRMATION_DAYS } from '@/constants/newsletter'

const PARAM = 'newsletter'

interface Outcome {
  title: string
  body: string
  /** The link is of no more use, so point to the form that sends a new one. */
  signUpAgain?: boolean
}

/** One entry for every outcome that /api/newsletter/confirm redirects with. */
const OUTCOMES = new Map<string, Outcome>([
  [
    'confirmed',
    {
      title: 'You’re subscribed',
      body: 'Your email address is confirmed. Our next newsletter will come to your inbox.',
    },
  ],
  [
    'invalid',
    {
      title: 'That confirmation link didn’t work',
      body: 'Each link works once. If you have already confirmed, you’re subscribed and there’s nothing left to do. If not,',
      signUpAgain: true,
    },
  ],
  [
    'expired',
    {
      title: 'That confirmation link has expired',
      body: `Links work for ${NEWSLETTER_CONFIRMATION_DAYS} days. To get a new one,`,
      signUpAgain: true,
    },
  ],
  [
    'unavailable',
    {
      title: 'We can’t confirm subscriptions right now',
      body: 'Please open the link in your email again later.',
    },
  ],
  [
    'error',
    {
      title: 'We couldn’t confirm your subscription',
      body: 'Please wait a few minutes, then open the link in your email again.',
    },
  ],
])

/**
 * Tells a visitor who comes back from the newsletter confirmation link how it
 * went. The homepage is static, so the address is read in the browser. The
 * empty status region is part of the page from the start: screen readers only
 * announce text that is added to a region they already know.
 */
export default function NewsletterOutcome() {
  const [key, setKey] = useState<string | null>(null)

  useEffect(() => {
    const url = new URL(window.location.href)
    const value = url.searchParams.get(PARAM)
    if (value === null) return
    if (OUTCOMES.has(value)) setKey(value)
    // So that a reload, a bookmark or a shared link does not repeat the message.
    url.searchParams.delete(PARAM)
    window.history.replaceState(window.history.state, '', url)
  }, [])

  const outcome = key === null ? undefined : OUTCOMES.get(key)
  const Icon = key === 'confirmed' ? CircleCheck : CircleAlert

  return (
    <div role="status">
      {outcome && (
        <div className="newsletter-outcome">
          <Icon size={20} aria-hidden className="newsletter-outcome__icon" />
          <p className="newsletter-outcome__text">
            <strong>{outcome.title}.</strong> {outcome.body}
            {outcome.signUpAgain && (
              <>
                {' '}
                <a href="#newsletter-email">sign up again</a>.
              </>
            )}
          </p>
          <button
            type="button"
            aria-label="Dismiss message"
            className="newsletter-outcome__close"
            onClick={() => setKey(null)}
          >
            <X size={18} aria-hidden />
          </button>
        </div>
      )}
    </div>
  )
}
