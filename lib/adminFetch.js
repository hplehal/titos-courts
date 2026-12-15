// Client helpers for /api/admin/* calls. Auth rides on the HttpOnly session
// cookie set by POST /api/admin/auth and enforced by middleware.js, so these
// attach no credentials — they only default the JSON content type.
//
// onAdminUnauthorized() lets AuthGate hear about a 401 from ANY admin API call,
// including the many plain fetch() call sites, so a missing or expired session
// sends the user back to the login form instead of failing silently.

const ADMIN_API_PREFIX = '/api/admin/'
const ADMIN_LOGIN_PATH = '/api/admin/auth'

const unauthorizedListeners = new Set()
let fetchPatched = false

function isAdminApiRequest(input) {
  const raw = typeof input === 'string' || input instanceof URL ? input : input?.url
  if (!raw) return false
  try {
    const url = new URL(raw, window.location.origin)
    return url.origin === window.location.origin
      && url.pathname.startsWith(ADMIN_API_PREFIX)
      && url.pathname !== ADMIN_LOGIN_PATH
  } catch {
    return false
  }
}

/** Subscribe to 401s from admin API calls. Returns an unsubscribe function. */
export function onAdminUnauthorized(listener) {
  unauthorizedListeners.add(listener)
  // Wrap window.fetch once and leave it in place — restoring it later could
  // clobber a wrapper installed by something else after us.
  if (!fetchPatched) {
    fetchPatched = true
    const originalFetch = window.fetch.bind(window)
    window.fetch = async (input, init) => {
      const res = await originalFetch(input, init)
      if (res.status === 401 && isAdminApiRequest(input)) {
        unauthorizedListeners.forEach(notify => notify())
      }
      return res
    }
  }
  return () => unauthorizedListeners.delete(listener)
}

export async function adminFetch(url, options = {}) {
  const headers = { ...(options.headers || {}) }
  if (options.body && typeof options.body === 'string') {
    headers['Content-Type'] = headers['Content-Type'] || 'application/json'
  }
  return fetch(url, { ...options, headers })
}

/** Convenience: POST JSON. */
export function adminPost(url, body) {
  return adminFetch(url, { method: 'POST', body: JSON.stringify(body) })
}

/** Convenience: PATCH JSON. */
export function adminPatch(url, body) {
  return adminFetch(url, { method: 'PATCH', body: JSON.stringify(body) })
}

/** Convenience: DELETE, optionally with a JSON body. */
export function adminDelete(url, body) {
  return adminFetch(url, {
    method: 'DELETE',
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
}
