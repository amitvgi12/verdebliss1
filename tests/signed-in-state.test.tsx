import { act, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

/** Shared computers: nothing of one customer may be left for the next one. */

type AuthListener = (event: string, session: unknown) => void

const mocks = vi.hoisted(() => ({
  signOut: vi.fn(),
  from: vi.fn(),
  getSession: vi.fn(),
  listener: null as AuthListener | null,
}))

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: mocks.from,
    rpc: vi.fn().mockResolvedValue({ error: null }),
    auth: {
      signOut: mocks.signOut,
      getSession: mocks.getSession,
      onAuthStateChange: (listener: AuthListener) => {
        mocks.listener = listener
        return { data: { subscription: { unsubscribe: vi.fn() } } }
      },
    },
  },
}))

import InvoiceClient from '@/app/account/orders/[id]/invoice/InvoiceClient'
import { GUEST_CHECKOUT_ADDRESS_KEY } from '@/lib/checkout-draft'
import { useAuthStore } from '@/store/authStore'
import { useWishlistStore } from '@/store/wishlistStore'

const SESSION_KEY = 'sb-project-auth-token'
const user = (id: string) => ({ id, email: `${id}@example.com` }) as never

/** A query builder whose final result is controlled by the test. */
function query(result: Promise<unknown>) {
  const builder: Record<string, unknown> = {
    then: (ok: (v: unknown) => unknown, fail: (e: unknown) => unknown) => result.then(ok, fail),
  }
  for (const name of ['select', 'eq', 'order']) builder[name] = () => builder
  for (const name of ['single', 'maybeSingle']) builder[name] = () => result
  return builder
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => (resolve = done))
  return { promise, resolve }
}

beforeEach(async () => {
  vi.clearAllMocks()
  window.localStorage.clear()
  window.sessionStorage.clear()
  mocks.from.mockReturnValue(query(Promise.resolve({ data: null })))
  mocks.getSession.mockResolvedValue({ data: { session: null }, error: null })
  mocks.signOut.mockResolvedValue({ error: null })
  await useAuthStore.getState().init()
  useAuthStore.setState({ user: user('a'), profile: { id: 'a' } as never, loading: false })
  useWishlistStore.setState({ ids: ['serum'] })
  window.sessionStorage.setItem(GUEST_CHECKOUT_ADDRESS_KEY, '{"name":"Asha"}')
  window.localStorage.setItem(SESSION_KEY, '{"access_token":"x"}')
})

describe('sign-out', () => {
  it.each([
    ['an error reply', () => mocks.signOut.mockResolvedValue({ error: new Error('offline') })],
    ['a rejected call', () => mocks.signOut.mockRejectedValue(new Error('offline'))],
  ])('ends the session in this browser even after %s', async (_name, arrange) => {
    arrange()
    await useAuthStore.getState().signOut()

    expect(window.localStorage.getItem(SESSION_KEY)).toBeNull()
    expect(useAuthStore.getState().user).toBeNull()
  })

  it('clears the wishlist and the stored delivery address', async () => {
    await useAuthStore.getState().signOut()

    expect(useWishlistStore.getState().ids).toEqual([])
    expect(window.sessionStorage.getItem(GUEST_CHECKOUT_ADDRESS_KEY)).toBeNull()
  })

  it('does the same when the sign-out happened in another tab', () => {
    mocks.listener?.('SIGNED_OUT', null)

    expect(useWishlistStore.getState().ids).toEqual([])
    expect(window.sessionStorage.getItem(GUEST_CHECKOUT_ADDRESS_KEY)).toBeNull()
  })

  it('keeps a guest wishlist when the guest signs in', () => {
    useAuthStore.setState({ user: null, profile: null })
    mocks.listener?.('SIGNED_IN', { user: user('a') })

    expect(useWishlistStore.getState().ids).toEqual(['serum'])
  })
})

describe('late replies', () => {
  it('ignores a profile that arrives for the previous customer', async () => {
    const reply = deferred<unknown>()
    mocks.from.mockReturnValue(query(reply.promise))
    const pending = useAuthStore.getState().fetchProfile('a')
    useAuthStore.setState({ user: user('b'), profile: null })
    reply.resolve({ data: { id: 'a', full_name: 'Asha' } })
    await pending

    expect(useAuthStore.getState().profile).toBeNull()
  })

  it('ignores a wishlist that arrives after sign-out', async () => {
    const reply = deferred<unknown>()
    mocks.from.mockReturnValue(query(reply.promise))
    const pending = useWishlistStore.getState().load('a')
    await useAuthStore.getState().signOut()
    reply.resolve({ data: [{ product_id: 'toner' }] })
    await pending

    expect(useWishlistStore.getState().ids).toEqual([])
  })

  it('takes the invoice off the screen when the customer signs out', async () => {
    const order = {
      id: 'order-1',
      status: 'Delivered',
      payment_method: 'UPI',
      payment_id: 'pay_1',
      subtotal: 895,
      shipping: 0,
      total: 895,
      created_at: '2026-12-01T00:00:00Z',
      items: [{ id: '1', name: 'Serum', qty: 1, price: 895 }],
      address: {
        name: 'Asha Private',
        email: 'a@example.com',
        phone: '9800011122',
        line1: '12 Lane',
        city: 'Pune',
        state: 'Maharashtra',
        pincode: '411001',
      },
    }
    mocks.from.mockImplementation((table: string) =>
      query(Promise.resolve({ data: table === 'orders' ? order : null }))
    )
    render(<InvoiceClient orderId="order-1" />)
    await waitFor(() => expect(screen.getByText(/Asha Private/)).toBeInTheDocument())

    act(() => useAuthStore.setState({ user: null }))

    expect(screen.queryByText(/Asha Private/)).not.toBeInTheDocument()
    expect(screen.getByText(/sign in to view this invoice/i)).toBeInTheDocument()
  })
})
