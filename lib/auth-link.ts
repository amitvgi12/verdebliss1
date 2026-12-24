import type { SupabaseClient } from '@supabase/supabase-js'

/** The page that password-reset, email-confirmation and Google links return to. */
export const AUTH_RETURN_PATH = '/account'

export const AUTH_LINK_FAILED_MESSAGE =
  "We couldn't finish signing you in. Links work once, for a short time, and only in the browser that asked for them. If you were confirming your email, sign in below. To reset your password, request a new link and open it in this browser."

const QUERY_KEYS = ['code', 'error', 'error_code', 'error_description']

/**
 * supabase-js removes the parameters of a sign-in link that it accepted. What is
 * still in the address bar after that is a link that failed: expired, opened in
 * another browser, or carrying the tokens of an account that this browser never
 * asked to sign in to. Removes the parameters and returns true if there were any.
 */
export function takeUnusedAuthLink(): boolean {
  const url = new URL(window.location.href)
  const hash = new URLSearchParams(url.hash.slice(1))
  const failedHash = ['access_token', 'error_code', 'error_description'].some((k) => hash.has(k))
  // `code` is a common parameter name, so it counts on the return page only.
  const failedQuery =
    url.pathname === AUTH_RETURN_PATH &&
    ['code', 'error_code', 'error_description'].some((k) => url.searchParams.has(k))
  if (!failedHash && !failedQuery) return false

  if (failedHash) url.hash = ''
  if (failedQuery) for (const key of QUERY_KEYS) url.searchParams.delete(key)
  window.history.replaceState(window.history.state, '', url.toString())
  return true
}

let recoveryLinkOpened = false

/**
 * Listens from the moment the client exists. supabase-js reports a reset link
 * once, and any component can create the client before the auth store listens;
 * without this the customer would be signed in but never asked for a password.
 */
export function watchForRecoveryLink(client: Pick<SupabaseClient, 'auth'>) {
  client.auth.onAuthStateChange((event) => {
    if (event === 'PASSWORD_RECOVERY') recoveryLinkOpened = true
  })
}

/** True once after a reset link signed the customer in. */
export function takeRecoveryLink(): boolean {
  const opened = recoveryLinkOpened
  recoveryLinkOpened = false
  return opened
}

/** Supabase answers with this code when the CAPTCHA is missing, used or expired. */
export function authErrorMessage(error: unknown): string {
  if (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: unknown }).code === 'captcha_failed'
  ) {
    return 'Please complete the verification box, then try again.'
  }
  return error instanceof Error ? error.message : String(error)
}
