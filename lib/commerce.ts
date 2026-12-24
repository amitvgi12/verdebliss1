import crypto from 'node:crypto'
import { getShippingCost } from '@/constants/shipping'
import { COD_MAX_TOTAL } from '@/constants/checkout'
import { MAX_CART_ITEM_QTY } from '@/constants/cart'
import { pointsForSubtotal } from '@/lib/loyalty'
import { hasProductPrice } from '@/lib/pricing'
import { isValidEmail } from '@/lib/email'
import { PublicError } from '@/lib/public-error'
import { reportError } from '@/lib/observability'
import type { Product } from '@/types'
import { createSupabaseAdmin, hasSupabaseAdminEnv } from '@/lib/supabase-admin'

// Re-export for back-compat with existing server-side callers that import
// COD_MAX_TOTAL from this module. New imports should use '@/constants/checkout'.
export { COD_MAX_TOTAL }

// COD cap is defined in constants/checkout.ts (client+server safe) and
// re-exported above for back-compat.
export const CURRENCY = 'INR'

/**
 * Error subclass for checkout failures whose message is safe to surface to the
 * customer — address/cart validation, out-of-stock, expired session. The API
 * route catch blocks echo `error.message` ONLY for this class; every other
 * thrown Error falls back to a generic message, so internal details (raw
 * Supabase/DB errors, Razorpay API descriptions, env/config identifiers) can
 * never reach customer-facing output.
 */
export class CheckoutValidationError extends PublicError {
  constructor(message: string) {
    super(message)
    this.name = 'CheckoutValidationError'
  }
}

export interface CheckoutAddress {
  name: string
  email: string
  phone: string
  line1: string
  line2?: string
  city: string
  state: string
  pincode: string
}

export interface IncomingCartItem {
  id: string
  qty: number
}

export interface NormalizedCartItem {
  id: string
  name: string
  price: number
  qty: number
  ingredient?: string
  emoji?: string
  bg_color?: string
  image_url?: string | null
}

export interface CartTotals {
  subtotal: number
  shipping: number
  total: number
  pointsToEarn: number
}

export interface CheckoutSession {
  id: string
  user_id: string | null
  status: 'pending' | 'completed' | 'expired' | 'failed' | string
  razorpay_order_id: string
  receipt: string
  subtotal: number
  shipping: number
  total: number
  amount_paise: number
  currency: string
  cart_snapshot: NormalizedCartItem[]
  address: CheckoutAddress
  expires_at: string | null
  completed_order_id: string | null
  payment_id: string | null
}

interface RazorpayOrder {
  id: string
  amount: number
  currency: string
  receipt: string
}

interface RazorpayPayment {
  id: string
  amount: number
  currency: string
  order_id: string
  status: string
  captured?: boolean
  method?: string | null
  /** Unix time in seconds at which the customer started this payment. */
  created_at?: number | null
}

const RAZORPAY_METHOD_LABELS: Record<string, string> = {
  upi: 'UPI',
  card: 'Card',
  netbanking: 'Net Banking',
  wallet: 'Wallet',
  emi: 'EMI',
  paylater: 'Pay Later',
}

const PHONE_RE = /^\d{10}$/
const PIN_RE = /^\d{6}$/
// Generous for real addresses; they bound what is stored, mailed and hashed.
const ADDRESS_FIELD_LIMITS: ReadonlyArray<[keyof CheckoutAddress, string, number]> = [
  ['name', 'Full name', 120],
  ['line1', 'Address line 1', 200],
  ['line2', 'Address line 2', 200],
  ['city', 'City', 80],
  ['state', 'State', 80],
]
export const PRODUCT_CATALOGUE_UNAVAILABLE_MESSAGE =
  'Product catalogue unavailable. Please try again shortly.'

function asText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100
}

function requireSupabaseAdmin() {
  if (!hasSupabaseAdminEnv()) {
    throw new Error('Commerce persistence is not configured')
  }
  return createSupabaseAdmin()
}

