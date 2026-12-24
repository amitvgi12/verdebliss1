import Image from 'next/image'
import Link from 'next/link'
import { ArrowRight, CheckCircle2, Leaf, ShieldCheck, Truck } from 'lucide-react'
import ProductCard from '@/components/ui/ProductCard'
import { INGREDIENT_IMAGES } from '@/components/ui/IngredientCard'
import NewsletterForm from '@/components/features/newsletter/NewsletterForm'
import NewsletterOutcome from '@/components/features/newsletter/NewsletterOutcome'
import FadeIn from '@/components/ui/FadeIn'
import { getProductsServer } from '@/lib/products-server'
import { TRUST_METRICS } from '@/constants/trust'
import { FREE_SHIPPING_THRESHOLD } from '@/constants/shipping'
import { COD_MAX_TOTAL } from '@/constants/checkout'
import { InlineStructuredData } from '@/lib/structured-data'
import { organizationJsonLd, websiteJsonLd } from '@/lib/site-schema'
import { featuredItemListJsonLd } from '@/lib/seo'
import type { Metadata } from 'next'
import './home.css'

export const revalidate = 3600

export const metadata: Metadata = {
  title: { absolute: 'VerdeBliss — Botanical Skincare India' },
  description:
    'Premium botanical skincare from India. INCI-first formulas for every skin type. Free shipping above ₹499.',
  openGraph: {
    type: 'website',
    locale: 'en_IN',
    url: 'https://www.verdebliss.com',
    siteName: 'VerdeBliss',
    title: 'VerdeBliss — Botanical Skincare India',
    description: 'Premium botanical skincare. INCI-first formulas for every skin type.',
    images: [
      { url: '/og/home.jpg', width: 1200, height: 630, alt: 'VerdeBliss botanical skincare' },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    site: '@verdebliss',
    title: 'VerdeBliss — Botanical Skincare India',
    description: 'Premium botanical skincare. INCI-first formulas.',
    images: ['/og/home.jpg'],
  },
  alternates: { canonical: 'https://www.verdebliss.com' },
}

const INGREDIENTS = [
  {
    name: 'Bakuchiol',
    desc: 'Plant-based retinol alternative for a gentle-feeling night renewal ritual.',
  },
  { name: 'Rose Hip', desc: 'A vitamin-rich oil profile for barrier comfort and visible glow.' },
  { name: 'Green Tea', desc: 'Polyphenol-rich antioxidant support for oily and combination skin.' },
  { name: 'Turmeric', desc: 'A brightening botanical used in Indian rituals for generations.' },
  {
    name: 'Zinc Oxide',
    desc: 'Mineral UV-filter ingredient used in sun-care formulas; product-level SPF documentation is published when verified.',
  },
  { name: 'Shea Butter', desc: 'A cushiony emollient for overnight barrier nourishment.' },
]

const TRUST_CARDS = [
  {
    icon: ShieldCheck,
    title: 'The full list, on every product',
    copy: 'Each product page carries the complete INCI list, safety notes, patch-test advice, and how long it keeps after opening.',
  },
  {
    icon: Leaf,
    title: 'Named actives, not vague promises',
    copy: 'Every formula is built around a named ingredient and the skin types it suits, never a loose “natural” label.',
  },
  {
    icon: Truck,
    title: 'Clear delivery and payment',
    copy: `Free shipping above ₹${FREE_SHIPPING_THRESHOLD}. Pay online, or by cash on delivery up to ₹${COD_MAX_TOTAL.toLocaleString('en-IN')}.`,
  },
]

const ROUTINES = [
  {
    label: 'AM ritual',
    title: 'Cleanse, treat, protect',
    copy: 'Turmeric cleanser, niacinamide support, and mineral SPF for pollution-heavy Indian mornings.',
    href: '/products?cat=SPF',
  },
  {
    label: 'PM ritual',
    title: 'Repair, replenish, seal',
    copy: 'Bakuchiol renewal layered with rose hip or shea butter for a calmer overnight routine.',
    href: '/products?cat=Serum',
  },
  {
    label: 'Sensitive skin',
    title: 'Calm barrier routine',
    copy: 'Low-friction textures, transparent allergens, and patch-test guidance before active use.',
    href: '/products?skin=Sensitive',
  },
]

const PRINCIPLES = [
  { value: 'INCI', label: 'Full disclosure' },
  { value: 'Published', label: 'Evidence status for each claim' },
  { value: '14 days', label: 'Return window' },
  { value: 'Verified', label: 'Review standard' },
]

export default async function Home() {
  const products = await getProductsServer()
  const featured = products.slice(0, 4)

  return (
    <div className="home">
      {/* Inline JSON-LD (data block needs no nonce on this ISR route). Declares
          the Organization + WebSite once on the homepage and lists featured PDPs. */}
      <InlineStructuredData
        data={[organizationJsonLd(), websiteJsonLd(), featuredItemListJsonLd(featured)]}
      />

      {/* Filled in the browser after a visit to the newsletter confirmation link. */}
      <NewsletterOutcome />

      {/* ── Hero: the serum on its forest plinth, the promise beside it ── */}
      <section className="home-hero" aria-labelledby="home-hero-title">
        <div className="home-hero__copy">
          <h1 id="home-hero-title" className="home-hero__title">
            Read every ingredient before you buy.
          </h1>
          <p className="home-hero__lede">
            Botanical skincare from India, with the full INCI list on every product page.
          </p>
          <div className="home-hero__actions">
            <Link href="/products" className="home-btn home-btn--primary">
              Shop the Collection
            </Link>
            <Link href="/quiz" className="home-btn home-btn--quiet">
              Take Skin Quiz
            </Link>
          </div>
        </div>

        <figure className="home-hero__stage">
          {/* LCP element: optimized (AVIF/WebP, right-sized srcset) and
              fetchpriority=high so the preload wins bandwidth on mobile.
              Keep this the ONLY priority image in the initial viewport —
              a second image preload measurably delays LCP on 4G. */}
          <div className="home-hero__photo">
            <Image
              src="/images/products/serum.webp"
              alt="VerdeBliss Bakuchiol Renewal Serum — glass dropper bottle with plant-derived bakuchiol retinol alternative"
              width={599}
              height={900}
              loading="eager"
              fetchPriority="high"
              sizes="(max-width: 960px) 70vw, 420px"
            />
          </div>
          <figcaption className="home-hero__caption">
            <Link href="/products/bakuchiol-renewal-serum">Bakuchiol Renewal Serum</Link>
            <span>Full INCI listed</span>
          </figcaption>
        </figure>
      </section>

      {/* ── The collection: the products lead ──────────────────── */}
      <section className="home-section home-collection" aria-labelledby="home-collection-title">
        <div className="home-container">
          {/* No reveal on the heading: it can sit in the first viewport on
              tall screens, and a hidden start would delay LCP measurement. */}
          <header className="home-split-head">
            <h2 id="home-collection-title" className="home-h2">
              The Collection
            </h2>
            <p className="home-lead">{TRUST_METRICS.collectionCopy}</p>
          </header>
          {/* No priority on collection cards: the grid sits below the fold on
              mobile, and its preload was competing with the hero LCP image. */}
          <div className="home-collection__grid">
            {featured.map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </div>
          <div className="home-collection__foot">
            <ul className="home-collection__proofs" aria-label="Trust highlights">
              {TRUST_METRICS.heroProofs.map((proof) => (
                <li key={proof}>{proof}</li>
              ))}
            </ul>
            <Link href="/products" className="home-btn home-btn--quiet">
              Explore the full collection
            </Link>
          </div>
        </div>
      </section>

      {/* ── Rituals: three routines as rows on the forest band ─── */}
      <section className="home-band home-rituals" aria-labelledby="home-rituals-title">
        <div className="home-container home-rituals__grid">
          <FadeIn className="home-rituals__head">
            <h2 id="home-rituals-title" className="home-h2">
              Morning, evening, or sensitive-skin care.
            </h2>
            <p className="home-lead">
              Every skin concern has a routine. Start with the step that matters most to you, in the
              order that works for your skin.
            </p>
          </FadeIn>
          <ul className="home-rituals__rows">
            {ROUTINES.map((routine) => (
              <li key={routine.title}>
                <Link href={routine.href} className="home-ritual">
                  <span className="home-ritual__label">{routine.label}</span>
                  <div className="home-ritual__body">
                    <h3 className="home-ritual__title">{routine.title}</h3>
                    <p className="home-ritual__copy">{routine.copy}</p>
                  </div>
                  <span className="home-ritual__go">
                    Explore products <ArrowRight size={16} aria-hidden />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* ── Ingredients: the botanicals, photographed ──────────── */}
      <section className="home-section home-ingredients" aria-labelledby="home-ingredients-title">
        <div className="home-container">
          <header className="home-split-head">
            <h2 id="home-ingredients-title" className="home-h2">
              Nature&apos;s Finest Ingredients
            </h2>
            <p className="home-lead">
              Every formula begins with carefully sourced botanical ingredients and a full INCI
              trail you can inspect.
            </p>
          </header>
          <FadeIn>
            <ul className="home-ingredients__grid">
              {INGREDIENTS.map((ing) => (
                <li key={ing.name} className="home-ingredient">
                  <div className="home-ingredient__photo">
                    {INGREDIENT_IMAGES[ing.name] && (
                      <Image
                        src={INGREDIENT_IMAGES[ing.name]}
                        alt={`${ing.name} botanical ingredient`}
                        fill
                        sizes="(max-width: 640px) 92vw, (max-width: 1024px) 45vw, 420px"
                      />
                    )}
                  </div>
                  <h3 className="home-ingredient__name">{ing.name}</h3>
                  <p className="home-ingredient__desc">{ing.desc}</p>
                </li>
              ))}
            </ul>
          </FadeIn>
        </div>
      </section>

      {/* ── Philosophy: the four standards, set as facts ───────── */}
      <section className="home-section home-philosophy" aria-labelledby="home-philosophy-title">
        <div className="home-container home-philosophy__grid">
          <FadeIn className="home-philosophy__copy">
            <h2 id="home-philosophy-title" className="home-h2">
              Beauty that honours the earth
            </h2>
            <p className="home-body">{TRUST_METRICS.philosophyCopy}</p>
            <ul className="home-philosophy__links" aria-label="Proof pages">
              {TRUST_METRICS.proofLinks.map((item) => (
                <li key={item.href}>
                  <Link href={item.href}>
                    {item.label} <ArrowRight size={16} aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          </FadeIn>
          <dl className="home-philosophy__facts">
            {PRINCIPLES.map((item) => (
              <div key={item.value} className="home-philosophy__fact">
                <dt>{item.value}</dt>
                <dd>{item.label}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {/* ── Newsletter: a change of paper, the form beside its offer ── */}
      <section className="home-newsletter" aria-labelledby="home-newsletter-title">
        <div className="home-container home-newsletter__grid">
          <div>
            <h2 id="home-newsletter-title" className="home-h2 home-h2--s">
              Subscribe &amp; earn 50 bonus points
            </h2>
            <p className="home-body">
              New launches, rituals, and exclusive offers, delivered to your inbox. No spam, ever.
            </p>
          </div>
          <NewsletterForm />
        </div>
      </section>

      {/* ── Close: why the store can be trusted, as plain rows ─── */}
      <section className="home-section home-trust" aria-labelledby="home-trust-title">
        <div className="home-container home-trust__grid">
          <FadeIn className="home-trust__head">
            <h2 id="home-trust-title" className="home-h2">
              Luxury that can survive scrutiny.
            </h2>
            <p className="home-lead">
              Ingredient transparency, verified reviews, secure checkout, and a clear returns
              policy: the kind of trust that holds up to a second look.
            </p>
          </FadeIn>
          <div className="home-trust__rows">
            {TRUST_CARDS.map(({ icon: Icon, title, copy }) => (
              <article key={title} className="home-trust__row">
                <h3 className="home-trust__title">
                  <Icon size={20} aria-hidden />
                  {title}
                </h3>
                <p className="home-body">{copy}</p>
              </article>
            ))}
            <article className="home-trust__row">
              <h3 className="home-trust__title">
                <CheckCircle2 size={20} aria-hidden />
                Praise should be earned
              </h3>
              <div>
                <p className="home-body">
                  A review appears only after we have verified the purchase and approved it. Until
                  the first ones arrive, we say so instead of showing a star rating.
                </p>
                <ul className="home-trust__standards" aria-label="Verified review standard">
                  {TRUST_METRICS.reviewStandards.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            </article>
          </div>
        </div>
      </section>
    </div>
  )
}
