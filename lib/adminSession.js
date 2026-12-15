// Signed admin session cookie, shared by the login route (app/api/admin/auth),
// middleware.js, and route-level checks (lib/server/adminAuth.js). Uses only
// Web Crypto so the same code runs in the edge (middleware) and Node runtimes.
//
// Token format: "<expiresAtMs>.<base64url HMAC-SHA256 of 'admin-session:v1:<expiresAtMs>'>"
// The token is stateless: signing out clears the cookie, and rotating
// ADMIN_SESSION_SECRET invalidates every outstanding session.
//
// Fails closed: if ADMIN_SESSION_SECRET is unset or shorter than 32 characters,
// no token is ever issued or accepted. Do NOT add a hardcoded fallback secret.

export const ADMIN_SESSION_COOKIE = 'titos_admin_session'
export const ADMIN_SESSION_TTL_SECONDS = 60 * 60 * 12
// Site-wide path: admin-only endpoints live outside /api/admin too (the waiver
// list is served from /api/waiver), and a narrower path would stop the browser
// sending the cookie there. The cookie is HttpOnly and SameSite=Strict, so a
// wider path costs nothing — public routes simply ignore it.
export const ADMIN_SESSION_COOKIE_PATH = '/'

const MIN_SECRET_LENGTH = 32
const TOKEN_PATTERN = /^(\d{13,16})\.([A-Za-z0-9_-]{43})$/
const encoder = new TextEncoder()
const keyCache = new Map()

function usableSecret(secret) {
  return typeof secret === 'string' && secret.length >= MIN_SECRET_LENGTH ? secret : null
}

function hmacKey(secret) {
  if (!keyCache.has(secret)) {
    keyCache.set(secret, crypto.subtle.importKey(
      'raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify'],
    ))
  }
  return keyCache.get(secret)
}

function signedPayload(expiresAt) {
  return encoder.encode(`admin-session:v1:${expiresAt}`)
}

function toBase64Url(buffer) {
  let binary = ''
  for (const byte of new Uint8Array(buffer)) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromBase64Url(value) {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (value.length % 4)) % 4)
  return Uint8Array.from(atob(base64), c => c.charCodeAt(0))
}

/** Returns a new session token, or null when no usable secret is configured. */
export async function createAdminSessionToken({
  secret = process.env.ADMIN_SESSION_SECRET,
  now = Date.now(),
  ttlSeconds = ADMIN_SESSION_TTL_SECONDS,
} = {}) {
  const key = usableSecret(secret)
  if (!key) return null
  const expiresAt = now + ttlSeconds * 1000
  const signature = await crypto.subtle.sign('HMAC', await hmacKey(key), signedPayload(expiresAt))
  return `${expiresAt}.${toBase64Url(signature)}`
}

/** True only for an unexpired token signed with the configured secret. */
export async function verifyAdminSessionToken(token, {
  secret = process.env.ADMIN_SESSION_SECRET,
  now = Date.now(),
} = {}) {
  const key = usableSecret(secret)
  if (!key || typeof token !== 'string') return false
  const match = TOKEN_PATTERN.exec(token)
  if (!match) return false
  const expiresAt = Number(match[1])
  if (!Number.isSafeInteger(expiresAt) || expiresAt <= now) return false
  // subtle.verify compares in constant time.
  return crypto.subtle.verify('HMAC', await hmacKey(key), fromBase64Url(match[2]), signedPayload(expiresAt))
}

/** Cookie attributes for NextResponse#cookies.set. Pass maxAge 0 to clear. */
export function adminSessionCookieOptions(maxAge = ADMIN_SESSION_TTL_SECONDS) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: ADMIN_SESSION_COOKIE_PATH,
    maxAge,
  }
}