function nowPlusMinutes(minutes: number): string {
  return new Date(Date.now() + minutes * 60_000).toISOString()
}

function parseNumber(value: unknown): number {
  const num = Number(value)
  return Number.isFinite(num) ? num : 0
}

export function validateAddress(raw: unknown): CheckoutAddress {
  const source = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const address: CheckoutAddress = {
    name: asText(source.name),
    email: asText(source.email).toLowerCase(),
    phone: asText(source.phone).replace(/\s/g, ''),
    line1: asText(source.line1),
    line2: asText(source.line2),
    city: asText(source.city),
    state: asText(source.state),
    pincode: asText(source.pincode),
  }

  for (const [field, label, limit] of ADDRESS_FIELD_LIMITS) {
    if ((address[field] ?? '').length > limit) {
      throw new CheckoutValidationError(`${label} must be ${limit} characters or fewer`)
    }
  }
  if (!address.name) throw new CheckoutValidationError('Full name is required')
  if (!isValidEmail(address.email)) throw new CheckoutValidationError('A valid email is required')
  if (!PHONE_RE.test(address.phone))
    throw new CheckoutValidationError('A valid 10-digit phone number is required')
  if (!address.line1) throw new CheckoutValidationError('Address line 1 is required')
  if (!address.city) throw new CheckoutValidationError('City is required')
  if (!address.state) throw new CheckoutValidationError('State is required')
  if (!PIN_RE.test(address.pincode))
    throw new CheckoutValidationError('A valid 6-digit PIN code is required')

  return address
}

export function formatRazorpayPaymentMethod(method: unknown): string {
  const value = asText(method).toLowerCase()
  if (!value) return 'Razorpay'
  return `Razorpay · ${RAZORPAY_METHOD_LABELS[value] ?? value}`
}

export function validateCartItems(raw: unknown): IncomingCartItem[] {
  if (!Array.isArray(raw) || raw.length === 0) throw new CheckoutValidationError('Cart is empty')
  if (raw.length > 30) throw new CheckoutValidationError('Cart has too many line items')

  const items = raw.map((item) => {
    const source = item && typeof item === 'object' ? (item as Record<string, unknown>) : {}
    const id = asText(source.id)
    const qty = Number(source.qty)
    if (!id) throw new CheckoutValidationError('Invalid product in cart')
    if (!Number.isInteger(qty) || qty < 1 || qty > MAX_CART_ITEM_QTY) {
      throw new CheckoutValidationError(`Invalid quantity for product ${id}`)
    }
    return { id, qty }
  })

  const merged = new Map<string, number>()
  for (const item of items) merged.set(item.id, (merged.get(item.id) ?? 0) + item.qty)
  // Checked again after the merge: repeated lines of one product must not add up
  // to more than the per-product limit.
  for (const [id, qty] of merged) {
    if (qty > MAX_CART_ITEM_QTY) {
      throw new CheckoutValidationError(`Invalid quantity for product ${id}`)
    }
  }
  return [...merged.entries()].map(([id, qty]) => ({ id, qty }))
}

async function queryProductsByIds(ids: string[]): Promise<Product[]> {
  if (!ids.length) return []
  const supabase = createSupabaseAdmin()
  const { data, error } = await supabase
    .from('products')
    .select('id, name, price, ingredient, emoji, bg_color, image_url, stock, active')
    .in('id', ids)

  if (error) throw error
  return ((data ?? []) as Product[]).filter((product) => product.active !== false)
}

async function fetchProductsByIds(ids: string[]): Promise<Product[]> {
  if (!hasSupabaseAdminEnv()) {
    throw new Error(PRODUCT_CATALOGUE_UNAVAILABLE_MESSAGE)
  }

  try {
    // One query covers both production UUID rows and static text IDs — the
    // previous uuid/text split ran the identical `.in('id', …)` query on both
    // branches, so it added a code path without changing behaviour.
    return await queryProductsByIds(ids)
  } catch (error) {
    throw new Error(PRODUCT_CATALOGUE_UNAVAILABLE_MESSAGE, { cause: error })
  }
}

