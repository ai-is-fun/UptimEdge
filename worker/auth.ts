import type { Env } from './env'

export const ADMIN_COOKIE_NAME = 'ue_admin_session'
const PAGE_COOKIE_PREFIX = 'ue_page_'
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7 // 7 days

export function timingSafeEqual(a: string, b: string): boolean {
  const encoder = new TextEncoder()
  const aBytes = encoder.encode(a)
  const bBytes = encoder.encode(b)
  const maxLen = Math.max(aBytes.length, bBytes.length)
  let diff = aBytes.length ^ bBytes.length
  for (let i = 0; i < maxLen; i++) {
    diff |= (aBytes[i] ?? 0) ^ (bBytes[i] ?? 0)
  }
  return diff === 0
}

async function hmacSign(secret: string, purpose: string, payload: string): Promise<string> {
  const enc = new TextEncoder()
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(`${purpose}:${secret}`),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  )
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(payload))
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

export async function createSessionToken(secret: string, purpose: string): Promise<string> {
  const exp = Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS
  const payload = String(exp)
  const sig = await hmacSign(secret, purpose, payload)
  return `${payload}.${sig}`
}

export async function verifySessionToken(
  token: string | undefined,
  secret: string,
  purpose: string
): Promise<boolean> {
  if (!token) return false
  const dotIdx = token.indexOf('.')
  if (dotIdx <= 0) return false
  const payload = token.slice(0, dotIdx)
  const sig = token.slice(dotIdx + 1)
  const exp = Number(payload)
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) return false
  const expected = await hmacSign(secret, purpose, payload)
  return timingSafeEqual(sig, expected)
}

export function safeDecodeURIComponent(input: string): string | null {
  try {
    return decodeURIComponent(input)
  } catch {
    return null
  }
}

export function parseCookies(request: Request): Record<string, string> {
  const header = request.headers.get('cookie') || ''
  const result: Record<string, string> = {}
  for (const part of header.split(';')) {
    const idx = part.indexOf('=')
    if (idx === -1) continue
    const k = part.slice(0, idx).trim()
    const v = part.slice(idx + 1).trim()
    if (k) result[k] = safeDecodeURIComponent(v) ?? v
  }
  return result
}

export function buildCookieHeader(
  name: string,
  value: string,
  request: Request,
  maxAge = SESSION_TTL_SECONDS
): string {
  const isHttps = new URL(request.url).protocol === 'https:'
  const attrs = [
    `${name}=${encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAge}`,
  ]
  if (isHttps) attrs.push('Secure')
  return attrs.join('; ')
}

export function isAdminConfigured(env: Env): boolean {
  return typeof env.ADMIN_PASSWORD === 'string' && env.ADMIN_PASSWORD.trim().length > 0
}

export async function isAdminAuthenticated(request: Request, env: Env): Promise<boolean> {
  if (!isAdminConfigured(env)) return false
  const secret = env.ADMIN_PASSWORD!.trim()

  const authHeader = request.headers.get('authorization')
  if (authHeader?.startsWith('Bearer ')) {
    if (timingSafeEqual(authHeader.slice(7).trim(), secret)) return true
  }

  const cookies = parseCookies(request)
  return verifySessionToken(cookies[ADMIN_COOKIE_NAME], secret, 'admin')
}

export function getEffectivePagePassword(pagePassword: string, env: Env): string {
  if (pagePassword && pagePassword.trim().length > 0) return pagePassword.trim()
  if (typeof env.SITE_PASSWORD === 'string' && env.SITE_PASSWORD.trim().length > 0) {
    return env.SITE_PASSWORD.trim()
  }
  return ''
}

export function getPageCookieName(slug: string): string {
  return PAGE_COOKIE_PREFIX + slug.replace(/[^a-zA-Z0-9_-]/g, '_')
}

export function verifyPasswordCandidate(input: string, configured: string): boolean {
  if (!configured) return true
  if (timingSafeEqual(input, configured)) return true
  const colonIdx = configured.indexOf(':')
  if (colonIdx !== -1) {
    const passPart = configured.slice(colonIdx + 1)
    if (passPart.length > 0 && timingSafeEqual(input, passPart)) return true
  }
  return false
}

function verifyBasicAuth(request: Request, configured: string): boolean {
  const authHeader = request.headers.get('authorization')
  if (!authHeader?.startsWith('Basic ')) return false
  try {
    const decoded = atob(authHeader.slice(6).trim())
    if (timingSafeEqual(decoded, configured)) return true
    if (!configured.includes(':')) {
      const idx = decoded.indexOf(':')
      if (idx !== -1 && timingSafeEqual(decoded.slice(idx + 1), configured)) return true
    }
    return false
  } catch {
    return false
  }
}

export async function isPageAuthenticated(
  request: Request,
  slug: string,
  pagePassword: string,
  env: Env
): Promise<boolean> {
  const effectivePassword = getEffectivePagePassword(pagePassword, env)
  if (!effectivePassword) return true
  if (await isAdminAuthenticated(request, env)) return true
  if (verifyBasicAuth(request, effectivePassword)) return true

  const cookies = parseCookies(request)
  const cookieName = getPageCookieName(slug)
  return verifySessionToken(cookies[cookieName], effectivePassword, `page:${slug}`)
}

export function generateRandomToken(byteLen = 16): string {
  const bytes = new Uint8Array(byteLen)
  crypto.getRandomValues(bytes)
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}
