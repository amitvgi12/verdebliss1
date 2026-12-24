import { readFileSync } from 'node:fs'
import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import NewsletterOutcome from '@/components/features/newsletter/NewsletterOutcome'

const open = (search: string) => {
  window.history.replaceState(null, '', `/${search}`)
  render(<NewsletterOutcome />)
}

describe('NewsletterOutcome', () => {
  afterEach(() => window.history.replaceState(null, '', '/'))

  it.each([
    ['confirmed', /You’re subscribed/],
    ['invalid', /link didn’t work/],
    ['expired', /link has expired/],
    ['unavailable', /can’t confirm subscriptions right now/],
    ['error', /couldn’t confirm your subscription/],
  ])('announces the outcome "%s"', (outcome, message) => {
    open(`?newsletter=${outcome}`)
    expect(screen.getByRole('status')).toHaveTextContent(message)
  })

  it('has a message for every outcome that the confirm route can send', () => {
    const route = readFileSync('app/api/newsletter/confirm/route.ts', 'utf8')
    const outcomes = [...route.matchAll(/redirectHome\('(\w+)'\)/g)].map((match) => match[1])
    expect(new Set(outcomes).size).toBeGreaterThanOrEqual(5)
    for (const outcome of new Set(outcomes)) {
      window.history.replaceState(null, '', `/?newsletter=${outcome}`)
      const { unmount } = render(<NewsletterOutcome />)
      expect(screen.getByRole('status'), outcome).not.toBeEmptyDOMElement()
      unmount()
    }
  })

  it.each(['', '?newsletter=', '?newsletter=toString', '?newsletter=<b>hi</b>'])(
    'shows nothing for "%s"',
    (search) => {
      open(search)
      expect(screen.getByRole('status')).toBeEmptyDOMElement()
    }
  )

  it('removes only its own parameter from the address, so a reload is quiet', () => {
    open('?utm_source=mail&newsletter=confirmed#home-newsletter')
    expect(window.location.search).toBe('?utm_source=mail')
    expect(window.location.hash).toBe('#home-newsletter')
  })

  it('offers a new sign-up only when the link cannot be used again', () => {
    open('?newsletter=expired')
    expect(screen.getByRole('link', { name: /sign up again/i })).toHaveAttribute(
      'href',
      '#newsletter-email'
    )
  })

  it('can be dismissed', () => {
    open('?newsletter=confirmed')
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss message' }))
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
  })
})