export async function normalizeCart(rawItems: unknown) {
  const incoming = validateCartItems(rawItems)
  const ids = incoming.map((item) => item.id)
  const products = await fetchProductsByIds(ids)
  const byId = new Map(products.map((product) => [product.id, product]))

  const items: NormalizedCartItem[] = incoming.map((item) => {
    const product = byId.get(item.id)
    if (!product) throw new CheckoutValidationError(`Product not found: ${item.id}`)
    assertLineItemPriceAvailable(product)
    if (typeof product.stock === 'number' && product.stock < item.qty) {
      throw new CheckoutValidationError(`${product.name} has only ${product.stock} item(s) left`)
    }
    return {
      id: product.id,
      name: product.name,
      price: Number(product.price),
      qty: item.qty,
      ingredient: product.ingredient,
      emoji: product.emoji,
      bg_color: product.bg_color,
      image_url: product.image_url ?? null,
    }
  })

  const subtotal = roundMoney(items.reduce((sum, item) => sum + item.price * item.qty, 0))
  const shipping = roundMoney(getShippingCost(subtotal))
  const total = roundMoney(subtotal + shipping)
  const pointsToEarn = pointsForSubtotal(subtotal)

  return { items, totals: { subtotal, shipping, total, pointsToEarn } satisfies CartTotals }
}

function assertLineItemPriceAvailable(item: Pick<NormalizedCartItem, 'name' | 'price'>) {
  if (!hasProductPrice(item)) {
    throw new CheckoutValidationError(`${item.name} price is temporarily unavailable`)
  }
}

function assertOrderItemsHavePrices(items: NormalizedCartItem[]) {
  for (const item of items) assertLineItemPriceAvailable(item)
}

export function toOrderSnapshot(items: NormalizedCartItem[]) {
  return items.map((item) => ({
    id: item.id,
    name: item.name,
    price: item.price,
    qty: item.qty,
    ingredient: item.ingredient,
    emoji: item.emoji,
    bg_color: item.bg_color,
    image_url: item.image_url,
  }))
}

export function amountInPaise(total: number): number {
  return Math.round(total * 100)
}

function razorpayAuthHeader(): string {
  const keyId = process.env.RAZORPAY_KEY_ID ?? process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID
  const keySecret = process.env.RAZORPAY_KEY_SECRET
  if (!keyId || !keySecret) throw new Error('Razorpay server credentials are not configured')
  return `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`
}

export async function createRazorpayOrder(
  amount: number,
  receipt: string,
  notes: Record<string, string>
): Promise<RazorpayOrder> {
  const response = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: {
      Authorization: razorpayAuthHeader(),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      amount: amountInPaise(amount),
      currency: CURRENCY,
      receipt,
      notes,
      payment_capture: true,
    }),
  })

  const data = await response.json().catch(() => null)
  if (!response.ok) {
    const message =
      data?.error?.description ?? `Razorpay order creation failed (${response.status})`
    throw new Error(message)
  }
  return data as RazorpayOrder
}

export async function fetchRazorpayPayment(paymentId: string): Promise<RazorpayPayment> {
  const response = await fetch(
    `https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}`,
    {
      method: 'GET',
      headers: { Authorization: razorpayAuthHeader() },
    }
  )
  const data = await response.json().catch(() => null)
  if (!response.ok) {
    const message = data?.error?.description ?? `Razorpay payment fetch failed (${response.status})`
    throw new Error(message)
  }
  return data as RazorpayPayment
}

export function verifyRazorpaySignature(
  orderId: string,
  paymentId: string,
  signature: string
): boolean {
  const secret = process.env.RAZORPAY_KEY_SECRET
  if (!secret) throw new Error('Razorpay secret is not configured')

  if (!orderId || !paymentId || !signature) return false

  // Razorpay signatures are 64-char lowercase hex of HMAC-SHA256.
  if (!/^[0-9a-f]{64}$/i.test(signature)) return false

  const expected = Buffer.from(
    crypto.createHmac('sha256', secret).update(`${orderId}|${paymentId}`).digest('hex'),
    'hex'
  )
  const provided = Buffer.from(signature, 'hex')

  if (expected.length !== provided.length) return false
  return crypto.timingSafeEqual(expected, provided)
}

