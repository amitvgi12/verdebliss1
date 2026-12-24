import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const auth = vi.hoisted(() => ({
  getSession: vi.fn(),
  signInWithPassword: vi.fn(),
  signUp: vi.fn(),
  resetPasswordForEmail: vi.fn(),
}))

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: () => ({ select: () => ({ eq: () => ({ single: async () => ({ data: null }) }) }) }),
    auth: {
      ...auth,
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: vi.fn() } } }),
    },
  },
}))

import AccountClient from '@/app/account/AccountClient'
import { AUTH_LINK_FAILED_MESSAGE, authErrorMessage, takeUnusedAuthLink } from '@/lib/auth-link'
import { useAuthStore } from '@/store/authStore'

const open = (path: string) => window.history.replaceState(null, '', path)
const currentPath = () => window.location.pathname + window.location.search + window.location.hash

beforeEach(() => {
  vi.clearAllMocks()
  open('/account')
  auth.getSession.mockResolvedValue({ data: { session: null }, error: null })
  auth.signInWithPassword.mockResolvedValue({ data: {}, error: null })
  auth.signUp.mockResolvedValue({ data: { session: null, user: {} }, error: null })
  auth.resetPasswordForEmail.mockResolvedValue({ data: {}, error: null })
  useAuthStore.setState({ user: null, loading: false, initializationError: null })
})

describe('takeUnusedAuthLink', () => {
  it.each([
    ['/checkout#access_token=a&refresh_token=b&type=recovery', '/checkout'],
    ['/account?code=abc', '/account'],
    ['/account?error=access_denied&error_code=otp_expired&keep=1', '/account?keep=1'],
    ['/account#error=access_denied&error_description=expired', '/account'],
  ])('removes the rest of a failed link from %s', (from, to) => {
    open(from)
    expect(takeUnusedAuthLink()).toBe(true)
    expect(currentPath()).toBe(to)
  })

  it.each(['/products?code=abc', '/account', '/account#orders'])('leaves %s alone', (path) => {
    open(path)
    expect(takeUnusedAuthLink()).toBe(false)
    expect(currentPath()).toBe(path)
  })
})

describe('account forms', () => {
  it('explains a link that did not work, until the visitor tries again', async () => {
    open('/account?code=from-another-browser')
    await act(() => useAuthStore.getState().init())
    render(<AccountClient />)
    expect(screen.getByRole('alert')).toHaveTextContent(AUTH_LINK_FAILED_MESSAGE)

    fireEvent.change(screen.getByLabelText('Email address'), { target: { value: 'a@example.com' } })
    fireEvent.click(screen.getByRole('button', { name: 'Forgot your password?' }))
    await screen.findByText(/Password reset email sent/)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('sends the CAPTCHA token once and asks for a new one for the next attempt', async () => {
    vi.stubEnv('NEXT_PUBLIC_TURNSTILE_SITE_KEY', 'site-key')
    let count = 0
    window.turnstile = {
      render: (_node, options) => {
        const id = `token-${++count}`
        setTimeout(() => options.callback?.(id), 0)
        return id
      },
      remove: vi.fn(),
      reset: vi.fn(),
    }
    auth.signInWithPassword.mockResolvedValue({
      data: {},
      error: Object.assign(new Error('captcha protection: request disallowed'), {
        code: 'captcha_failed',
      }),
    })
    render(<AccountClient />)
    fireEvent.change(screen.getByLabelText('Email address'), { target: { value: 'a@example.com' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'secret-password' } })
    await act(() => new Promise((done) => setTimeout(done, 5)))

    fireEvent.click(screen.getByRole('button', { name: 'Sign In' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('complete the verification box')
    await act(() => new Promise((done) => setTimeout(done, 5)))
    fireEvent.click(screen.getByRole('button', { name: 'Forgot your password?' }))
    await waitFor(() => expect(auth.resetPasswordForEmail).toHaveBeenCalled())

    expect(auth.signInWithPassword.mock.calls[0][0].options.captchaToken).toBe('token-1')
    expect(auth.resetPasswordForEmail.mock.calls[0][1].captchaToken).toBe('token-2')
    window.turnstile = undefined
    vi.unstubAllEnvs()
  })

  it('tells a new customer to confirm the email address', async () => {
    render(<AccountClient />)
    fireEvent.click(screen.getByRole('button', { name: 'Sign up free' }))
    fireEvent.change(screen.getByLabelText('Email address'), { target: { value: 'a@example.com' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'secret-password' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create Account' }))
    expect(
      await screen.findByText(/open the confirmation link in this browser/)
    ).toBeInTheDocument()
    expect(auth.signUp.mock.calls[0][0].options.emailRedirectTo).toMatch(/\/account$/)
  })
})

it('keeps other error messages', () => {
  expect(authErrorMessage(new Error('Invalid login credentials'))).toBe('Invalid login credentials')
})
