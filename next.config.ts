import type { NextConfig } from 'next'
import { createRequire } from 'node:module'
import path from 'node:path'

const require = createRequire(import.meta.url)
const hasSentryPackage = canResolvePackage('@sentry/nextjs')
const sentryStubPath = path.resolve(process.cwd(), 'lib/sentry-stub.ts')
const sentryTurbopackStub = './lib/sentry-stub.ts'

/**
 * CSP is set in proxy.ts (route-aware: per-request nonce on always-dynamic
 * routes, 'unsafe-inline' on static/ISR routes whose cached HTML cannot embed a
 * per-request nonce — see `requiresScriptNonce`). Static headers stay here.
 *
 * JSON-LD is emitted INLINE via <StructuredData> (escaped with safeJsonLd), so
 * it is covered by the route-aware script policy — never an external ld+json
 * src, which crawlers ignore. Razorpay's iframe checkout runs at checkout.razorpay.com
 * — its own scripts don't need our CSP nonce because they execute in their own
 * iframe origin.
 */
const nextConfig: NextConfig = {
  images: {
    formats: ['image/avif', 'image/webp'],
    deviceSizes: [320, 420, 640, 750, 828, 1080, 1200, 1600, 1920],
    imageSizes: [32, 48, 64, 96, 128, 256, 384],
    remotePatterns: supabaseImagePatterns(),
  },
  poweredByHeader: false,
  reactStrictMode: true,
  turbopack: {
    root: process.cwd(),
    ...(hasSentryPackage ? {} : { resolveAlias: { '@sentry/nextjs': sentryTurbopackStub } }),
  },

  webpack(config) {
    if (!hasSentryPackage) {
      config.resolve ??= {}
      config.resolve.alias ??= {}
      config.resolve.alias['@sentry/nextjs'] = sentryStubPath
    }
    return config
  },

  async redirects() {
    return [
      {
        // The product is "Botanical Mineral Sun Shield" and its copy states
        // that independent SPF evidence is still in review — but the old slug
        // asserted "SPF 50" in the URL, the sitemap, and every shared link.
        // Permanent so the indexed claim is replaced rather than duplicated.
        source: '/products/botanical-spf-50-shield',
        destination: '/products/botanical-mineral-sun-shield',
        permanent: true,
      },
    ]
  },

  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          // X-XSS-Protection is deprecated and, in older browsers, can
          // introduce vulnerabilities. CSP (set in proxy.ts) replaces it.
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          {
            key: 'Permissions-Policy',
            value: [
              'accelerometer=()',
              'autoplay=()',
              'camera=()',
              'display-capture=()',
              'encrypted-media=()',
              'fullscreen=(self)',
              'geolocation=()',
              'gyroscope=()',
              'magnetometer=()',
              'microphone=()',
              'midi=()',
              'payment=(self "https://checkout.razorpay.com")',
              'picture-in-picture=()',
              'publickey-credentials-get=()',
              'sync-xhr=()',
              'usb=()',
              'xr-spatial-tracking=()',
              'interest-cohort=()',
            ].join(', '),
          },
          {
            key: 'Strict-Transport-Security',
            value: 'max-age=63072000; includeSubDomains; preload',
          },
          { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
          { key: 'Cross-Origin-Resource-Policy', value: 'same-site' },
          { key: 'X-Permitted-Cross-Domain-Policies', value: 'none' },
          { key: 'X-DNS-Prefetch-Control', value: 'off' },
        ],
      },
      {
        source: '/images/(.*)',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
      },
      {
        source: '/products',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, s-maxage=3600, stale-while-revalidate=86400',
          },
        ],
      },
      {
        source: '/products/:path*',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, s-maxage=3600, stale-while-revalidate=86400',
          },
        ],
      },
    ]
  },
}

export default nextConfig

/**
 * Only public files of THIS project's Supabase storage may go through the image
 * optimiser. A `*.supabase.co` wildcard would let anyone with a free Supabase
 * project serve and resize their own images from our domain, at our cost.
 */
function supabaseImagePatterns(): NonNullable<NonNullable<NextConfig['images']>['remotePatterns']> {
  try {
    const { protocol, hostname } = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? '')
    if (protocol !== 'https:') return []
    return [{ protocol: 'https', hostname, pathname: '/storage/v1/object/public/**' }]
  } catch {
    return []
  }
}

function canResolvePackage(pkg: string): boolean {
  try {
    require.resolve(pkg)
    return true
  } catch {
    return false
  }
}
