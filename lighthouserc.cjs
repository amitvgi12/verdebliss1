'use strict'

// Measures a production build on this machine: `npm run build`, then
// `npm run lhci`, which starts and stops the server itself. The CI job does the
// same. It does not measure Vercel previews: they are protected, and the bypass
// secret must not end up in a report (Lighthouse records request headers).
module.exports = {
  ci: {
    collect: {
      numberOfRuns: 3,
      startServerCommand: 'npm run start -- --hostname 127.0.0.1 --port 3000',
      startServerReadyPattern: 'Ready in',
      startServerReadyTimeout: 30000,
      url: [
        'http://127.0.0.1:3000/',
        'http://127.0.0.1:3000/products',
        'http://127.0.0.1:3000/products/bakuchiol-renewal-serum',
        'http://127.0.0.1:3000/account',
        'http://127.0.0.1:3000/quiz',
      ],
      settings: {
        // Neither exists in CI, where failed requests would count as console
        // errors: scripts that only Vercel serves, and the placeholder database.
        blockedUrlPatterns: ['*/_vercel/*', 'https://placeholder.supabase.co/*'],
        onlyCategories: ['performance', 'accessibility', 'best-practices', 'seo'],
        formFactor: 'mobile',
        screenEmulation: {
          mobile: true,
          width: 390,
          height: 844,
          deviceScaleFactor: 3,
          disabled: false,
        },
        throttlingMethod: 'simulate',
        throttling: {
          // Simulated fast 4G / mid-tier mobile — matches P75 CrUX conditions
          rttMs: 40,
          throughputKbps: 10240,
          cpuSlowdownMultiplier: 4,
        },
      },
    },
    assert: {
      // Every entry whose pattern matches a page applies to it.
      assertMatrix: [
        {
          matchingUrlPattern: '.*',
          preset: 'lighthouse:no-pwa',
          assertions: {
            // ── Core Web Vitals (2026 thresholds) ─────────────────────────────
            // LCP ≤ 2500ms → fail CI
            'largest-contentful-paint': ['error', { maxNumericValue: 2500 }],
            // CLS ≤ 0.1 → error
            'cumulative-layout-shift': ['error', { maxNumericValue: 0.1 }],
            // TBT is the lab proxy for INP (no lab INP metric exists).
            // INP ≤ 200ms real-user maps roughly to TBT ≤ 300ms in simulation.
            'total-blocking-time': ['warn', { maxNumericValue: 300 }],
            // ── Supporting metrics ─────────────────────────────────────────────
            'first-contentful-paint': ['warn', { maxNumericValue: 1800 }],
            'speed-index': ['warn', { maxNumericValue: 3400 }],
            interactive: ['warn', { maxNumericValue: 3800 }],
            // ── Category scores ────────────────────────────────────────────────
            'categories:performance': ['warn', { minScore: 0.9 }],
            'categories:accessibility': ['error', { minScore: 0.95 }],
            'categories:best-practices': ['warn', { minScore: 0.9 }],
            'categories:seo': ['warn', { minScore: 0.9 }],
            // ── Preset rules that this site cannot meet as they are ────────────
            // No page uses all of the three shared chunks. Lighthouse estimates no
            // faster load without the unused part, so this only stops a fourth.
            'unused-javascript': ['error', { maxLength: 3 }],
            // Both are on again below, for the pages where they make sense.
            'is-crawlable': 'off',
            'bf-cache': 'off',
          },
        },
        {
          // /account is noindex on purpose.
          matchingUrlPattern: '^(?!.*/account$)',
          assertions: { 'is-crawlable': 'error' },
        },
        {
          // These pages carry a CSP nonce per request, so they are no-store.
          matchingUrlPattern: '^(?!.*/(account|quiz)$)',
          assertions: { 'bf-cache': 'error' },
        },
      ],
    },
    upload: {
      // Reports stay in the workflow run (artifact "lighthouse-report").
      target: 'filesystem',
      outputDir: '.lighthouseci/report',
    },
  },
}