export function verifyRazorpayWebhookSignature(rawBody: string, signature: string): boolean {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET
  if (!secret) throw new Error('Razorpay webhook secret is not configured')

  if (!rawBody || !signature) return false

  if (!/^[0-9a-f]{64}$/i.test(signature)) return false

  const expected = Buffer.from(
    crypto.createHmac('sha256', secret).update(rawBody).digest('hex'),
    'hex'
  )
  const provided = Buffer.from(signature, 'hex')

  if (expected.length !== provided.length) return false
  return crypto.timingSafeEqual(expected, provided)
}

export async function createCheckoutSession(input: {
  userId: string | null
  address: CheckoutAddress
  items: NormalizedCartItem[]
  totals: CartTotals
  razorpayOrder: RazorpayOrder
  receipt: string
}): Promise<CheckoutSession> {
  const supabase = requireSupabaseAdmin()
  const amountPaise = amountInPaise(input.totals.total)

  // Checkout sessions are the trusted server-side cart snapshot. Verification
  // and webhooks must load this row instead of trusting browser-supplied items.
  const { data, error } = await supabase
    .from('checkout_sessions')
    .insert({
      user_id: input.userId,
      status: 'pending',
      razorpay_order_id: input.razorpayOrder.id,
      receipt: input.receipt,
      subtotal: input.totals.subtotal,
      shipping: input.totals.shipping,
      total: input.totals.total,
      amount_paise: amountPaise,
      currency: input.razorpayOrder.currency || CURRENCY,
      cart_snapshot: toOrderSnapshot(input.items),
      address: input.address,
      expires_at: nowPlusMinutes(30),
    })
    .select('*')
    .single()

  if (error) throw new Error(error.message)
  return normaliseCheckoutSession(data)
}

function normaliseCheckoutSession(row: Record<string, unknown>): CheckoutSession {
  return {
    id: String(row.id),
    user_id: row.user_id ? String(row.user_id) : null,
    status: String(row.status ?? 'pending'),
    razorpay_order_id: String(row.razorpay_order_id),
    receipt: String(row.receipt ?? ''),
    subtotal: parseNumber(row.subtotal),
    shipping: parseNumber(row.shipping),
    total: parseNumber(row.total),
    amount_paise: Number(row.amount_paise ?? amountInPaise(parseNumber(row.total))),
    currency: String(row.currency ?? CURRENCY),
    cart_snapshot: Array.isArray(row.cart_snapshot)
      ? (row.cart_snapshot as NormalizedCartItem[])
      : [],
    address: (row.address ?? {}) as CheckoutAddress,
    expires_at: row.expires_at ? String(row.expires_at) : null,
    completed_order_id: row.completed_order_id ? String(row.completed_order_id) : null,
    payment_id: row.payment_id ? String(row.payment_id) : null,
  }
}

export async function getCheckoutSessionByRazorpayOrderId(
  razorpayOrderId: string
): Promise<CheckoutSession> {
  const supabase = requireSupabaseAdmin()
  const { data, error } = await supabase
    .from('checkout_sessions')
    .select('*')
    .eq('razorpay_order_id', razorpayOrderId)
    .maybeSingle()

  if (error) throw new Error(error.message)
  if (!data) throw new Error('Checkout session not found for payment order')
  return normaliseCheckoutSession(data)
}

export interface PersistedOrderResult {
  id: string
  pointsAwarded: boolean
  storage: 'supabase'
  idempotent?: boolean
  paymentMethod?: string | null
  /** Reference the order is stored under. Differs from the input only for COD. */
  paymentId?: string
}

