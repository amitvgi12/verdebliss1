'use client'
import Image from 'next/image'
import Link from 'next/link'
import { useEffect, useState } from 'react'
import { usePathname } from 'next/navigation'
import { motion, AnimatePresence } from 'framer-motion'
import {
  BookOpen,
  CircleHelp,
  Home,
  Menu,
  Search,
  ShoppingBag,
  Sparkles,
  Store,
  User,
  UserRound,
  X,
} from 'lucide-react'
import SearchBar from '@/components/features/search/SearchBar'
import { useCartStore, selectItemCount } from '@/store/cartStore'
import { useFocusTrap } from '@/hooks/useFocusTrap'
import type { ProductSearchEntry } from '@/types'

const LINKS = [
  { path: '/', label: 'Home', icon: Home },
  { path: '/products', label: 'Shop', icon: Store },
  { path: '/quiz', label: 'Skin Quiz', icon: Sparkles },
  { path: '/blog', label: 'Journal', icon: BookOpen },
  { path: '/faq', label: 'FAQ', icon: CircleHelp },
  { path: '/account', label: 'Account', icon: UserRound },
]

export default function Nav({ products }: { products: ProductSearchEntry[] }) {
  const pathname = usePathname()
  const openCart = useCartStore((s) => s.openCart)
  const itemCount = useCartStore(selectItemCount)

  const [menuOpen, setMenuOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)

  const isActive = (path: string) =>
    pathname === path || (path === '/products' && pathname?.startsWith('/products'))

  function closeMobileMenu() {
    menuRef.current?.hidePopover?.()
    setMenuOpen(false)
  }

  const closeMenus = () => {
    closeMobileMenu()
    setSearchOpen(false)
  }

  // WCAG 2.1 SC 2.1.2 + dialog pattern for the overlay mobile menu:
  // trap focus within the menu while open, restore it to the burger on close.
  const menuRef = useFocusTrap<HTMLElement>(menuOpen, closeMobileMenu)

  useEffect(() => {
    const menu = menuRef.current
    if (!menu) return

    const syncMenuState = (event: Event) => {
      const { newState } = event as Event & { newState?: string }
      setMenuOpen(newState === 'open')
    }

    menu.addEventListener('toggle', syncMenuState)
    return () => menu.removeEventListener('toggle', syncMenuState)
  }, [menuRef])

  return (
    <>
      <nav className="sticky top-0 z-[100] border-b border-border bg-bg/95 backdrop-blur-md">
        <div className="site-container flex h-[64px] items-center gap-2 sm:gap-3">
          {/* Logo */}
          {/* Accessible name must contain the visible label text (WCAG 2.5.3
              Label in Name) — voice-control users say what they see. */}
          <Link
            href="/"
            aria-label="VerdeBliss Cosmetics — home"
            onClick={closeMenus}
            className="group flex h-full flex-shrink-0 items-center gap-2.5 text-text transition hover:text-forest"
          >
            <span aria-hidden className="relative flex h-9 w-11 items-center justify-center">
              <Image
                src="/images/logo-mark.png"
                alt=""
                width={52}
                height={42}
                unoptimized
                className="h-9 w-auto object-contain"
              />
            </span>
            <span className="min-w-0 leading-none">
              <span className="block font-serif text-[19px] font-semibold leading-none max-[360px]:text-[16px] sm:text-[21px]">
                VerdeBliss
              </span>{' '}
              <span className="nav-wordmark-sub max-[360px]:hidden">Cosmetics</span>
            </span>
          </Link>

          {/* Desktop nav links — lg+ only: at md the six links left the search
              field about 118px. CSS-driven (no JS hydration mismatch) */}
          <div className="hidden flex-shrink-0 gap-5 lg:mx-5! lg:flex">
            {LINKS.map(({ path, label }) => {
              const active = isActive(path)
              return (
                <Link
                  key={path}
                  href={path}
                  aria-current={active ? 'page' : undefined}
                  onClick={closeMenus}
                  className={`whitespace-nowrap py-1 text-[14px] transition-colors ${
                    active
                      ? 'border-b-2 border-gold font-semibold text-forest'
                      : 'border-b-2 border-transparent font-normal text-muted hover:text-forest'
                  }`}
                >
                  {label}
                </Link>
              )
            })}
          </div>

          {/* Desktop search */}
          <div className="hidden min-w-0 flex-1 lg:block">
            <SearchBar products={products} />
          </div>
          {/* Mobile spacer */}
          <div className="flex-1 lg:hidden" />

          {/* Icon row */}
          <div className="flex flex-shrink-0 items-center gap-2.5 max-[360px]:gap-0 md:gap-3">
            {/* Mobile-only search toggle */}
            <button
              type="button"
              onClick={() => {
                setSearchOpen((o) => !o)
                closeMobileMenu()
              }}
              aria-label="Search"
              className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl border-none bg-transparent lg:hidden"
            >
              <Search size={18} className="text-text" />
            </button>
            <Link
              href="/account"
              aria-label="Account"
              onClick={closeMenus}
              className="flex h-9 w-9 items-center justify-center rounded-xl"
            >
              <User size={18} className="text-text" />
            </Link>
            <button
              type="button"
              onClick={() => {
                closeMenus()
                openCart()
              }}
              aria-label={`Cart, ${itemCount} items`}
              title="Cart"
              className="relative flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl border-none bg-transparent"
            >
              <ShoppingBag size={18} className="text-text" />
              <span className="sr-only">Cart</span>
              <AnimatePresence>
                {itemCount > 0 && (
                  <motion.span
                    key="badge"
                    initial={{ scale: 0 }}
                    animate={{ scale: 1 }}
                    exit={{ scale: 0 }}
                    className="absolute right-[-2px] top-[-2px] flex h-4 w-4 items-center justify-center rounded-full bg-gold text-[9px] font-bold text-white shadow-sm"
                  >
                    {itemCount}
                  </motion.span>
                )}
              </AnimatePresence>
            </button>
            {/* Mobile-only burger */}
            <button
              type="button"
              onClick={() => setSearchOpen(false)}
              aria-label={menuOpen ? 'Close menu' : 'Open menu'}
              aria-expanded={menuOpen}
              aria-haspopup="dialog"
              popoverTarget="mobile-navigation-menu"
              popoverTargetAction="toggle"
              data-testid="mobile-menu-toggle"
              className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl border-none bg-transparent lg:hidden"
            >
              {menuOpen ? (
                <X size={18} className="text-text" />
              ) : (
                <Menu size={18} className="text-text" />
              )}
            </button>
          </div>
        </div>

        {/* Mobile search drawer. Never overflow-hidden (so no height animation):
            the suggestions hang below the field and would be clipped away. */}
        <AnimatePresence>
          {searchOpen && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="border-t border-border lg:hidden"
            >
              <div className="px-4 py-2.5">
                <SearchBar products={products} />
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </nav>

      {/* Mobile menu: a solid paper panel (the glass treatment it replaced
          fought the brand's paper surfaces and dropped text contrast). Spacing
          lives in the nav-menu classes in globals.css because the un-layered
          global reset zeroes Tailwind's layered p-/m- utilities. */}
      <aside
        ref={menuRef}
        id="mobile-navigation-menu"
        popover="auto"
        role="dialog"
        aria-modal="true"
        aria-label="Navigation menu"
        data-testid="mobile-navigation-menu"
        className="nav-menu lg:hidden"
      >
        <div className="nav-menu__head">
          <p className="nav-menu__title">Explore VerdeBliss</p>
          {/* Explicit close button — keyboard users can close without navigating */}
          <button
            type="button"
            onClick={closeMobileMenu}
            popoverTarget="mobile-navigation-menu"
            popoverTargetAction="hide"
            aria-label="Close navigation menu"
            className="nav-menu__close"
          >
            <X size={18} />
          </button>
        </div>
        <ul className="nav-menu__list">
          {LINKS.map(({ path, label, icon: Icon }) => {
            const active = isActive(path)
            return (
              <li key={path}>
                <Link
                  href={path}
                  aria-current={active ? 'page' : undefined}
                  onClick={closeMenus}
                  className="nav-menu__link"
                >
                  <Icon size={18} aria-hidden />
                  <span>{label}</span>
                </Link>
              </li>
            )
          })}
        </ul>
      </aside>
    </>
  )
}
