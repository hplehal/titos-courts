// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { POST, GET, DELETE } from '@/app/api/admin/auth/route'
import { middleware } from '@/middleware'
import { ADMIN_SESSION_COOKIE, createAdminSessionToken } from '@/lib/adminSession'

const PASSWORD = 'unit-test-admin-password'
const SECRET = 'unit-test-session-secret-0123456789abcdef'

function makeRequest(path, { method = 'GET', body, token, origin } = {}) {
  const headers = { 'content-type': 'application/json' }
  if (token) headers.cookie = `${ADMIN_SESSION_COOKIE}=${token}`
  if (origin) headers.origin = origin
  return new NextRequest(`http://localhost:3000${path}`, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  })
}

// NextResponse.next() marks pass-through responses with this header.
const passedThrough = (res) => res.headers.get('x-middleware-next') === '1'

beforeEach(() => {
  vi.stubEnv('ADMIN_PASSWORD', PASSWORD)
  vi.stubEnv('ADMIN_SESSION_SECRET', SECRET)
})
afterEach(() => vi.unstubAllEnvs())

describe('/api/admin/auth', () => {
  it('issues an HttpOnly SameSite=Strict session cookie for the correct password', async () => {
    const res = await POST(makeRequest('/api/admin/auth', { method: 'POST', body: { password: PASSWORD } }))
    expect(res.status).toBe(200)
    const setCookie = res.headers.get('set-cookie')
    expect(setCookie).toMatch(/HttpOnly/i)
    expect(setCookie).toMatch(/SameSite=Strict/i)
    expect(setCookie).toMatch(/Path=\/api\/admin/)
    expect(setCookie).not.toMatch(/Secure/i)

    const token = res.cookies.get(ADMIN_SESSION_COOKIE).value
    expect((await GET(makeRequest('/api/admin/auth', { token }))).status).toBe(200)
  })

  it('marks the cookie Secure in production', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    const res = await POST(makeRequest('/api/admin/auth', { method: 'POST', body: { password: PASSWORD } }))
    expect(res.headers.get('set-cookie')).toMatch(/Secure/i)
  })

  it('rejects a wrong password without setting a cookie', async () => {
    const res = await POST(makeRequest('/api/admin/auth', { method: 'POST', body: { password: 'nope' } }))
    expect(res.status).toBe(401)
    expect(res.headers.get('set-cookie')).toBeNull()
  })

  it('fails closed when ADMIN_PASSWORD is unset', async () => {
    vi.stubEnv('ADMIN_PASSWORD', '')
    const res = await POST(makeRequest('/api/admin/auth', { method: 'POST', body: { password: '' } }))
    expect(res.status).toBe(401)
  })

  it('refuses to issue a session when ADMIN_SESSION_SECRET is too short', async () => {
    vi.stubEnv('ADMIN_SESSION_SECRET', 'short')
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const res = await POST(makeRequest('/api/admin/auth', { method: 'POST', body: { password: PASSWORD } }))
    expect(res.status).toBe(500)
    expect(res.headers.get('set-cookie')).toBeNull()
  })

  it('reports no session without a cookie, and DELETE expires the cookie', async () => {
    expect((await GET(makeRequest('/api/admin/auth'))).status).toBe(401)
    const setCookie = DELETE().headers.get('set-cookie')
    expect(setCookie).toMatch(new RegExp(`^${ADMIN_SESSION_COOKIE}=;`))
    expect(setCookie).toMatch(/Max-Age=0/i)
  })
})

describe('middleware admin guard', () => {
  it('returns 401 JSON for admin API calls with a missing, forged, or expired session', async () => {
    const expired = await createAdminSessionToken({ now: Date.now() - 13 * 60 * 60 * 1000 })
    for (const token of [undefined, 'true', `${Date.now() + 60_000}.${'A'.repeat(43)}`, expired]) {
      const res = await middleware(makeRequest('/api/admin/seasons', { method: 'DELETE', body: { seasonId: 'x' }, token }))
      expect(res.status).toBe(401)
      expect(await res.json()).toEqual({ error: 'Unauthorized' })
    }
  })

  it('lets requests with a valid session through', async () => {
    const token = await createAdminSessionToken()
    const res = await middleware(makeRequest('/api/admin/seasons/abc/playoffs', { method: 'POST', token }))
    expect(passedThrough(res)).toBe(true)
  })

  it('guards encoded, mixed-case, and trailing-slash spellings of admin paths', async () => {
    for (const path of ['/api/%61dmin/seasons', '/API/Admin/weeks', '/api/admin/scores/', '/api/admin//tier-movement']) {
      expect((await middleware(makeRequest(path))).status).toBe(401)
    }
  })

  it('leaves the login endpoint, preflights, and public APIs open', async () => {
    expect(passedThrough(await middleware(makeRequest('/api/admin/auth', { method: 'POST', body: {} })))).toBe(true)
    expect(passedThrough(await middleware(makeRequest('/api/admin/seasons', { method: 'OPTIONS' })))).toBe(true)
    expect(passedThrough(await middleware(makeRequest('/api/leagues')))).toBe(true)
  })

  it('keeps the CORS headers on both 401 and pass-through responses', async () => {
    const denied = await middleware(makeRequest('/api/admin/seasons', { origin: 'http://localhost:3000' }))
    expect(denied.headers.get('access-control-allow-origin')).toBe('http://localhost:3000')
    const open = await middleware(makeRequest('/api/leagues', { origin: 'https://evil.example' }))
    expect(open.headers.get('access-control-allow-origin')).toBeNull()
    expect(open.headers.get('access-control-allow-methods')).toBe('GET, POST, PATCH, DELETE, OPTIONS')
  })
})
