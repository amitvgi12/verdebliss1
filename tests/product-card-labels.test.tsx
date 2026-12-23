import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import ProductCard from '@/components/ui/ProductCard'
import type { Product } from '@/types'

const PRODUCT: Product = {
  id: '1',
  slug: 'bakuchiol-renewal-serum',
  name: 'Bakuchiol Renewal Serum',
  category: 'Serum',
  price: 1495,
  description: 'Plant-based night serum.',
  ingredient: 'Bakuchiol',
  bg_color: '#EBF0E9',
  stock: 10,
} as Product

afterEach(cleanup)

// Browser checks run against a catalogue without prices, where the purchase
// button is disabled and skipped, so its states are covered here.
describe('product card spoken labels (WCAG 2.5.3 Label in Name)', () => {
  it.each([
    ['in stock', PRODUCT, /add to cart/i],
    ['sold out', { ...PRODUCT, stock: 0 }, /sold out/i],
    ['without a price', { ...PRODUCT, price: 0 }, /unavailable/i],
  ])('contain the visible text when %s', (_state, product, purchase) => {
    render(<ProductCard product={product} />)

    const controls = [...screen.getAllByRole('button'), ...screen.getAllByRole('link')].filter(
      (el) => el.textContent?.trim()
    )
    expect(controls.some((el) => purchase.test(el.textContent ?? ''))).toBe(true)

    for (const el of controls) {
      const name = el.getAttribute('aria-label') ?? el.textContent ?? ''
      expect(name.toLowerCase()).toContain(el.textContent?.trim().toLowerCase())
      expect(name).toContain(PRODUCT.name)
    }
  })
})
