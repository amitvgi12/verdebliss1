import { afterEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { isValidEmail } from '@/lib/email'
import { normalizeStateName, statesForPincode } from '@/lib/pincode-state'
import { PublicError, publicErrorMessage } from '@/lib/public-error'
import { publicReviewerName } from '@/lib/reviewer-name'
import { rateLimitIpKey } from '@/lib/rate-limit'
import { assessCodRisk } from '@/lib/cod-risk'
import { validateAddress, validateCartItems } from '@/lib/commerce'

const ADDRESS = {
  name: 'Asha Rao',
  email: 'asha@example.com',
  phone: '9812345670',
  line1: '12 Green Residency Lane',
  city: 'Pune',
  state: 'Maharashtra',
  pincode: '411001',
}

afterEach(() => vi.unstubAllEnvs())

describe('email validation', () => {
  it.each(['a@b.co', 'asha.rao+news@mail.example.co.in'])('accepts %s', (email) => {
    expect(isValidEmail(email)).toBe(true)
  })

  it.each([
    'a@b.com,c@d.com',
    'a@b.com;c@d.com',
    'a@b.com\nbcc: c@d.com',
    'Asha <a@b.com>',
    'a@@b.com',
    'a@b',
    'a@b..com',
    '',
    null,
    ['a@b.com'],
  ])('refuses %j', (email) => {
    expect(isValidEmail(email)).toBe(false)
  })

  it('answers at once for hostile input', () => {
    const started = performance.now()
    isValidEmail('@'.repeat(200_000))
    isValidEmail(`a@${'b.'.repeat(120)}`)
    expect(performance.now() - started).toBeLessThan(100)
  })
})

describe('public reviewer name', () => {
  it.each([
    ['Asha Rao', 'Asha R.'],
    ['  asha   devi rao ', 'asha R.'],
    ['Asha', 'Asha'],
    ['asha@example.com', null],
    ['9812345670', null],
    ['', null],
    [undefined, null],
  ])('%j → %j', (name, expected) => {
    expect(publicReviewerName(name)).toBe(expected)
  })
})

describe('public error messages', () => {
  it('echoes only messages written for the visitor', () => {
    expect(publicErrorMessage(new PublicError('Enter a name'), 'Sorry')).toBe('Enter a name')
    expect(publicErrorMessage(new Error('relation "x" does not exist'), 'Sorry')).toBe('Sorry')
  })
})

describe('rate-limit address key', () => {
  it('counts one IPv6 network and one IPv4 address, whatever the notation', () => {
    expect(rateLimitIpKey('2001:db8:1:2:aaaa::1')).toBe(rateLimitIpKey('2001:db8:1:2:bbbb::9'))
    expect(rateLimitIpKey('2001:db8:1:2::1')).not.toBe(rateLimitIpKey('2001:db8:1:3::1'))
    expect(rateLimitIpKey('::ffff:203.0.113.10')).toBe('203.0.113.10')
  })
})

describe('COD state rule', () => {
  const items = [{ id: '1', name: 'Serum', price: 895, qty: 1 }]
  const totals = { subtotal: 895, shipping: 0, total: 895, pointsToEarn: 44 }

  it('reads the state from the PIN code, not only from the typed text', () => {
    vi.stubEnv('COD_BLOCKED_STATES', 'Goa')
    const typed = assessCodRisk({ ...ADDRESS, pincode: '403001' }, totals, items)
    expect(typed.allowed).toBe(false)
    expect(assessCodRisk(ADDRESS, totals, items).allowed).toBe(true)
  })

  it('sends a PIN code on a state border to review instead of refusing it', () => {
    vi.stubEnv('COD_BLOCKED_STATES', 'Jharkhand')
    const result = assessCodRisk({ ...ADDRESS, state: 'Bihar', pincode: '813201' }, totals, items)
    expect(result.decision).toBe('manual_review')
    expect(result.flags).toContain('blocked_state_border')
  })

  it('compares old and new state names as one', () => {
    expect(normalizeStateName(' Orissa ')).toBe('odisha')
    expect(normalizeStateName('Jammu & Kashmir')).toBe('jammu and kashmir')
    expect(statesForPincode('000000')).toEqual([])
  })
})

describe('checkout input limits', () => {
  it('bounds every address field', () => {
    expect(() => validateAddress({ ...ADDRESS, line1: 'x'.repeat(201) })).toThrow(/200 characters/)
    expect(() => validateAddress({ ...ADDRESS, name: 'x'.repeat(121) })).toThrow(/120 characters/)
  })

  it('applies the quantity limit to the sum of repeated lines', () => {
    const line = { id: 'serum', qty: 6 }
    expect(() => validateCartItems([line, line])).toThrow(/Invalid quantity/)
  })
})

describe('database migration mirrors schema.sql', () => {
  const schema = readFileSync('supabase/schema.sql', 'utf8')
  const migration = readFileSync(
    'supabase/migrations/20261224000000_security_audit_fixes.sql',
    'utf8'
  )

  it('defines every function identically in both files', () => {
    const functions = migration.match(/create or replace function[\s\S]*?\n\$\$;/g) ?? []
    expect(functions.length).toBeGreaterThan(8)
    for (const definition of functions) expect(schema).toContain(definition)
  })

  it('hides the reviewer account from the browser', () => {
    for (const sql of [schema, migration]) {
      const granted = sql.match(/grant select \(([^)]*)\) on public\.reviews to anon/)?.[1] ?? ''
      expect(granted).toContain('display_name')
      expect(granted).not.toMatch(/user_id|order_item_id/)
    }
  })
})
