import { describe, expect, it } from 'vitest'
import {
  canCustomerCancel,
  decideCustomerCancellation,
  decideStaffStatusChange,
} from '@/lib/order-state'

describe('customer cancellation rules', () => {
  it.each([
    ['Processing', 'cod_pending', 'Cancelled', true],
    ['COD Verification Required', 'cod_review', 'Cancelled', true],
    ['Shipped', 'cod_pending', 'Cancellation Requested', false],
    ['Out for Delivery', 'cod_pending', 'Cancellation Requested', false],
    ['Processing', 'paid', 'Cancellation Requested', false],
    ['Shipped', 'paid', 'Cancellation Requested', false],
  ])('%s / %s → %s (restock=%s)', (status, payment_status, nextStatus, restock) => {
    const decision = decideCustomerCancellation({ status, payment_status })
    expect(decision).toMatchObject({ allowed: true, nextStatus, restock })
  })

  it.each(['Delivered', 'Cancelled', 'Cancellation Requested', 'Refunded', 'Mystery'])(
    'refuses %s',
    (status) => {
      expect(canCustomerCancel({ status, payment_status: 'paid' })).toBe(false)
    }
  )
})

describe('staff status transitions', () => {
  it.each([
    ['Processing', 'paid', 'Shipped'],
    ['COD Pending', 'cod_pending', 'Shipped'],
    ['Shipped', 'paid', 'Out for Delivery'],
    ['Shipped', 'cod_pending', 'Delivered'],
    ['Out for Delivery', 'paid', 'Delivered'],
    ['Cancellation Requested', 'paid', 'Shipped'],
    ['Shipped', 'paid', 'Shipped'], // same status: tracking-field update only
  ])('allows %s (%s) → %s', (status, payment_status, target) => {
    expect(decideStaffStatusChange({ status, payment_status }, target).allowed).toBe(true)
  })

  it.each([
    ['Cancelled', 'cancelled', 'Delivered'],
    ['Refunded', 'paid', 'Shipped'],
    ['Delivered', 'paid', 'Processing'],
    ['Shipped', 'paid', 'Processing'],
    ['COD Verification Required', 'cod_review', 'Shipped'],
    ['Processing', 'authorized', 'Shipped'],
    ['Processing', 'pending', 'Shipped'],
  ])('refuses %s (%s) → %s', (status, payment_status, target) => {
    expect(decideStaffStatusChange({ status, payment_status }, target).allowed).toBe(false)
  })

  it('returns a parcel only after dispatch and cancels only before it', () => {
    const cod = { payment_status: 'cod_pending' }
    const shipped = { ...cod, status: 'Shipped', shipped_at: '2026-12-01T00:00:00Z' }
    const stopped = { ...cod, status: 'Cancellation Requested', shipped_at: null }
    const underway = { ...stopped, shipped_at: shipped.shipped_at }

    expect(decideStaffStatusChange(shipped, 'Returned')).toEqual({
      allowed: true,
      paymentStatus: 'cancelled',
    })
    expect(decideStaffStatusChange(underway, 'Returned').allowed).toBe(true)
    expect(decideStaffStatusChange(underway, 'Cancelled').allowed).toBe(false)
    expect(decideStaffStatusChange(stopped, 'Cancelled').allowed).toBe(true)
    expect(decideStaffStatusChange(stopped, 'Returned').allowed).toBe(false)
    // Money taken online stays 'paid' until its refund is completed.
    expect(decideStaffStatusChange({ ...stopped, payment_status: 'paid' }, 'Cancelled')).toEqual({
      allowed: true,
    })
  })

  it('refuses dispatch while a refund exists, but not updates to a sent parcel', () => {
    const order = { status: 'Processing', payment_status: 'paid', hasBlockingRefund: true }
    expect(decideStaffStatusChange(order, 'Shipped').allowed).toBe(false)
    expect(
      decideStaffStatusChange({ ...order, status: 'Shipped' }, 'Out for Delivery').allowed
    ).toBe(true)
  })

  it('clears cod_review to cod_pending when staff verify a flagged COD order', () => {
    expect(
      decideStaffStatusChange(
        { status: 'COD Verification Required', payment_status: 'cod_review' },
        'COD Pending'
      )
    ).toEqual({ allowed: true, paymentStatus: 'cod_pending' })
  })
})
