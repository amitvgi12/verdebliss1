import Link from 'next/link'
import { ArrowRight, XCircle } from 'lucide-react'
import IngredientCard from '@/components/ui/IngredientCard'
import FadeIn from '@/components/ui/FadeIn'

export const revalidate = 3600

export const metadata = {
  title: 'Our Ingredients — Hero Botanicals',
  description:
    'The eight hero ingredients behind every VerdeBliss formula — what they do, where they come from, and the science behind them.',
  alternates: { canonical: 'https://www.verdebliss.com/ingredients' },
}

const HERO_INGREDIENTS = [
  {
    name: 'Bakuchiol',
    desc: 'A plant-based retinol alternative from the Babchi seed. Supports a smoother-looking night ritual with a gentler feel than many retinoid routines.',
    source: 'Karnataka, India',
    role: 'Renewal, anti-ageing',
    roleColor: '#2d4a32',
  },
  {
    name: 'Rose Hip',
    desc: 'Cold-pressed oil rich in essential fatty acids. Helps skin feel soft and look radiant.',
    source: 'Sikkim, India',
    role: 'Brightening, hydration',
    roleColor: '#8f4b32',
  },
  {
    name: 'Green Tea',
    desc: 'EGCG-rich extract used for antioxidant support and a balanced feel on oily or combination skin.',
    source: 'Munnar, India',
    role: 'Antioxidant, sebum control',
    roleColor: '#4a6844',
  },
  {
    name: 'Turmeric',
    desc: 'Curcumin-rich rhizome extract used in traditional beauty rituals for a fresh, even-looking complexion.',
    source: 'Erode, India',
    role: 'Brightening, calming',
    roleColor: '#7a5a0f',
  },
  {
    name: 'Zinc Oxide',
    desc: 'Mineral UV-filter ingredient used in sun-care formulas. See the product page for the SPF evidence status.',
    source: 'Pharmaceutical-grade, USA',
    role: 'SPF, soothing',
    roleColor: '#455c3c',
  },
  {
    name: 'Niacinamide',
    desc: 'Vitamin B3 derivative. Helps pores look refined and skin feel balanced and comfortable.',
    source: 'Synthesised, EU',
    role: 'Pore refinement, barrier',
    roleColor: '#2d4a32',
  },
  {
    name: 'Acai Berry',
    desc: 'Fruit extract paired with bilberry in our Wild Berry Lip Elixir for comfortable, soft-feeling lips.',
    source: 'Brazil',
    role: 'Antioxidant, plumping',
    roleColor: '#6644a0',
  },
  {
    name: 'Shea Butter',
    desc: 'Unrefined shea rich in emollient lipids. Helps cushion dry-feeling skin overnight.',
    source: 'Ghana',
    role: 'Nourishment, barrier support',
    roleColor: '#8f4b32',
  },
]

const NEVER_LIST = [
  'Parabens',
  'Sulphates',
  'Phthalates',
  'Synthetic Fragrance',
  'Mineral Oil',
  'Formaldehyde',
  'Triclosan',
  'Microbeads',
]

export default function IngredientsPage() {
  return (
    <div className="bg-bg">
      {/* Hero */}
      <section className="editorial-hero">
        <div className="editorial-hero__inner">
          <FadeIn>
            <p className="editorial-hero__kicker">EVERY FORMULA. EVERY BOTANICAL.</p>
            <h1 className="editorial-hero__title">Our Ingredients</h1>
            <p className="editorial-hero__copy">
              Eight hero ingredients. For each one, we tell you where it comes from and what it
              does.
            </p>
          </FadeIn>
        </div>
      </section>

      {/* Ingredient grid */}
      <section className="site-container editorial-section">
        <div className="ingredients-grid">
          {HERO_INGREDIENTS.map((ing, i) => (
            <FadeIn key={ing.name} delay={i * 0.05}>
              <article className="ingredient-shell soft-card soft-card-hover">
                <IngredientCard ingredient={ing.name} description={ing.desc} imageHeight={150} />
                <div className="ingredient-shell__meta">
                  <div className="mb-1 text-[12px] font-semibold" style={{ color: ing.roleColor }}>
                    {ing.role}
                  </div>
                  <div className="text-[12px] text-muted">
                    <span className="font-semibold text-light">Source:</span> {ing.source}
                  </div>
                </div>
              </article>
            </FadeIn>
          ))}
        </div>
      </section>

      {/* Forever-no list */}
      <section className="editorial-section editorial-section--tint">
        <div className="site-container">
          <FadeIn>
            <header className="editorial-section-head">
              <p className="label-eyebrow mb-2.5">WHAT YOU&apos;LL NEVER FIND</p>
              <h2 className="h-section">Our forever-no list</h2>
              <p className="mx-auto mt-2 max-w-[500px] text-center text-sm text-muted">
                You will never find these in a VerdeBliss formula. We also do not test on animals.
              </p>
            </header>
          </FadeIn>
          <FadeIn delay={0.1}>
            <ul className="never-grid">
              {NEVER_LIST.map((nope) => (
                <li key={nope} className="never-item">
                  <XCircle size={14} className="shrink-0 text-terra" />
                  {nope}
                </li>
              ))}
            </ul>
          </FadeIn>
        </div>
      </section>

      {/* CTA */}
      <section className="editorial-cta">
        <FadeIn>
          <h2 className="mb-3 font-serif text-[clamp(1.5rem,2.5vw,2rem)] font-normal text-white">
            Find a product built around these
          </h2>
          <p className="mx-auto mb-7 max-w-[440px] text-center text-sm text-white/55">
            Every product page lists the full ingredients. No hidden blends.
          </p>
          <Link href="/products" className="btn-terra">
            Shop the collection <ArrowRight size={15} />
          </Link>
        </FadeIn>
      </section>
    </div>
  )
}