/** The order is over (or ending): a new COD checkout must not resolve to it. */
const ENDED_ORDER_STATUSES = new Set([
  'Cancelled',
  'Cancellation Requested',
  'Refunded',
  'Returned',
])
const MAX_COD_REFERENCE_ATTEMPTS = 5

async function getExistingOrderByPaymentId(paymentId: string) {
  if (!paymentId || !hasSupabaseAdminEnv()) return null
  const supabase = createSupabaseAdmin()
  const { data, error } = await supabase
    .from('orders')
    .select('id, status, points_earned, subtotal, shipping, total, payment_method, payment_status')
    .eq('payment_id', paymentId)
    .maybeSingle()
  if (error) return null
  return data as {
    id: string
    status?: string | null
    points_earned?: number
    subtotal?: number
    shipping?: number
    total?: number
    payment_method?: string | null
    payment_status?: string | null
  } | null
}

/**
 * COD references are derived from the buyer and the cart, so the same cart
 * ordered again after a cancellation gives the same reference. The ended order
 * keeps that reference (unique index); the new order takes the next one. A
 * Razorpay payment id is never changed: one payment makes at most one order.
 */
async function resolveOrderReference(paymentId: string) {
  let existing = await getExistingOrderByPaymentId(paymentId)
  if (!paymentId.startsWith('COD-')) return { paymentId, existing }

  let reference = paymentId
  for (let attempt = 2; attempt <= MAX_COD_REFERENCE_ATTEMPTS; attempt += 1) {
    if (!existing || !ENDED_ORDER_STATUSES.has(existing.status ?? '')) break
    reference = `${paymentId}-${attempt}`
    existing = await getExistingOrderByPaymentId(reference)
  }
  if (existing && ENDED_ORDER_STATUSES.has(existing.status ?? '')) {
    throw new CheckoutValidationError(
      'This order was cancelled several times. Please wait a few minutes before ordering again.'
    )
  }
  return { paymentId: reference, existing }
}

/**
 * Promote an order finalised while its Razorpay payment was only 'authorized'
 * once the capture is confirmed. Conditional on the current status, so it is a
 * no-op for orders that are already 'paid' (idempotent under webhook retries).
 * Loyalty points are credited by the `apply_order_lifecycle` trigger when
 * payment_status enters 'paid'.
 */
async function promoteAuthorizedOrder(orderId: string): Promise<void> {
  const supabase = requireSupabaseAdmin()
  const { error } = await supabase
    .from('orders')
    .update({ payment_status: 'paid', updated_at: new Date().toISOString() })
    .eq('id', orderId)
    .eq('payment_status', 'authorized')
  if (error) throw new Error(error.message)
}

export async function persistOrder(input: {
  userId: string | null
  status: string
  paymentStatus: string
  paymentMethod: string
  paymentId: string
  paymentOrderId?: string | null
  address: CheckoutAddress
  items: NormalizedCartItem[]
  totals: CartTotals
  awardPoints: boolean
  rawPaymentPayload?: Record<string, unknown>
}): Promise<PersistedOrderResult> {
  assertOrderItemsHavePrices(input.items)

  const { paymentId, existing } = await resolveOrderReference(input.paymentId)
  if (existing) {
    return {
      id: existing.id,
      pointsAwarded: Boolean(existing.points_earned),
      storage: 'supabase',
      idempotent: true,
      paymentMethod: existing.payment_method ?? null,
      paymentId,
    }
  }

  const supabase = requireSupabaseAdmin()

  // Production order finalisation is delegated to one Postgres RPC. The order,
  // line items, stock movement, payment event, and loyalty ledger commit in a
  // single database transaction, so failed inventory or duplicate payment checks
  // cannot leave a partially-finalised order.
  const { data, error } = await supabase.rpc('finalize_commerce_order', {
    p_user_id: input.userId,
    p_status: input.status,
    p_payment_status: input.paymentStatus,
    p_payment_method: input.paymentMethod,
    p_payment_id: paymentId,
    p_payment_order_id: input.paymentOrderId ?? null,
    p_address: {
      ...input.address,
      payment_method: input.paymentMethod,
    },
    p_items: toOrderSnapshot(input.items),
    p_subtotal: input.totals.subtotal,
    p_shipping: input.totals.shipping,
    p_total: input.totals.total,
    p_points_to_earn: input.totals.pointsToEarn,
    p_award_points: input.awardPoints,
    p_raw_payment_payload: input.rawPaymentPayload ?? {
      payment_method: input.paymentMethod,
      status: input.status,
    },
  })

  if (error) {
    const duplicate = await getExistingOrderByPaymentId(paymentId)
    if (duplicate) {
      return {
        id: duplicate.id,
        pointsAwarded: Boolean(duplicate.points_earned),
        storage: 'supabase',
        idempotent: true,
        paymentMethod: duplicate.payment_method ?? null,
        paymentId,
      }
    }
    throw new Error(error.message)
  }

  const row = Array.isArray(data) ? data[0] : data
  if (!row?.order_id) throw new Error('Order finalisation did not return an order id')

  return {
    id: String(row.order_id),
    pointsAwarded: Boolean(row.points_awarded),
    storage: 'supabase',
    idempotent: Boolean(row.idempotent),
    paymentId,
  }
}

