const MAX_PART_LENGTH = 30

/**
 * Public name for a review: first name plus the initial of the last name. The
 * full profile name is private (row-level security hides it), so it must never
 * be published next to a review.
 */
export function publicReviewerName(fullName: unknown): string | null {
  if (typeof fullName !== 'string') return null
  const parts = fullName.trim().split(/\s+/).filter(Boolean)
  // A profile name that is an email address or a number is not a public name.
  if (!parts.length || /[@\d]/.test(fullName)) return null
  const first = [...parts[0]].slice(0, MAX_PART_LENGTH).join('')
  if (parts.length === 1) return first
  return `${first} ${[...parts[parts.length - 1]][0].toUpperCase()}.`
}
