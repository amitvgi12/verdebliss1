/* global process, console, fetch, URL */
/**
 * fetch() for the post-deploy scripts.
 *
 * Preview deployments can sit behind Vercel Deployment Protection. With
 * VERCEL_AUTOMATION_BYPASS_SECRET set, requests to `baseUrl` carry the header
 * that lets automation through. A login page is reported as such, instead of as
 * a confusing failure further on.
 */
export function createSiteFetch(baseUrl) {
  const { origin } = new URL(baseUrl)
  const bypass = process.env.VERCEL_AUTOMATION_BYPASS_SECRET?.trim()

  return async function siteFetch(url, init = {}) {
    const headers = { ...init.headers }
    if (bypass && new URL(url).origin === origin) headers['x-vercel-protection-bypass'] = bypass
    const response = await fetch(url, { ...init, headers })
    if (isVercelLogin(response)) {
      fail(
        bypass
          ? 'Vercel Deployment Protection refused VERCEL_AUTOMATION_BYPASS_SECRET. Copy the current value from Vercel → Settings → Deployment Protection.'
          : 'This deployment is behind Vercel Deployment Protection. Create a "Protection Bypass for Automation" secret in Vercel and add it to GitHub as VERCEL_AUTOMATION_BYPASS_SECRET.'
      )
    }
    return response
  }
}

/** Vercel answers for a protected deployment: a redirect to its login, or a 401. */
export function isVercelLogin(response) {
  if (response.redirected && /(^|\.)vercel\.com$/.test(new URL(response.url).hostname)) return true
  // Our own 401 comes through proxy.ts, which always sets x-build-sha.
  return response.status === 401 && !response.headers.get('x-build-sha')
}

/** Prints an error that GitHub also shows on the run page, and stops. */
export function fail(message) {
  console.error(process.env.GITHUB_ACTIONS ? `::error::${message}` : `Error: ${message}`)
  process.exit(1)
}
