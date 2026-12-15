// @vitest-environment node
// Guard test: middleware protects /api/admin/*, but a route must not depend on
// that alone — a matcher change would silently expose every handler. Every
// admin handler, plus the admin-only waiver listing, checks the session itself.
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'

const ADMIN_API = path.join(process.cwd(), 'app/api/admin')
// The login route issues the cookie, so it cannot require one.
const EXEMPT = ['app/api/admin/auth/route.js']

function routeFiles(dir) {
  return readdirSync(dir).flatMap(entry => {
    const full = path.join(dir, entry)
    if (statSync(full).isDirectory()) return routeFiles(full)
    return entry === 'route.js' ? [full] : []
  })
}

const HANDLER = /^export async function (GET|POST|PATCH|PUT|DELETE)\(/gm

describe('admin route guards', () => {
  const files = [...routeFiles(ADMIN_API), path.join(process.cwd(), 'app/api/waiver/route.js')]

  it('finds the admin routes to check', () => {
    expect(files.length).toBeGreaterThan(20)
  })

  it.each(files.map(f => path.relative(process.cwd(), f)))('%s guards every handler', (rel) => {
    const source = readFileSync(path.join(process.cwd(), rel), 'utf8')
    const handlers = [...source.matchAll(HANDLER)].map(m => m[1])
    if (EXEMPT.includes(rel) || handlers.length === 0) return
    const guards = source.match(/isAdminRequest\(request\)/g) || []
    // The waiver POST is public (players sign it); only its GET is admin.
    const expected = rel === 'app/api/waiver/route.js' ? 1 : handlers.length
    expect(guards.length, `${rel}: ${handlers.length} handler(s), ${guards.length} guard(s)`).toBe(expected)
  })

  it('no route still uses the old password-header check', () => {
    for (const f of files) {
      expect(readFileSync(f, 'utf8')).not.toMatch(/checkAdminPassword/)
    }
  })
})
