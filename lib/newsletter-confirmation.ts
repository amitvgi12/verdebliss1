import { createHash, randomBytes } from 'node:crypto'
import { NEWSLETTER_CONFIRMATION_DAYS } from '@/constants/newsletter'
import { SITE_URL } from '@/lib/seo'

export function createNewsletterConfirmationToken(): string {
  return randomBytes(32).toString('base64url')
}

export function hashNewsletterConfirmationToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

export function newsletterConfirmationExpiresAt(now = new Date()): string {
  const expires = new Date(now)
  expires.setDate(expires.getDate() + NEWSLETTER_CONFIRMATION_DAYS)
  return expires.toISOString()
}

/**
 * Origin for links and redirects. In production it is always the canonical
 * site: the request URL can carry another host, which must not end up in mail.
 */
export function newsletterOrigin(requestUrl: string): string {
  return process.env.NODE_ENV === 'production' ? SITE_URL : new URL(requestUrl).origin
}

export function newsletterConfirmationUrl(requestUrl: string, token: string): string {
  const url = new URL('/api/newsletter/confirm', newsletterOrigin(requestUrl))
  url.searchParams.set('token', token)
  return url.toString()
}
