import { NextResponse } from 'next/server'
import {
  ADMIN_SESSION_COOKIE,
  adminSessionCookieOptions,
  createAdminSessionToken,
} from '@/lib/adminSession'
import { isAdminRequest } from '@/lib/server/adminAuth'

// Admin login/session endpoint — the only /api/admin/* route middleware.js
// lets through without a session cookie.
//   POST   { password } → sets the signed HttpOnly session cookie
//   GET    → 200 if the session cookie is valid, 401 otherwise (AuthGate)
//   DELETE → clears the session cookie (sign out)
//
// Fails closed when ADMIN_PASSWORD or ADMIN_SESSION_SECRET is unset — there is
// deliberately no hardcoded fallback, because a leaked default becomes a
// universal backdoor the moment the env var goes missing.

export async function POST(request) {
  let password
  try {
    ({ password } = await request.json())
  } catch {
    return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  }

  const adminPassword = process.env.ADMIN_PASSWORD
  if (!adminPassword || password !== adminPassword) {
    return NextResponse.json({ error: 'Invalid password' }, { status: 401 })
  }

  const token = await createAdminSessionToken()
  if (!token) {
    console.error('ADMIN_SESSION_SECRET is unset or shorter than 32 characters; refusing to issue an admin session')
    return NextResponse.json({ error: 'Admin sessions are not configured on the server' }, { status: 500 })
  }

  const response = NextResponse.json({ success: true })
  response.cookies.set(ADMIN_SESSION_COOKIE, token, adminSessionCookieOptions())
  return response
}

export async function GET(request) {
  if (await isAdminRequest(request)) {
    return NextResponse.json({ authenticated: true })
  }
  return NextResponse.json({ authenticated: false }, { status: 401 })
}

export function DELETE() {
  const response = NextResponse.json({ success: true })
  response.cookies.set(ADMIN_SESSION_COOKIE, '', adminSessionCookieOptions(0))
  return response
}
