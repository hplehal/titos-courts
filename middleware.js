import { NextResponse } from 'next/server'
import { ADMIN_SESSION_COOKIE, verifyAdminSessionToken } from './lib/adminSession'

const ALLOWED_ORIGINS = [
  'https://titoscourts.com',
  'https://www.titoscourts.com',
  'http://localhost:3000',
]

// The login endpoint issues the session cookie, so it can't require one.
const ADMIN_LOGIN_PATH = '/api/admin/auth'

// Normalise before matching so percent-encoded, mixed-case, or doubled-slash
// spellings of an admin path can't slip past the check.
function requiresAdminSession(pathname) {
  let path = pathname
  try { path = decodeURIComponent(pathname) } catch { /* malformed — match the raw path */ }
  path = path.toLowerCase().replace(/\/{2,}/g, '/').replace(/\/+$/, '')
  return (path === '/api/admin' || path.startsWith('/api/admin/')) && path !== ADMIN_LOGIN_PATH
}

function withCors(request, response) {
  // Restrict CORS on API routes to same origin only
  if (request.nextUrl.pathname.startsWith('/api/')) {
    const origin = request.headers.get('origin')
    if (origin && ALLOWED_ORIGINS.includes(origin)) {
      response.headers.set('Access-Control-Allow-Origin', origin)
    }
    // Don't set wildcard — if origin is not in the list, no CORS header is sent

    response.headers.set('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS')
    response.headers.set('Access-Control-Allow-Headers', 'Content-Type')
  }
  return response
}

export async function middleware(request) {
  // Every /api/admin/* route except login requires a valid signed session
  // cookie. CORS preflights never carry cookies, so they pass through as before.
  if (request.method !== 'OPTIONS' && requiresAdminSession(request.nextUrl.pathname)) {
    const token = request.cookies.get(ADMIN_SESSION_COOKIE)?.value
    if (!(await verifyAdminSessionToken(token))) {
      return withCors(request, NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    }
  }

  return withCors(request, NextResponse.next())
}

export const config = {
  matcher: '/api/:path*',
}
