import type { ProductSearchEntry } from '@/types'

/** Shorter words differ by one letter too often for a typo guess to mean much. */
const MIN_TYPO_LENGTH = 5

/** Lower-case words without accents or punctuation: "Rose-Hip" → ["rose", "hip"]. */
function toWords(text: string): string[] {
  return text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
}

/**
 * What a search word may start with: the text from each word to the end of its
 * field, without spaces. So "ser" finds "Serum" and "rosehip" finds "Rose Hip",
 * but letters from the middle of a word, or from two fields, never match.
 */
function wordStarts(product: ProductSearchEntry): string[] {
  return [product.name, product.category, product.ingredient].flatMap((field) => {
    const words = toWords(field ?? '')
    return words.map((_, index) => words.slice(index).join(''))
  })
}

/** True when one wrong, missing, extra or swapped letter separates `a` and `b`. */
function isOneTypoApart(a: string, b: string): boolean {
  let start = 0
  while (start < a.length && a[start] === b[start]) start++
  const [restA, restB] = [a.slice(start), b.slice(start)]
  return (
    restA.slice(1) === restB.slice(1) ||
    restA === restB.slice(1) ||
    restA.slice(1) === restB ||
    (restA.length > 1 &&
      restA[0] === restB[1] &&
      restA[1] === restB[0] &&
      restA.slice(2) === restB.slice(2))
  )
}

function startsWithTypo(text: string, word: string): boolean {
  if (word.length < MIN_TYPO_LENGTH) return false
  return [-1, 0, 1].some((extra) => isOneTypoApart(word, text.slice(0, word.length + extra)))
}

/**
 * Products in which every word of `term` starts a word. Only when there are
 * none does a word count with one typo in it ("bakuchol", "moisturizer").
 */
export function searchProducts(products: ProductSearchEntry[], term: string): ProductSearchEntry[] {
  const words = toWords(term)
  if (words.length === 0) return []

  const matching = (matches: (text: string, word: string) => boolean) =>
    products.filter((product) => {
      const starts = wordStarts(product)
      return words.every((word) => starts.some((text) => matches(text, word)))
    })

  const exact = matching((text, word) => text.startsWith(word))
  return exact.length > 0
    ? exact
    : matching((text, word) => text.startsWith(word) || startsWithTypo(text, word))
}
