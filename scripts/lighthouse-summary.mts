/**
 * Reports the Lighthouse scores of a CI run: in the log, as notices on the run
 * page, and as a table in the job summary. Run it after `lhci autorun`; Node
 * strips the types itself.
 */
import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const MANIFEST = '.lighthouseci/report/manifest.json'

export interface ManifestEntry {
  url: string
  /** LHCI marks the median run of each page. */
  isRepresentativeRun: boolean
  jsonPath: string
  summary: Record<string, number | null>
}

interface Report {
  audits: Record<string, { numericValue?: number }>
}

const NOT_AVAILABLE = 'n/a'

export function formatScores(
  manifest: ManifestEntry[],
  readReport: (jsonPath: string) => Report = (file) => JSON.parse(readFileSync(file, 'utf8'))
) {
  return manifest
    .filter((entry) => entry.isRepresentativeRun)
    .map((entry) => {
      const { audits } = readReport(entry.jsonPath)
      const score = (category: string) => {
        const value = entry.summary[category]
        return typeof value === 'number' ? String(Math.round(value * 100)) : NOT_AVAILABLE
      }
      const metric = (audit: string, format: (value: number) => string) => {
        const value = audits[audit]?.numericValue
        return typeof value === 'number' ? format(value) : NOT_AVAILABLE
      }
      return {
        page: new URL(entry.url).pathname,
        performance: score('performance'),
        accessibility: score('accessibility'),
        bestPractices: score('best-practices'),
        seo: score('seo'),
        lcp: metric('largest-contentful-paint', (ms) => `${(ms / 1000).toFixed(2)} s`),
        cls: metric('cumulative-layout-shift', (value) => value.toFixed(3)),
        tbt: metric('total-blocking-time', (ms) => `${Math.round(ms)} ms`),
      }
    })
}

function main() {
  if (!existsSync(MANIFEST)) {
    console.log('::error::Lighthouse produced no report, so there are no scores.')
    process.exit(1)
  }
  const rows = formatScores(JSON.parse(readFileSync(MANIFEST, 'utf8')))
  const head = [
    'Page',
    'Performance',
    'Accessibility',
    'Best practices',
    'SEO',
    'LCP',
    'CLS',
    'TBT',
  ]
  const table = [head, head.map(() => '---'), ...rows.map((row) => Object.values(row))]
    .map((cells) => `| ${cells.join(' | ')} |`)
    .join('\n')

  for (const r of rows) {
    console.log(
      `::notice title=Lighthouse ${r.page}::Performance ${r.performance}, accessibility ${r.accessibility}, best practices ${r.bestPractices}, SEO ${r.seo}. LCP ${r.lcp}, CLS ${r.cls}, TBT ${r.tbt}.`
    )
  }
  console.log(table)
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      `## Lighthouse (median of 3 runs)\n\n${table}\n`
    )
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main()
