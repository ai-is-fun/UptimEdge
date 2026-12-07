import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  ADMIN_COOKIE_NAME,
  buildCookieHeader,
  createSessionToken,
  getPageCookieName,
  isAdminAuthenticated,
  isPageAuthenticated,
  parseCookies,
  timingSafeEqual,
  verifyPasswordCandidate,
  verifySessionToken,
} from '../../worker/auth'
import type { Env } from '../../worker/env'

describe('worker/auth', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('compares strings with timingSafeEqual', () => {
    expect(timingSafeEqual('', '')).toBe(true)
    expect(timingSafeEqual('secret-123', 'secret-123')).toBe(true)
    expect(timingSafeEqual('secret-123', 'secret-124')).toBe(false)
    expect(timingSafeEqual('short', 'longer-string')).toBe(false)
  })

  it('creates and verifies HMAC session tokens with expiry check', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'))

    const token = await createSessionToken('admin-pass', 'admin')
    expect(await verifySessionToken(token, 'admin-pass', 'admin')).toBe(true)
    expect(await verifySessionToken(token, 'wrong-pass', 'admin')).toBe(false)
    expect(await verifySessionToken(token, 'admin-pass', 'page:default')).toBe(false)
    expect(await verifySessionToken(`${token}0`, 'admin-pass', 'admin')).toBe(false)
    expect(await verifySessionToken('malformed', 'admin-pass', 'admin')).toBe(false)

    // Advance past 7-day TTL
    vi.advanceTimersByTime(7 * 24 * 60 * 60 * 1000 + 2000)
    expect(await verifySessionToken(token, 'admin-pass', 'admin')).toBe(false)
  })

  it('parses cookies and builds HttpOnly cookie headers', () => {
    const req = new Request('https://status.example.com/api/admin/login', {
      headers: {
        cookie: 'foo=bar; ue_admin_session=123.abc%2Bdef; empty=',
      },
    })
    expect(parseCookies(req)).toEqual({
      foo: 'bar',
      ue_admin_session: '123.abc+def',
      empty: '',
    })

    const httpsHeader = buildCookieHeader(ADMIN_COOKIE_NAME, 'tok.sig', req)
    expect(httpsHeader).toContain('ue_admin_session=tok.sig')
    expect(httpsHeader).toContain('HttpOnly')
    expect(httpsHeader).toContain('SameSite=Lax')
    expect(httpsHeader).toContain('Secure')

    const httpReq = new Request('http://localhost:5173/api/admin/login')
    const httpHeader = buildCookieHeader(ADMIN_COOKIE_NAME, 'tok.sig', httpReq, 0)
    expect(httpHeader).toContain('Max-Age=0')
    expect(httpHeader).not.toContain('Secure')
  })

  it('verifies plain and user:pass password candidates', () => {
    expect(verifyPasswordCandidate('anything', '')).toBe(true)
    expect(verifyPasswordCandidate('hunter2', 'hunter2')).toBe(true)
    expect(verifyPasswordCandidate('wrong', 'hunter2')).toBe(false)
    expect(verifyPasswordCandidate('ops:hunter2', 'ops:hunter2')).toBe(true)
    expect(verifyPasswordCandidate('hunter2', 'ops:hunter2')).toBe(true)
    expect(verifyPasswordCandidate('ops:wrong', 'ops:hunter2')).toBe(false)
  })

  it('authenticates admin via Bearer token or signed session cookie', async () => {
    const env: Env = { ADMIN_PASSWORD: '  top-secret  ' }

    const bearerReq = new Request('https://example.com/api/admin/dashboard', {
      headers: { authorization: 'Bearer top-secret' },
    })
    expect(await isAdminAuthenticated(bearerReq, env)).toBe(true)

    const token = await createSessionToken('top-secret', 'admin')
    const cookieReq = new Request('https://example.com/api/admin/dashboard', {
      headers: { cookie: `${ADMIN_COOKIE_NAME}=${encodeURIComponent(token)}` },
    })
    expect(await isAdminAuthenticated(cookieReq, env)).toBe(true)

    const badReq = new Request('https://example.com/api/admin/dashboard', {
      headers: { authorization: 'Bearer nope' },
    })
    expect(await isAdminAuthenticated(badReq, env)).toBe(false)
    expect(await isAdminAuthenticated(bearerReq, {})).toBe(false)
  })

  it('authenticates status pages via no password, SITE_PASSWORD, Basic auth, admin bypass, or cookie', async () => {
    const baseReq = new Request('https://example.com/api/status/ops')
    expect(await isPageAuthenticated(baseReq, 'ops', '', {})).toBe(true)

    const envWithSitePass: Env = { ADMIN_PASSWORD: 'admin-pw', SITE_PASSWORD: 'viewer:site-pw' }
    expect(await isPageAuthenticated(baseReq, 'ops', '', envWithSitePass)).toBe(false)

    // Basic auth matching user:pass
    const basicReq = new Request('https://example.com/api/status/ops', {
      headers: { authorization: `Basic ${btoa('viewer:site-pw')}` },
    })
    expect(await isPageAuthenticated(basicReq, 'ops', '', envWithSitePass)).toBe(true)

    // Basic auth with simple SITE_PASSWORD without colon
    const simpleBasicReq = new Request('https://example.com/api/status/ops', {
      headers: { authorization: `Basic ${btoa('anyuser:onlypass')}` },
    })
    expect(
      await isPageAuthenticated(simpleBasicReq, 'ops', '', { SITE_PASSWORD: 'onlypass' })
    ).toBe(true)

    // Page password overrides SITE_PASSWORD
    expect(await isPageAuthenticated(basicReq, 'ops', 'page-only', envWithSitePass)).toBe(false)

    // Page cookie works for matching slug
    const pageToken = await createSessionToken('page-only', 'page:ops')
    const cookieReq = new Request('https://example.com/api/status/ops', {
      headers: { cookie: `${getPageCookieName('ops')}=${encodeURIComponent(pageToken)}` },
    })
    expect(await isPageAuthenticated(cookieReq, 'ops', 'page-only', envWithSitePass)).toBe(true)

    // Admin Bearer token bypasses page lock
    const adminReq = new Request('https://example.com/api/status/ops', {
      headers: { authorization: 'Bearer admin-pw' },
    })
    expect(await isPageAuthenticated(adminReq, 'ops', 'page-only', envWithSitePass)).toBe(true)
  })
})
