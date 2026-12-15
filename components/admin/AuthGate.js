'use client'

// Shared admin password gate — wraps every /admin/* page via AdminShell.
// The server is the source of truth: on load the gate asks GET /api/admin/auth
// whether the HttpOnly session cookie is valid, and signing in POSTs the
// password so the server can set that cookie. Nothing in sessionStorage is
// trusted. Any 401 from an /api/admin/* call (expired or missing session)
// drops the user back to this form.

import { useEffect, useState } from 'react'
import { Shield, Loader2 } from 'lucide-react'
import { onAdminUnauthorized } from '@/lib/adminFetch'

// Keys written by the old client-only gate. Cleared so a stale plaintext
// password doesn't linger in sessionStorage.
const LEGACY_SESSION_KEYS = ['admin_auth', 'admin_pw']

export default function AuthGate({ children }) {
  const [status, setStatus] = useState('checking') // 'checking' | 'authed' | 'login'
  const [pw, setPw] = useState('')
  const [err, setErr] = useState('')
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    LEGACY_SESSION_KEYS.forEach(key => sessionStorage.removeItem(key))

    const unsubscribe = onAdminUnauthorized(() => {
      setStatus('login')
      setErr('Your session has expired. Please sign in again.')
    })

    let cancelled = false
    fetch('/api/admin/auth', { cache: 'no-store' })
      .then(res => { if (!cancelled) setStatus(res.ok ? 'authed' : 'login') })
      .catch(() => { if (!cancelled) { setStatus('login'); setErr('Connection error') } })

    return () => { cancelled = true; unsubscribe() }
  }, [])

  const submit = async (e) => {
    e.preventDefault()
    setSubmitting(true); setErr('')
    try {
      const res = await fetch('/api/admin/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: pw }),
      })
      if (res.ok) {
        setPw('')
        setStatus('authed')
      } else if (res.status === 401) {
        setErr('Invalid password')
      } else {
        const data = await res.json().catch(() => ({}))
        setErr(data.error || 'Sign-in failed')
      }
    } catch {
      setErr('Connection error')
    }
    setSubmitting(false)
  }

  if (status === 'checking') return null
  if (status === 'authed') return children

  return (
    <div className="min-h-screen flex items-center justify-center px-4">
      <div className="card rounded-xl p-8 w-full max-w-sm">
        <div className="text-center mb-6">
          <Shield className="w-10 h-10 text-titos-gold mx-auto mb-3" />
          <h1 className="font-display text-2xl font-black text-titos-white">Admin Access</h1>
        </div>
        <form onSubmit={submit} className="space-y-4">
          <input
            type="password"
            value={pw}
            onChange={e => setPw(e.target.value)}
            placeholder="Password"
            autoFocus
            className="w-full px-4 py-3 bg-titos-elevated border border-titos-border rounded-lg text-titos-white placeholder-titos-gray-500 focus:outline-none focus:border-titos-gold/50"
          />
          {err && <p className="text-status-live text-sm text-center" role="alert">{err}</p>}
          <button type="submit" disabled={submitting} className="w-full btn-primary justify-center">
            {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Sign In'}
          </button>
        </form>
      </div>
    </div>
  )
}
