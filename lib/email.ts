/** RFC 5321 upper bound for a full address. */
export const MAX_EMAIL_LENGTH = 254

/**
 * One plain address, anchored at both ends. Every class excludes the character
 * that follows it, so matching is linear; the previous unanchored
 * `\S+@\S+\.\S+` took seconds on a few thousand '@' characters and also
 * accepted "a@b.com,c@d.com" as a single address.
 */
const EMAIL_RE = /^[^\s@,;<>()"]+@[^\s@,;<>()".]+(?:\.[^\s@,;<>()".]+)+$/

/** Client + server safe. The length check runs first, before any matching. */
export function isValidEmail(value: unknown): value is string {
  return typeof value === 'string' && value.length <= MAX_EMAIL_LENGTH && EMAIL_RE.test(value)
}
