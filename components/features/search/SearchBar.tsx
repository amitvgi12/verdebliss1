'use client'
import { useState, useRef, useEffect, useId } from 'react'
import { useRouter } from 'next/navigation'
import { motion, AnimatePresence } from 'framer-motion'
import { Search, X, ArrowRight, Clock } from 'lucide-react'
import ProductImage from '@/components/ui/ProductImage'
import { C } from '@/constants/theme'
import { productPath } from '@/lib/seo'
import type { ProductSearchEntry } from '@/types'

const STORAGE_KEY = 'verdebliss-recent-searches'

export default function SearchBar({ products }: { products: ProductSearchEntry[] }) {
  const router = useRouter()
  const [q, setQ] = useState('')
  const [focused, setFocused] = useState(false)
  const [recent, setRecent] = useState<string[]>(() => {
    if (typeof window === 'undefined') return []
    try {
      const stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || '[]')
      return Array.isArray(stored) ? (stored as string[]) : []
    } catch {
      return []
    }
  })
  const inputRef = useRef<HTMLInputElement | null>(null)
  // The header holds two search bars (desktop and mobile), so the id is per bar.
  const inputId = useId()
  const [cursor, setCursor] = useState(-1)

  // Fuzzy match helper
  const fuzzy = (str: string, pattern: string) => {
    const s = str.toLowerCase()
    const p = pattern.toLowerCase()
    let si = 0
    let pi = 0
    let score = 0
    while (si < s.length && pi < p.length) {
      if (s[si] === p[pi]) {
        score++
        pi++
      }
      si++
    }
    return pi === p.length ? score / p.length : 0
  }

  const term = q.trim()
  const results: ProductSearchEntry[] =
    term.length > 1
      ? products
          .filter((p) => fuzzy(`${p.name}${p.category ?? ''}${p.ingredient ?? ''}`, term) > 0.4)
          .slice(0, 6)
      : []

  const saveRecent = (entry: string) => {
    const updated = [entry, ...recent.filter((r: string) => r !== entry)].slice(0, 5)
    setRecent(updated)
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(updated))
      } catch {
        // Ignore storage errors
      }
    }
  }

  const go = (product: ProductSearchEntry) => {
    saveRecent(product.name)
    setQ('')
    setFocused(false)
    router.push(productPath(product))
  }

  const goToSearchResults = (raw: string) => {
    const normalizedTerm = raw.trim()
    if (!normalizedTerm) return
    saveRecent(normalizedTerm)
    setQ('')
    setFocused(false)
    router.push(`/products?q=${encodeURIComponent(normalizedTerm)}`)
  }

  const handleKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') setCursor((c) => Math.min(c + 1, results.length - 1))
    if (e.key === 'ArrowUp') setCursor((c) => Math.max(c - 1, -1))
    if (e.key === 'Enter') {
      e.preventDefault()
      if (cursor >= 0 && results[cursor]) go(results[cursor])
      else goToSearchResults(q)
    }
    if (e.key === 'Escape') {
      setFocused(false)
      setQ('')
    }
  }

  useEffect(() => {
    setCursor(-1)
  }, [q])

  // "No quick match" is all this can claim: the index holds names, categories and
  // ingredients, while /products?q= also searches descriptions, badges and skin
  // types. So the empty state offers that search instead of saying none exist.
  const noMatches = term.length > 1 && results.length === 0
  const showDropdown =
    focused && (results.length > 0 || noMatches || (q.length === 0 && recent.length > 0))

  return (
    <div style={{ position: 'relative', flex: 1, maxWidth: 340 }}>
      {/* The focus ring sits on this pill, not on the input: see .search-field. */}
      <form
        role="search"
        className="search-field"
        onSubmit={(e) => {
          e.preventDefault()
          goToSearchResults(q)
        }}
        style={{
          display: 'flex',
          alignItems: 'center',
          background: '#F2EAE0',
          border: `1px solid ${focused ? C.forest : 'var(--color-edge)'}`,
          borderRadius: 99,
          padding: '8px 16px',
          gap: 8,
          transition: 'border-color 0.2s',
        }}
      >
        <Search size={13} color={C.muted} aria-hidden style={{ flexShrink: 0 }} />
        {/* The data attributes keep password managers from offering a username. */}
        <input
          id={inputId}
          type="search"
          name="q"
          autoComplete="off"
          data-1p-ignore
          data-bwignore
          data-lpignore="true"
          data-form-type="other"
          ref={inputRef}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setTimeout(() => setFocused(false), 180)}
          onKeyDown={handleKey}
          placeholder="Search products, ingredients…"
          aria-label="Search products"
          style={{
            background: 'none',
            border: 'none',
            fontSize: 13,
            color: C.text,
            width: '100%',
            minWidth: 0,
            fontFamily: 'inherit',
          }}
        />
        {q && (
          <button
            type="button"
            aria-label="Clear search"
            // Keeps the focus in the field, so the suggestions stay open.
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              setQ('')
              inputRef.current?.focus()
            }}
            className="search-field__clear"
          >
            <X size={12} color={C.muted} aria-hidden />
          </button>
        )}
      </form>

      <AnimatePresence>
        {showDropdown && (
          <motion.div
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 4 }}
            style={{
              position: 'absolute',
              top: 'calc(100% + 8px)',
              left: 0,
              right: 0,
              background: '#FDFAF6',
              border: `1px solid ${C.border}`,
              borderRadius: 14,
              boxShadow: '0 8px 32px rgba(0,0,0,0.1)',
              overflow: 'hidden',
              zIndex: 200,
            }}
          >
            {q.length === 0 && recent.length > 0 && (
              <>
                <div
                  style={{
                    padding: '8px 16px',
                    fontSize: 12,
                    color: C.muted,
                    fontWeight: 600,
                    borderBottom: `1px solid ${C.border}`,
                  }}
                >
                  RECENT
                </div>
                {recent.map((r: string) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setQ(r)}
                    style={{
                      width: '100%',
                      textAlign: 'left',
                      background: '#FDFAF6',
                      border: 'none',
                      padding: '10px 16px',
                      fontSize: 13,
                      color: C.muted,
                      cursor: 'pointer',
                      borderBottom: `1px solid ${C.border}`,
                      fontFamily: 'inherit',
                    }}
                    onMouseEnter={(e) => (e.currentTarget.style.background = C.bg)}
                    onMouseLeave={(e) => (e.currentTarget.style.background = '#FDFAF6')}
                  >
                    <Clock
                      size={13}
                      aria-hidden
                      style={{ display: 'inline', verticalAlign: '-2px', marginRight: 8 }}
                    />
                    {r}
                  </button>
                ))}
              </>
            )}
            {/* WCAG: aria-live announces results to screen readers */}
            <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
              {results.length > 0
                ? `${results.length} results found`
                : noMatches
                  ? 'No quick matches. Press Enter to search all products.'
                  : ''}
            </div>
            {noMatches && (
              <button
                type="button"
                onClick={() => goToSearchResults(term)}
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 12,
                  padding: '12px 16px',
                  border: 'none',
                  background: '#FDFAF6',
                  textAlign: 'left',
                  fontSize: 13,
                  lineHeight: 1.5,
                  color: C.text,
                  cursor: 'pointer',
                  fontFamily: 'inherit',
                }}
                onMouseEnter={(e) => (e.currentTarget.style.background = C.bg)}
                onMouseLeave={(e) => (e.currentTarget.style.background = '#FDFAF6')}
              >
                <span style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
                  Search all products for “{term}”
                </span>
                <ArrowRight size={12} color={C.muted} aria-hidden style={{ flexShrink: 0 }} />
              </button>
            )}
            {results.length > 0 && (
              <>
                <div
                  style={{
                    padding: '8px 16px',
                    fontSize: 12,
                    color: C.muted,
                    fontWeight: 600,
                    borderBottom: `1px solid ${C.border}`,
                  }}
                >
                  Products
                </div>
                {results.map((p, i) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => go(p)}
                    style={{
                      width: '100%',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 12,
                      padding: '10px 16px',
                      cursor: 'pointer',
                      border: 'none',
                      borderBottom: `1px solid ${C.border}`,
                      background: cursor === i ? C.ivory : '#FDFAF6',
                      textAlign: 'left',
                      fontFamily: 'inherit',
                    }}
                    onMouseEnter={(e) => (e.currentTarget.style.background = C.bg)}
                    onMouseLeave={(e) =>
                      (e.currentTarget.style.background = cursor === i ? C.ivory : '#FDFAF6')
                    }
                  >
                    <div
                      style={{
                        width: 38,
                        height: 38,
                        borderRadius: 9,
                        overflow: 'hidden',
                        flexShrink: 0,
                      }}
                    >
                      <ProductImage product={p} sizes="38px" fit="cover" />
                    </div>
                    <div style={{ flex: 1 }}>
                      <div style={{ fontSize: 13, fontWeight: 500, color: C.text }}>{p.name}</div>
                      {/* No price here: the nav index ships static shells whose
                          price is always 0 (real prices live in Supabase), so
                          the old `hasProductPrice(p)` branch could never be
                          true. Showing a real price would need a live lookup. */}
                      <div style={{ fontSize: 12, color: C.muted }}>{p.category}</div>
                    </div>
                    <ArrowRight size={12} color={C.muted} />
                  </button>
                ))}
              </>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