/** Time for a customer who opened the payment form just before the expiry. */
const LATE_PAYMENT_GRACE_MS = 15 * 60_000

/**
 * A Razorpay order stays payable after our session expires, so an old price or
 * a withdrawn product can still be paid for. The money is real by then, so the
 * order is recorded as usual, and staff are alerted before dispatch when the
 * catalogue no longer matches what was paid. Never throws.
 */
async function reportLatePayment(
  session: CheckoutSession,
  payment: RazorpayPayment,
  orderId: string
) {
  const startedAt = Number(payment.created_at) * 1000
  const expiresAt = Date.parse(session.expires_at ?? '')
  if (!(startedAt > expiresAt + LATE_PAYMENT_GRACE_MS)) return

  try {
    const products = await fetchProductsByIds(session.cart_snapshot.map((item) => item.id))
    const currentPrice = new Map(products.map((product) => [product.id, Number(product.price)]))
    const changed = session.cart_snapshot.filter((item) => currentPrice.get(item.id) !== item.price)
    if (!changed.length) return
    reportError('late_payment_catalogue_changed', {
      orderId,
      paymentId: payment.id,
      sessionExpiredAt: session.expires_at,
      items: changed.map((item) => ({
        id: item.id,
        paid: item.price,
        current: currentPrice.get(item.id) ?? 'withdrawn',
      })),
    })
  } catch (error) {
    reportError('late_payment_check_failed', {
      orderId,
      paymentId: payment.id,
      reason: error instanceof Error ? error.message : String(error),
    })
  }
}

