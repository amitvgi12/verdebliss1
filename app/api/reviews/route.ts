import { NextResponse } from 'next/server'
import { isRateLimited } from '@/lib/rate-limit'
import { requireSameOriginRequest } from '@/lib/csrf'
import { PublicError, publicErrorMessage } from '@/lib/public-error'
import { publicReviewerName } from '@/lib/reviewer-name'
import {
  createSupabaseAdmin,
  getUserFromAuthorizationHeader,
  hasSupabaseAdminEnv,
} from '@/lib/supabase-admin'

function cleanText(value: unknown, maxLength: number): string {
  return String(value ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength)
}

export async function POST(request: Request) {
  try {
    const csrfFailure = requireSameOriginRequest(request)
    if (csrfFailure) return csrfFailure

    const user = await getUserFromAuthorizationHeader(request.headers.get('authorization'))
    if (!user) return NextResponse.json({ error: 'Sign in required' }, { status: 401 })
    if (!hasSupabaseAdminEnv()) {
      return NextResponse.json({ error: 'Review service is not configured' }, { status: 503 })
    }

    if (await isRateLimited(request, 'reviews', 3, 3600, user.id)) {
      return NextResponse.json(
        { error: 'Too many review attempts. Please try again later.' },
        { status: 429 }
      )
    }

    const body = await request.json()
    const productId = cleanText(body?.productId, 80)
    const title = cleanText(body?.title, 120)
    const reviewBody = cleanText(body?.body, 2000)
    const rating = Number(body?.rating)

    if (!productId) throw new PublicError('Product is required')
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      throw new PublicError('Rating must be between 1 and 5')
    }
    if (title.length < 3) throw new PublicError('Review title is required')
    if (reviewBody.length < 20) throw new PublicError('Review must be at least 20 characters')

    const supabase = createSupabaseAdmin()

    // Verified-purchase gate: a customer can review a product only after an order
    // with it was delivered to them. An order that is merely placed, or was
    // cancelled or refunded, does not count.
    const { data: orderItems, error: orderItemError } = await supabase
      .from('order_items')
      .select('id, product_id, orders!inner(id, user_id, payment_status, status)')
      .eq('product_id', productId)
      .eq('orders.user_id', user.id)
      .eq('orders.status', 'Delivered')
      .limit(5)

    if (orderItemError) throw new Error(orderItemError.message)
    const eligibleItem = (orderItems ?? [])[0] as { id: string } | undefined
    if (!eligibleItem) {
      throw new PublicError('Reviews are available once this product has been delivered to you.')
    }

    const { data: existing, error: existingError } = await supabase
      .from('reviews')
      .select('id')
      .eq('user_id', user.id)
      .eq('product_id', productId)
      .maybeSingle()
    if (existingError) throw new Error(existingError.message)
    if (existing) throw new PublicError('You have already submitted a review for this product.')

    // Copied onto the review so staff approve the name that is published; a later
    // profile change does not alter an approved review.
    const { data: profile } = await supabase
      .from('profiles')
      .select('full_name')
      .eq('id', user.id)
      .maybeSingle()

    const { error } = await supabase.from('reviews').insert({
      product_id: productId,
      user_id: user.id,
      display_name: publicReviewerName(profile?.full_name),
      order_item_id: eligibleItem.id,
      verified_purchase: true,
      review_source: 'verified_purchase',
      source_disclosure: null,
      rating,
      title,
      body: reviewBody,
      approved: false,
    })
    if (error) throw new Error(error.message)

    return NextResponse.json({ ok: true })
  } catch (error) {
    if (!(error instanceof PublicError)) console.error('[reviews]', error)
    return NextResponse.json(
      {
        error: publicErrorMessage(
          error,
          'Unable to submit your review right now. Please try again shortly.'
        ),
      },
      { status: 400 }
    )
  }
}
