# Frontend redesign: audit, security baseline and results (December 2026)

Branch: `feat/frontend-redesign`. Scope of this pass: homepage, product listing,
navigation, footer, product card, and the product page.

## 1. Assessment before the redesign

**Stack.** Next.js 16 App Router, React 19, Tailwind v4, Supabase, Razorpay,
Upstash, Resend, with Cloudflare in front of Vercel.

| Finding                                                             | Evidence                                                                                                       | Status                          |
| ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| Visitors with reduced motion saw most homepage sections blank       | `FadeIn` server-rendered `opacity:0`, then rendered a different client tree; React does not patch the mismatch | Fixed                           |
| Page content hidden until JavaScript ran                            | Product page (including its main photo), listing cards 5 to 8, contact page                                    | Fixed                           |
| Newsletter button failed contrast                                   | White on gold, 2.48:1                                                                                          | Fixed                           |
| Cookie dialog had no padding                                        | The un-layered reset in `globals.css` overrides Tailwind's `p-*` and `m-*`                                     | Fixed at the root (section 5)   |
| Product photos shown as thin strips                                 | `object-contain` with 10% inset in wide frames                                                                 | Fixed on cards and product page |
| Phones were sent the desktop product layout until JavaScript loaded | `useIsMobile` reports desktop on the server; the title ran off-screen at 390px                                 | Fixed in CSS                    |
| Generated-looking design                                            | Capital-letter labels over every heading, glass panels, pills, gradients, emoji icons                          | Fixed on in-scope surfaces      |
| Colour tokens disagree                                              | `tailwind.config.ts` and `constants/theme.ts` differ on `terra`, `olive`, `light`                              | Open                            |

## 2. Security baseline

Do not modify these without explicit justification. This redesign changed none of their logic. Checkout and account files had
decorative icons swapped and one clipped badge fixed.

| Control                                         | Location                                                                      |
| ----------------------------------------------- | ----------------------------------------------------------------------------- |
| Cloudflare origin gate, CSP, security headers   | `proxy.ts`, `next.config.ts`                                                  |
| CSRF, rate limiting, Turnstile, client IP trust | `lib/csrf.ts`, `lib/rate-limit.ts`, `lib/turnstile.ts`, `lib/origin-trust.ts` |
| Service-role database access (server only)      | `lib/supabase-admin.ts`                                                       |
| Row-level security and lifecycle triggers       | `supabase/`                                                                   |
| Server-side pricing and order transitions       | `lib/commerce.ts`, `lib/order-state.ts`                                       |
| Payments, webhooks, cron, admin                 | `app/api/**`                                                                  |
| Checkout and sign-in UI                         | `app/checkout/**`, `app/account/**`                                           |
| CI, compliance gate                             | `.github/workflows/**`, `scripts/validate-compliance.mjs`                     |

`components/ui/CookieConsent.tsx` changed in spacing, text size and toggle colour
only. Its wording, defaults and consent logic are the same.

## 3. What changed

- **Tokens:** `app/tokens.css` holds colour, type, space and motion roles. Names
  avoid Tailwind's own, so untouched pages keep their sizes.
- **Homepage:** new composition; same data, links, metadata and JSON-LD.
- **Navigation:** 64px bar, larger wordmark, solid mobile menu.
- **Cards and listing:** full-frame photography, no boxes or shadows.
- **Product page:** full-frame photo; claim evidence as a plain list.
- **Final design review (Unslop):** light findings, mostly in the product page's
  buying column. Text is now 12px or larger, weights are 400 to 600, labels are
  sentence case, and the nested delivery card is flat.
- **Dependencies:** none added or removed; security upgrades are in section 5.

Copy edits: section labels above headings removed; dots and dashes in four
homepage lines replaced with commas or a colon; label capitals set in sentence
case. The full list is at the top of `app/home.css`.

## 4. Test results

| Check                                                    | Result                                                 |
| -------------------------------------------------------- | ------------------------------------------------------ |
| TypeScript                                               | Pass                                                   |
| ESLint (app code)                                        | Pass                                                   |
| Unit tests                                               | 466 of 466                                             |
| Accessibility and end-to-end (local)                     | 23 pass, 7 skipped (need a live URL or webhook secret) |
| axe on home, listing, product, contact at 390 and 1440px | No violations                                          |
| Horizontal overflow at 320, 390 and 1440px               | None                                                   |
| Public routes                                            | All 200                                                |
| Security headers                                         | Present                                                |
| Production build, client-bundle secret scan              | **Not run**: the build requires verified legal data    |
| Visual snapshots                                         | **Not run**: no baselines are committed                |

## 5. Second pass: open items resolved

- **Next.js 16.3.6 to 16.4.6**, plus `sharp`, `semver` and `source-map-js`.
  `npm audit --omit=dev` reports no vulnerabilities.
- **Headline** is now "Read every ingredient before you buy." All eight products
  publish a full INCI list. The share image `public/og/home.jpg` matches.
- **"Zero unsubstantiated claims"** replaced with "Published: evidence status for
  each claim", because some evidence is still under review.
- **Homepage trust and review copy** rewritten in plain words.
- **CSS reset moved into `@layer base`.** Compared on 20 routes at 390 and 1440px.
  Contact form fields, headings and buttons regained their intended spacing.
- **Footer social buttons removed.** They had no destinations. Restore them when
  the profile URLs exist.
- **Emoji replaced** with icons or removed across the UI. Search shows product photos.
- **Checkout summary:** the quantity badge is no longer clipped. No checkout,
  payment or sign-in logic changed.
- **Colour drift** in `tailwind.config.ts` corrected; lint ignores local tool folders.

## 6. Third pass: live review fixes

- **Quiz discount removed.** The quiz showed "Save 10%" and a reduced price, but
  cart and checkout never applied it. It now shows the real total.
- **Wild Berry Lip Elixir** lists acai as well as bilberry, as confirmed by the
  owner. INCI lists run in descending concentration: check the position of acai
  against the printed label.
- **Contact page** no longer says data is never shared; it links to the privacy policy.
- **Sustainability** figures are worded as targets. The 30% water target has no
  published baseline or date.
- **Accessibility:** faint labels and the Our Story timeline fixed; axe is clean on
  every public page at 390 and 1440px.
- **Compare** no longer shows "Low" for unknown stock. **Search** reports no matches.
- **Setup:** `.env.example` no longer ships placeholder values that broke the
  catalogue, and names the correct origin header. README and `.nvmrc` updated.

## 7. Still open

1. **Run the production build in CI before merging.** It needs verified legal data,
   and the Next.js upgrade has only been tested on the development server here.
2. **Not redesigned:** checkout, account, quiz, journal, FAQ, contact, legal and
   brand pages. They share the new navigation, footer and spacing.
3. **Development-only advisories** remain in test and lint tooling. Clearing all of
   them needs a major upgrade of `@lhci/cli`. They do not ship to customers.
