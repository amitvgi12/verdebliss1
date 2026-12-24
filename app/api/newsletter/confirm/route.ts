import { NextResponse } from 'next/server'
import { createSupabaseAdmin, hasSupabaseAdminEnv } from '@/lib/supabase-admin'
import { isRateLimited } from '@/lib/rate-limit'
import { hashNewsletterConfirmationToken } from '@/lib/newsletter-confirmation'

/** Tokens are 32 random bytes in base64url (43 characters). */
const TOKEN_RE = /^[A-Za-z0-9_-]{24,128}$/

/**
 * Relative on purpose: the CSP (`form-action 'self'`) blocks a form whose
 * redirect leaves the host that the page was opened on.
 */
function redirectHome(outcome: string) {
  // 303: the browser must follow with GET, also after the POST below.
  return new NextResponse(null, { status: 303, headers: { location: `/?newsletter=${outcome}` } })
}

/**
 * The link in the mail opens this page and records nothing. Mail scanners and
 * link previews fetch links on their own, so consent needs the button press
 * (POST). Plain HTML form, no script: it works under the strict CSP.
 */
export async function GET(request: Request) {
  const token = new URL(request.url).searchParams.get('token')?.trim() ?? ''
  if (!TOKEN_RE.test(token)) return redirectHome('invalid')

  return new NextResponse(confirmationPage(token), {
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'referrer-policy': 'no-referrer',
      'x-robots-tag': 'noindex, nofollow',
    },
  })
}

export async function POST(request: Request) {
  if (await isRateLimited(request, 'newsletter_confirm', 20, 60)) {
    return redirectHome('error')
  }

  try {
    const token = String((await request.formData()).get('token') ?? '').trim()
    if (!TOKEN_RE.test(token)) return redirectHome('invalid')
    if (!hasSupabaseAdminEnv()) return redirectHome('unavailable')

    const supabase = createSupabaseAdmin()
    const { data, error } = await supabase
      .from('customer_consents')
      .select('id, confirmation_expires_at')
      .eq('consent_type', 'newsletter')
      .eq('confirmation_token_hash', hashNewsletterConfirmationToken(token))
      .maybeSingle()

    if (error) throw new Error(error.message)
    if (!data) return redirectHome('invalid')

    const expiresAt = Date.parse(String(data.confirmation_expires_at ?? ''))
    if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
      return redirectHome('expired')
    }

    const now = new Date().toISOString()
    const { error: updateError } = await supabase
      .from('customer_consents')
      .update({
        consented: true,
        consented_at: now,
        confirmed_at: now,
        revoked_at: null,
        confirmation_token_hash: null,
        confirmation_expires_at: null,
      })
      .eq('id', data.id)

    if (updateError) throw new Error(updateError.message)
    return redirectHome('confirmed')
  } catch (error) {
    console.error('[newsletter/confirm]', error)
    return redirectHome('error')
  }
}

/** `token` has passed TOKEN_RE, so it holds no character that HTML treats specially. */
function confirmationPage(token: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Confirm your subscription | VerdeBliss</title>
<style>
body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;box-sizing:border-box;background:#f5f1ea;color:#2d3a2e;font:16px/1.6 system-ui,sans-serif}
main{max-width:420px;text-align:center}
h1{font:400 28px/1.25 Georgia,serif;margin:0 0 12px}
p{margin:0 0 24px}
button{border:0;border-radius:8px;background:#2d4a32;color:#fff;font:600 16px system-ui,sans-serif;padding:14px 24px;cursor:pointer}
button:focus-visible{outline:3px solid #2d4a32;outline-offset:3px}
</style>
</head>
<body>
<main>
<h1>Confirm your subscription</h1>
<p>Press the button to receive VerdeBliss emails. If you did not ask for them, close this page and nothing changes.</p>
<form method="post" action="/api/newsletter/confirm">
<input type="hidden" name="token" value="${token}">
<button type="submit">Confirm subscription</button>
</form>
</main>
</body>
</html>`
}
