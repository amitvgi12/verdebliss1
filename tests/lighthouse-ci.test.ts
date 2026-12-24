import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { formatScores, type ManifestEntry } from '../scripts/lighthouse-summary.mjs'

const root = path.resolve(__dirname, '..')
const { ci } = createRequire(import.meta.url)(path.join(root, 'lighthouserc.cjs'))
const workflow = readFileSync(path.join(root, '.github/workflows/main.yml'), 'utf8')
// The job runs to the next key at the same indent, or to the end of the file.
const job = workflow.match(/^ {2}lighthouse:\n(?:(?: {4}.*| *)(?:\n|$))+/m)?.[0] ?? ''

describe('Lighthouse CI', () => {
  it('measures a server that the job starts itself, not a deployment', () => {
    expect(ci.collect.startServerCommand).toContain('npm run start')
    for (const url of ci.collect.url) expect(new URL(url).hostname).toBe('127.0.0.1')
    expect(job).toContain('npm run build')
    expect(job).not.toContain('deploy-preview')
  })

  it('gets no secret: the report records request headers and anyone can open it', () => {
    expect(job).toContain('lhci autorun')
    expect(job).not.toMatch(/\bsecrets\b/)
    expect(job).not.toContain('BYPASS')
    // The workflow-level env hands this key to every job, so the job blanks it.
    expect(job).toMatch(/TURNSTILE_SECRET_KEY: ''/)
  })

  it('keeps reports in the workflow run instead of on public storage', () => {
    expect(ci.upload.target).toBe('filesystem')
  })
})

describe('Lighthouse rules', () => {
  /** The pages on which a failing audit fails the job. */
  const pagesFailingOn = (audit: string) =>
    ci.collect.url
      .filter((url: string) => {
        const levels = ci.assert.assertMatrix
          .filter((rule: { matchingUrlPattern: string }) =>
            new RegExp(rule.matchingUrlPattern).test(url)
          )
          .map((rule: { assertions: Record<string, unknown> }) => rule.assertions[audit])
        return levels.flat().includes('error')
      })
      .map((url: string) => new URL(url).pathname)

  it('excuses only the pages that cannot pass', () => {
    const pdp = '/products/bakuchiol-renewal-serum'
    expect(pagesFailingOn('is-crawlable')).toEqual(['/', '/products', pdp, '/quiz'])
    expect(pagesFailingOn('bf-cache')).toEqual(['/', '/products', pdp])
  })

  it.each(['largest-contentful-paint', 'cumulative-layout-shift', 'categories:accessibility'])(
    'enforces %s on every page',
    (audit) => expect(pagesFailingOn(audit)).toHaveLength(ci.collect.url.length)
  )
})

describe('Lighthouse summary', () => {
  const entry = (over: Partial<ManifestEntry>): ManifestEntry => ({
    url: 'http://127.0.0.1:3000/quiz',
    isRepresentativeRun: true,
    jsonPath: '/tmp/a.json',
    summary: { performance: 0.915, accessibility: 1, 'best-practices': 0.96, seo: 1 },
    ...over,
  })
  const report = {
    audits: {
      'largest-contentful-paint': { numericValue: 2345.6 },
      'cumulative-layout-shift': { numericValue: 0.0123 },
      'total-blocking-time': { numericValue: 120.4 },
    },
  }

  it('reports the median run of each page', () => {
    const rows = formatScores(
      [entry({ isRepresentativeRun: false, summary: { performance: 0.1 } }), entry({})],
      () => report
    )
    expect(rows).toEqual([
      {
        page: '/quiz',
        performance: '92',
        accessibility: '100',
        bestPractices: '96',
        seo: '100',
        lcp: '2.35 s',
        cls: '0.012',
        tbt: '120 ms',
      },
    ])
  })

  it('says n/a for a score that Lighthouse could not compute, never 0', () => {
    const [row] = formatScores([entry({ summary: { performance: null } })], () => ({ audits: {} }))
    expect(row).toMatchObject({ performance: 'n/a', seo: 'n/a', lcp: 'n/a', cls: 'n/a' })
  })
})
