import { NextResponse } from 'next/server'
import { reportError } from '@/lib/observability'
import { isRateLimited } from '@/lib/rate-limit'

export const dynamic = 'force-dynamic'

const MAX_REPORT_BYTES = 20_000
const MAX_REPORTS = 10

const CSP_REPORT_KEYS = new Set([
  'blocked-uri',
  'body',
  'column-number',
  'disposition',
  'document-uri',
  'effective-directive',
  'line-number',
  'original-policy',
  'referrer',
  'script-sample',
  'source-file',
  'status-code',
  'type',
  'url',
  'violated-directive',
])

/** Reads at most `limit` bytes; null when the body is larger. */
async function readBodyUpTo(request: Request, limit: number): Promise<string | null> {
  if (Number(request.headers.get('content-length')) > limit) return null
  if (!request.body) return ''

  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > limit) {
      await reader.cancel()
      return null
    }
    chunks.push(value)
  }
  return Buffer.concat(chunks).toString('utf8')
}

export async function POST(request: Request) {
  try {
    // Anyone can post here and every report can become an ops alert.
    if (await isRateLimited(request, 'csp_report', 30, 60)) {
      return new NextResponse(null, { status: 204 })
    }

    const raw = await readBodyUpTo(request, MAX_REPORT_BYTES)
    if (raw === null) {
      reportError('csp_report_rejected', { reason: 'payload_too_large' })
      return new NextResponse(null, { status: 204 })
    }

    const payload = raw ? (JSON.parse(raw) as unknown) : null
    const reports = normalizeReports(payload)

    reportError('csp_violation', {
      reports,
      userAgent: request.headers.get('user-agent') ?? null,
    })
  } catch (error) {
    reportError('csp_report_parse_failed', {
      error: error instanceof Error ? error.message : String(error),
    })
  }

  // Keep the endpoint fire-and-forget so browsers do not retry noisy reports.
  return new NextResponse(null, { status: 204 })
}

export function normalizeReports(payload: unknown): unknown[] {
  const reports = Array.isArray(payload)
    ? payload
    : payload && typeof payload === 'object' && 'csp-report' in payload
      ? [(payload as Record<string, unknown>)['csp-report']]
      : [payload]

  return reports.slice(0, MAX_REPORTS).map(sanitizeReport)
}

function sanitizeReport(value: unknown): unknown {
  if (!value || typeof value !== 'object') return value

  const source = value as Record<string, unknown>
  const sanitized: Record<string, unknown> = {}

  for (const [key, raw] of Object.entries(source)) {
    if (!CSP_REPORT_KEYS.has(key)) continue

    if (key === 'body' && raw && typeof raw === 'object') {
      sanitized.body = sanitizeReport(raw)
      continue
    }

    sanitized[key] = sanitizeValue(raw)
  }

  return sanitized
}

function sanitizeValue(value: unknown): unknown {
  if (typeof value !== 'string') return value
  return value.length > 500 ? `${value.slice(0, 500)}...` : value
}
