/** Guest checkout address, kept for the browser tab only. */
export const GUEST_CHECKOUT_ADDRESS_KEY = 'verdebliss-checkout-address'

export function clearGuestCheckoutDraft(): void {
  if (typeof window === 'undefined') return
  try {
    window.sessionStorage.removeItem(GUEST_CHECKOUT_ADDRESS_KEY)
  } catch {
    // Storage can be blocked by the browser; then nothing was stored either.
  }
}
