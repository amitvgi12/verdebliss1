import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import SearchBar from '@/components/features/search/SearchBar'
import { PRODUCT_SEARCH_INDEX } from '@/constants/products'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))

/** Types into the real search bar and returns the product names it suggests. */
async function suggestionsFor(term: string): Promise<string[]> {
  render(<SearchBar products={PRODUCT_SEARCH_INDEX} />)
  const input = screen.getByRole('searchbox', { name: 'Search products' })
  fireEvent.focus(input)
  fireEvent.change(input, { target: { value: term } })
  // Either suggestions or the "search all products" row; both mean it has settled.
  await waitFor(() =>
    expect(screen.getByRole('status').textContent).toMatch(/results found|No quick matches/)
  )
  return PRODUCT_SEARCH_INDEX.map((p) => p.name).filter((name) => screen.queryByText(name))
}

const SERUMS = ['Bakuchiol Renewal Serum', 'Niacinamide Pore Serum']

describe('header search suggestions', () => {
  beforeEach(() => window.localStorage.clear())

  it.each([
    ['serum', SERUMS],
    ['SERUM ', SERUMS],
    ['ser', SERUMS],
    ['spf', ['Botanical Mineral Sun Shield']],
    ['zinc', ['Botanical Mineral Sun Shield']],
    ['toner', ['Green Tea Clarity Toner']],
    ['lip', ['Wild Berry Lip Elixir']],
    ['shea cream', ['Shea Butter Night Cream']],
    ['cream shea', ['Shea Butter Night Cream']],
  ])('"%s" suggests only products with those words', async (term, expected) => {
    expect((await suggestionsFor(term)).sort()).toEqual([...expected].sort())
  })

  it.each([
    ['rosehip', 'Rose Hip Glow Moisturiser'],
    ['rose-hip', 'Rose Hip Glow Moisturiser'],
    ['greentea', 'Green Tea Clarity Toner'],
  ])('"%s" is found however its words are joined', async (term, expected) => {
    expect(await suggestionsFor(term)).toEqual([expected])
  })

  it.each([
    ['bakuchol', ['Bakuchiol Renewal Serum']],
    ['nicainamide', ['Niacinamide Pore Serum']],
    ['moisturizer', ['Rose Hip Glow Moisturiser', 'Shea Butter Night Cream']],
  ])('"%s" still finds the product despite one wrong letter', async (term, expected) => {
    expect((await suggestionsFor(term)).sort()).toEqual([...expected].sort())
  })

  it.each(['retinol', 'erum', 'serum toner', '--', 'tea bakuchiol'])(
    '"%s" suggests nothing and offers the full search',
    async (term) => {
      expect(await suggestionsFor(term)).toEqual([])
      expect(screen.getByText(/Search all products for/)).toBeInTheDocument()
    }
  )
})