export async function completeRazorpayCheckout(input: {
  razorpayOrderId: string
  razorpayPaymentId: string
  payment?: RazorpayPayment
  rawPaymentPayload?: Record<string, unknown>
}) {
  const session = await getCheckoutSessionByRazorpayOrderId(input.razorpayOrderId)

  if (session.completed_order_id) {
    const existing = await getExistingOrderByPaymentId(input.razorpayPaymentId)
    if (existing?.payment_status === 'authorized') {
      const payment = input.payment ?? (await fetchRazorpayPayment(input.razorpayPaymentId))
      if (
        payment.status === 'captured' &&
        payment.order_id === input.razorpayOrderId &&
        payment.amount === session.amount_paise
      ) {
        await promoteAuthorizedOrder(existing.id)
      }
    }
    return {
      orderId: session.completed_order_id,
      pointsAwarded: false,
      totals: {
        subtotal: session.subtotal,
        shipping: session.shipping,
        total: session.total,
        pointsToEarn: pointsForSubtotal(session.subtotal),
      },
      idempotent: true,
      paymentMethod: existing?.payment_method ?? 'Razorpay',
    }
  }

  // Session expiry is deliberately NOT enforced here. Expiry exists to stop
  // *new* payments from starting against a stale cart (checked at order
  // creation); a payment that already exists for this session is verified
  // below against the session's own amount/currency/order id, so finalising it
  // is always safer than orphaning captured money. Enforcing expiry here used
  // to deadlock reconciliation: customer pays at minute 29, webhook lands at
  // minute 31 → order can never be created, DLQ retries fail forever.
  assertOrderItemsHavePrices(session.cart_snapshot)

  const payment = input.payment ?? (await fetchRazorpayPayment(input.razorpayPaymentId))
  if (payment.order_id !== input.razorpayOrderId) {
    throw new Error('Payment does not belong to this checkout session')
  }
  if (payment.amount !== session.amount_paise || payment.currency !== session.currency) {
    throw new Error('Payment amount or currency mismatch')
  }
  if (!['captured', 'authorized'].includes(payment.status)) {
    throw new Error(`Payment is not complete. Current status: ${payment.status}`)
  }

  const totals: CartTotals = {
    subtotal: session.subtotal,
    shipping: session.shipping,
    total: session.total,
    pointsToEarn: pointsForSubtotal(session.subtotal),
  }
  const paymentMethod = formatRazorpayPaymentMethod(payment.method)
  // 'authorized' funds are held, not settled, and can still be reversed. Such
  // an order is recorded as 'authorized' — not dispatchable, no points — and
  // the payment.captured webhook promotes it to 'paid'.
  const captured = payment.status === 'captured'

  const order = await persistOrder({
    userId: session.user_id,
    status: 'Processing',
    paymentStatus: captured ? 'paid' : 'authorized',
    paymentMethod,
    paymentId: input.razorpayPaymentId,
    paymentOrderId: input.razorpayOrderId,
    address: session.address,
    items: session.cart_snapshot,
    totals,
    awardPoints: captured && Boolean(session.user_id),
    rawPaymentPayload: { ...(input.rawPaymentPayload ?? {}), payment },
  })

  // A concurrent browser verify may have finalised this order as 'authorized'
  // first; the idempotent RPC then returns that row. Promote it now.
  if (captured && order.idempotent) await promoteAuthorizedOrder(order.id)

  const supabase = requireSupabaseAdmin()
  await supabase
    .from('checkout_sessions')
    .update({
      status: 'completed',
      completed_order_id: order.id,
      payment_id: input.razorpayPaymentId,
    })
    .eq('id', session.id)

  if (!order.idempotent) await reportLatePayment(session, payment, order.id)

  return {
    orderId: order.id,
    pointsAwarded: order.pointsAwarded,
    totals,
    idempotent: Boolean(order.idempotent),
    paymentMethod: order.paymentMethod ?? paymentMethod,
    address: session.address,
    items: session.cart_snapshot,
  }
}

export async function recordPaymentEvent(input: {
  providerOrderId?: string | null
  providerPaymentId?: string | null
  eventType: string
  amount?: number | null
  currency?: string | null
  verified: boolean
  payload: Record<string, unknown>
  orderId?: string | null
}) {
  if (!hasSupabaseAdminEnv()) return
  const supabase = createSupabaseAdmin()
  const { error } = await supabase.from('payment_events').insert({
    order_id: input.orderId ?? null,
    provider: 'razorpay',
    provider_order_id: input.providerOrderId ?? null,
    provider_payment_id: input.providerPaymentId ?? null,
    event_type: input.eventType,
    amount: input.amount ?? null,
    currency: input.currency ?? CURRENCY,
    verified: input.verified,
    payload: input.payload,
  })

  // Razorpay retries webhooks. Duplicate event rows are intentionally ignored;
  // any other persistence error is logged for operational investigation.
  if (error && error.code !== '23505') {
    console.warn('[commerce] Could not record payment event:', error.message)
  }
}

