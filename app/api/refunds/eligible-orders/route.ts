import { NextResponse } from 'next/server'
import {
  createSupabaseAdmin,
  getUserFromAuthorizationHeader,
  hasSupabaseAdminEnv,
} from '@/lib/supabase-admin'
import { BLOCKING_REFUND_STATUSES, getRefundIneligibilityReason } from '@/lib/refunds'

interface RefundOrderRow {
  id: string
  status?: string | null
  payment_status?: string | null
  created_at?: string | null
  delivered_at?: string | null
  total?: number | null
  items?: unknown
}

export async function GET(request: Request) {
  try {
    const user = await getUserFromAuthorizationHeader(request.headers.get('authorization'))
    if (!user) return NextResponse.json({ error: 'Sign in required' }, { status: 401 })
    if (!hasSupabaseAdminEnv()) {
      return NextResponse.json({ error: 'Refund service not configured' }, { status: 503 })
    }

    const supabase = createSupabaseAdmin()
    const [{ data: orders, error: ordersError }, { data: blockingRefunds, error: refundsError }] =
      await Promise.all([
        supabase
          .from('orders')
          .select('id, status, payment_status, created_at, delivered_at, total, items')
          .eq('user_id', user.id)
          .order('created_at', { ascending: false }),
        supabase
          .from('refunds')
          .select('order_id')
          .eq('user_id', user.id)
          .in('status', [...BLOCKING_REFUND_STATUSES]),
      ])

    if (ordersError) throw new Error(ordersError.message)
    if (refundsError) throw new Error(refundsError.message)

    const refundedOrderIds = new Set(
      (blockingRefunds ?? [])
        .map((refund) => refund.order_id)
        .filter((orderId): orderId is string => typeof orderId === 'string')
    )

    const eligibleOrders = ((orders ?? []) as RefundOrderRow[]).filter(
      (order) => !refundedOrderIds.has(order.id) && getRefundIneligibilityReason(order) === null
    )

    return NextResponse.json({ orders: eligibleOrders })
  } catch (error) {
    console.error('[refunds/eligible-orders]', error)
    return NextResponse.json(
      { error: 'Unable to load your eligible orders right now. Please try again.' },
      { status: 400 }
    )
  }
}
