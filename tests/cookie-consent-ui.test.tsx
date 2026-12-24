import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import CookieConsent from '@/components/ui/CookieConsent'
import { CONSENT_STORAGE_KEY, openCookiePreferences } from '@/lib/consent'

describe('CookieConsent accessibility', () => {
  beforeEach(() => {
    window.localStorage.clear()
  })

  it('uses native keyboard-accessible switch controls', () => {
    render(<CookieConsent initialOpen />)

    const marketing = screen.getByRole('switch', { name: /marketing preference/i })
    expect(marketing).toBeInstanceOf(HTMLInputElement)
    expect(marketing).not.toBeChecked()

    fireEvent.click(marketing)
    expect(marketing).toBeChecked()

    fireEvent.click(screen.getByRole('button', { name: /save/i }))
    const stored = JSON.parse(window.localStorage.getItem(CONSENT_STORAGE_KEY) ?? '{}')
    expect(stored.marketing).toBe(true)
  })

  it('traps focus, closes on Escape, and restores focus', async () => {
    const opener = document.createElement('button')
    opener.type = 'button'
    opener.textContent = 'Open preferences'
    document.body.appendChild(opener)
    opener.focus()

    render(<CookieConsent initialOpen />)

    const close = screen.getByRole('button', { name: /reject optional and close/i })
    close.focus()
    expect(document.activeElement).toBe(close)

    fireEvent.keyDown(window, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /accept all/i }))

    fireEvent.keyDown(window, { key: 'Escape' })
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: /privacy overview/i })).not.toBeInTheDocument()
    )
    await waitFor(() => expect(document.activeElement).toBe(opener))
    opener.remove()
  })

  it('opens the cookie policy as a modal dialog without breaking Escape handling', async () => {
    render(<CookieConsent initialOpen />)

    fireEvent.click(screen.getByRole('button', { name: /cookie policy/i }))
    expect(screen.getByRole('dialog', { name: /cookie policy/i })).toBeInTheDocument()

    fireEvent.keyDown(window, { key: 'Escape' })
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: /cookie policy/i })).not.toBeInTheDocument()
    )
  })
})

describe('CookieConsent on a first visit', () => {
  beforeEach(() => {
    window.localStorage.clear()
    vi.useFakeTimers()
  })
  afterEach(() => vi.useRealTimers())

  const showBanner = () => {
    render(
      <>
        <input aria-label="Search" />
        <CookieConsent />
      </>
    )
    const input = screen.getByRole('textbox', { name: 'Search' })
    input.focus()
    act(() => vi.advanceTimersByTime(3000))
    return input
  }

  it('appears without taking the focus, and says so to screen readers', () => {
    const input = showBanner()
    expect(screen.getByRole('region', { name: /privacy overview/i })).toBeInTheDocument()
    expect(document.activeElement).toBe(input)
    expect(screen.getByRole('status')).toHaveTextContent(/cookie choices/i)
  })

  it('does not treat Escape elsewhere on the page as an answer', () => {
    const input = showBanner()
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(screen.getByRole('region', { name: /privacy overview/i })).toBeInTheDocument()
    expect(window.localStorage.getItem(CONSENT_STORAGE_KEY)).toBeNull()
  })

  it('keeps optional consent off until the visitor chooses, and Escape inside rejects', () => {
    showBanner()
    expect(window.localStorage.getItem(CONSENT_STORAGE_KEY)).toBeNull()
    expect(screen.getByRole('switch', { name: /marketing preference/i })).not.toBeChecked()
    expect(screen.getByRole('switch', { name: /AI support/i })).not.toBeChecked()

    fireEvent.keyDown(screen.getByRole('button', { name: 'Reject' }), { key: 'Escape' })
    const stored = JSON.parse(window.localStorage.getItem(CONSENT_STORAGE_KEY) ?? '{}')
    expect(stored).toMatchObject({ marketing: false, functional_third_party: false })
  })

  it('becomes a modal dialog when opened from "Cookie preferences"', () => {
    showBanner()
    act(() => openCookiePreferences())
    act(() => vi.advanceTimersByTime(100))
    const dialog = screen.getByRole('dialog', { name: /privacy overview/i })
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(dialog.contains(document.activeElement)).toBe(true)
  })
})