export async function recordReconciliationFailure(input: {
  eventType: string
  providerOrderId: string | null
  providerPaymentId: string | null
  payload: Record<string, unknown>
  failureReason: string
}) {
  if (!hasSupabaseAdminEnv()) return
  try {
    const supabase = createSupabaseAdmin()
    const { error } = await supabase.from('payment_reconciliation_failures').insert({
      provider: 'razorpay',
      event_type: input.eventType,
      provider_order_id: input.providerOrderId,
      provider_payment_id: input.providerPaymentId,
      payload: input.payload,
      failure_reason: input.failureReason,
      resolved: false,
      retry_count: 0,
    })
    if (error) {
      // We're already in a failure path; do not throw — preserve webhook 200.
      console.warn('[commerce] Could not persist reconciliation failure:', error.message)
    }
  } catch (err) {
    console.warn('[commerce] DLQ insert threw:', err instanceof Error ? err.message : String(err))
  }
}

interface PendingReconciliationRow {
  id: string
  event_type: string
  provider_order_id: string | null
  provider_payment_id: string | null
  payload: Record<string, unknown>
  retry_count: number
}

/**
 * Best-effort retry of pending DLQ rows on each inbound webhook.
 *
 * Runs before the main event is processed so a DB blip that caused a previous
 * `payment.captured` to land in the DLQ self-heals as soon as the next
 * webhook arrives — reducing worst-case latency from 24h (daily cron) to
 * the typical Razorpay retry interval (minutes).
 *
 * Safety properties:
 * - Capped at MAX_RETRY_ROWS rows per invocation so a large backlog cannot
 *   stall the webhook or cause Razorpay to time out and retry.
 * - Never throws; any error is logged and swallowed — the caller's 200 response
 *   must not be blocked by background retry work.
 * - Idempotent: `completeRazorpayCheckout` returns early for already-completed
 *   sessions, so double-retrying the same row is harmless.
 */
export async function retryPendingReconciliations(): Promise<void> {
  if (!hasSupabaseAdminEnv()) return

  const MAX_RETRY_ROWS = 5
  // Rows that keep failing are left for the daily reconciliation cron /
  // manual review. Without this cap, a handful of permanently-failing rows
  // (oldest-first ordering) would occupy every retry slot and starve newer,
  // recoverable failures.
  const MAX_RETRY_COUNT = 10

  try {
    const supabase = createSupabaseAdmin()
    const { data, error } = await supabase
      .from('payment_reconciliation_failures')
      .select('id, event_type, provider_order_id, provider_payment_id, payload, retry_count')
      .eq('resolved', false)
      .lt('retry_count', MAX_RETRY_COUNT)
      .in('event_type', ['payment.captured', 'payment.authorized'])
      .order('created_at', { ascending: true })
      .limit(MAX_RETRY_ROWS)

    if (error || !data?.length) return

    const rows = data as PendingReconciliationRow[]

    await Promise.allSettled(
      rows.map(async (row) => {
        const orderId = row.provider_order_id
        const paymentId = row.provider_payment_id
        if (!orderId || !paymentId) return

        try {
          await completeRazorpayCheckout({
            razorpayOrderId: orderId,
            razorpayPaymentId: paymentId,
            rawPaymentPayload: row.payload,
          })

          // Mark resolved so it no longer appears in future retries.
          await supabase
            .from('payment_reconciliation_failures')
            .update({
              resolved: true,
              resolved_at: new Date().toISOString(),
              resolved_by: 'webhook_retry',
            })
            .eq('id', row.id)
        } catch {
          // Increment retry counter for observability; leave resolved=false.
          await supabase
            .from('payment_reconciliation_failures')
            .update({
              retry_count: row.retry_count + 1,
              last_retry_at: new Date().toISOString(),
            })
            .eq('id', row.id)
        }
      })
    )
  } catch (err) {
    // Never block the caller — DLQ retry is best-effort.
    console.warn(
      '[commerce] retryPendingReconciliations threw:',
      err instanceof Error ? err.message : String(err)
    )
  }
}
