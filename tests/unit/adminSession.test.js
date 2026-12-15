// @vitest-environment node
import { describe, it, expect } from 'vitest'
import {
  ADMIN_SESSION_TTL_SECONDS,
  createAdminSessionToken,
  verifyAdminSessionToken,
} from '@/lib/adminSession'

const secret = 'unit-test-session-secret-0123456789abcdef'
const now = 1_750_000_000_000

describe('admin session tokens', () => {
  it('accepts a freshly issued token until it expires', async () => {
    const token = await createAdminSessionToken({ secret, now })
    expect(await verifyAdminSessionToken(token, { secret, now: now + 1000 })).toBe(true)
    expect(await verifyAdminSessionToken(token, { secret, now: now + ADMIN_SESSION_TTL_SECONDS * 1000 })).toBe(false)
  })

  it('rejects a token signed with a different secret', async () => {
    const token = await createAdminSessionToken({ secret, now })
    expect(await verifyAdminSessionToken(token, { secret: `${secret}-rotated`, now })).toBe(false)
  })

  it('rejects a token whose expiry was extended', async () => {
    const [expiresAt, signature] = (await createAdminSessionToken({ secret, now })).split('.')
    const forged = `${Number(expiresAt) + 86_400_000}.${signature}`
    expect(await verifyAdminSessionToken(forged, { secret, now })).toBe(false)
  })

  it('rejects a tampered signature', async () => {
    const [expiresAt, signature] = (await createAdminSessionToken({ secret, now })).split('.')
    const tampered = `${expiresAt}.${signature[0] === 'A' ? 'B' : 'A'}${signature.slice(1)}`
    expect(await verifyAdminSessionToken(tampered, { secret, now })).toBe(false)
  })

  it.each([undefined, null, '', 'true', 'abc.def', `${now + 1000}.not-a-signature`])(
    'rejects malformed token %s',
    async (token) => {
      expect(await verifyAdminSessionToken(token, { secret, now })).toBe(false)
    },
  )

  it('fails closed without a usable secret', async () => {
    expect(await createAdminSessionToken({ secret: '', now })).toBeNull()
    expect(await createAdminSessionToken({ secret: 'too-short', now })).toBeNull()
    const token = await createAdminSessionToken({ secret, now })
    expect(await verifyAdminSessionToken(token, { secret: '', now })).toBe(false)
  })
})
