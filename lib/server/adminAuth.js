// Route-level admin check. middleware.js already rejects /api/admin/* requests
// without a valid session cookie; routes call this as well as defense in depth,
// so they stay protected if the middleware matcher ever changes.
//
// Fails closed: with ADMIN_SESSION_SECRET unset no session verifies, so no
// request is ever authorised (see lib/adminSession.js).

import { ADMIN_SESSION_COOKIE, verifyAdminSessionToken } from '@/lib/adminSession'

export function isAdminRequest(request) {
  return verifyAdminSessionToken(request.cookies?.get(ADMIN_SESSION_COOKIE)?.value)
}

export function unauthorized() {
  return Response.json({ error: 'Unauthorized' }, { status: 401 })
}
