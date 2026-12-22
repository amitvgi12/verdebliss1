import type { CSSProperties, ReactNode } from 'react'

interface FadeInProps {
  children: ReactNode
  /** Seconds; kept for existing callers, applied as a small stagger offset. */
  delay?: number
  /** Kept for existing callers; every reveal now rises from below. */
  direction?: 'up' | 'left' | 'none'
  className?: string
}

/**
 * A scroll reveal that needs no JavaScript and is visible by default.
 *
 * The previous framer-motion version server-rendered `opacity:0` and, for
 * visitors with `prefers-reduced-motion: reduce`, rendered a different client
 * tree; React does not patch attribute mismatches after hydration, so those
 * visitors (and anyone whose JS failed) were left with invisible sections.
 *
 * Now the markup is identical on server and client. The motion is pure CSS
 * (`.reveal` in globals.css): a scroll-driven animation that only runs where
 * the browser supports `animation-timeline: view()` and the visitor has not
 * asked for reduced motion. Everywhere else the content simply shows.
 */
export default function FadeIn({ children, delay = 0, className }: FadeInProps) {
  const style =
    delay > 0
      ? ({ '--reveal-offset': `${Math.min(delay, 0.3) * 40}%` } as CSSProperties)
      : undefined
  return (
    <div className={className ? `reveal ${className}` : 'reveal'} style={style}>
      {children}
    </div>
  )
}
