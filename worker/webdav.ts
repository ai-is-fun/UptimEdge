import type { FullBackupPayload, WebDavBackupConfig, WebDavBackupFile } from '@shared/types'
import { resolveSecretString, type Env } from './env'

export const DEFAULT_WEBDAV_CONFIG: WebDavBackupConfig = {
  enabled: false,
  url: '',
  username: '',
  password: '',
  filenamePrefix: 'uptimedge-backup',
  autoBackupIntervalHours: 0,
  maxBackups: 10,
  lastBackupAt: 0,
  lastBackupStatus: '',
  lastBackupMessage: '',
}

const PROPFIND_XML = `<?xml version="1.0" encoding="utf-8" ?>
<d:propfind xmlns:d="DAV:">
  <d:prop>
    <d:getcontentlength/>
    <d:getlastmodified/>
  </d:prop>
</d:propfind>`

const WEBDAV_TIMEOUT_MS = 15_000

function encodeBasicAuth(username: string, password: string): string {
  const bytes = new TextEncoder().encode(`${username}:${password}`)
  let binary = ''
  for (const byte of bytes) {
    binary += String.fromCharCode(byte)
  }
  return `Basic ${btoa(binary)}`
}

export function sanitizeFilenamePrefix(prefix: string | undefined): string {
  const cleaned = (prefix || 'uptimedge-backup')
    .trim()
    .replace(/[^a-zA-Z0-9._-]/g, '-')
    .replace(/^-+|-+$/g, '')
  return cleaned || 'uptimedge-backup'
}

function assertSafeBackupFilename(filename: string): string {
  const name = filename.trim()
  if (
    !name ||
    name === '.' ||
    name === '..' ||
    name.includes('/') ||
    name.includes('\\') ||
    name.includes('..') ||
    !name.toLowerCase().endsWith('.json')
  ) {
    throw new Error('Invalid backup filename')
  }
  return name
}

function resolveWebDavEndpoint(
  config: WebDavBackupConfig,
  env: Env
): { dirUrl: string; dirPathname: string; authHeader: string | null } {
  const rawUrl = resolveSecretString(config.url || '', env).trim()
  if (!rawUrl) {
    throw new Error('WebDAV directory URL is required')
  }
  let parsed: URL
  try {
    parsed = new URL(rawUrl)
  } catch {
    throw new Error('Invalid WebDAV URL')
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('WebDAV URL must start with http:// or https://')
  }

  parsed.search = ''
  parsed.hash = ''
  if (!parsed.pathname.endsWith('/')) {
    parsed.pathname = `${parsed.pathname}/`
  }

  const username = resolveSecretString(config.username || '', env)
  const password = resolveSecretString(config.password || '', env)
  const authHeader =
    username !== '' || password !== '' ? encodeBasicAuth(username, password) : null

  return {
    dirUrl: parsed.toString(),
    dirPathname: parsed.pathname,
    authHeader,
  }
}

function buildHeaders(
  authHeader: string | null,
  extra: Record<string, string> = {}
): Record<string, string> {
  const headers: Record<string, string> = { ...extra }
  if (authHeader) {
    headers['Authorization'] = authHeader
  }
  return headers
}

function decodeXmlEntities(input: string): string {
  return input
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
}

function safeDecodeUriComponent(input: string): string {
  try {
    return decodeURIComponent(input)
  } catch {
    return input
  }
}

function extractTagText(block: string, tagName: string): string | null {
  const re = new RegExp(
    `<(?:[\\w-]+:)?${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/(?:[\\w-]+:)?${tagName}>`,
    'i'
  )
  const match = re.exec(block)
  if (!match) return null
  return decodeXmlEntities(match[1].trim())
}

export function parseWebDavPropfindXml(xml: string, dirPathname: string): WebDavBackupFile[] {
  const responseRe =
    /<(?:[\w-]+:)?response(?:\s[^>]*)?>([\s\S]*?)<\/(?:[\w-]+:)?response>/gi
  const normalizedDir = safeDecodeUriComponent(dirPathname).replace(/\/+$/, '')
  const byName = new Map<string, WebDavBackupFile>()

  let match: RegExpExecArray | null
  while ((match = responseRe.exec(xml)) !== null) {
    const block = match[1]
    const rawHref = extractTagText(block, 'href')
    if (!rawHref) continue

    let hrefPathname = rawHref
    if (/^https?:\/\//i.test(rawHref)) {
      try {
        hrefPathname = new URL(rawHref).pathname
      } catch {
        continue
      }
    } else {
      hrefPathname = rawHref.split('?')[0].split('#')[0]
    }

    if (hrefPathname.endsWith('/')) continue
    const decodedPath = safeDecodeUriComponent(hrefPathname)
    if (decodedPath.replace(/\/+$/, '') === normalizedDir) continue

    const segments = decodedPath.split('/').filter(Boolean)
    const name = segments[segments.length - 1] ?? ''
    if (!name || !name.toLowerCase().endsWith('.json') || name.includes('\\')) continue

    const sizeRaw = extractTagText(block, 'getcontentlength')
    const parsedSize = sizeRaw !== null ? Number.parseInt(sizeRaw, 10) : 0
    const size = Number.isFinite(parsedSize) && parsedSize >= 0 ? parsedSize : 0
    const lastModified = extractTagText(block, 'getlastmodified') ?? ''

    if (!byName.has(name)) {
      byName.set(name, { name, size, lastModified })
    }
  }

  return Array.from(byName.values()).sort((a, b) => {
    const ta = a.lastModified ? Date.parse(a.lastModified) : Number.NaN
    const tb = b.lastModified ? Date.parse(b.lastModified) : Number.NaN
    const va = Number.isFinite(ta) ? ta : -Infinity
    const vb = Number.isFinite(tb) ? tb : -Infinity
    if (va !== vb) return vb - va
    return b.name.localeCompare(a.name)
  })
}

export async function testWebDavConnection(
  config: WebDavBackupConfig,
  env: Env
): Promise<{ ok: boolean; status: number; message: string }> {
  const { dirUrl, authHeader } = resolveWebDavEndpoint(config, env)

  const resp = await fetch(dirUrl, {
    method: 'PROPFIND',
    headers: buildHeaders(authHeader, {
      Depth: '0',
      'Content-Type': 'application/xml; charset=utf-8',
    }),
    body: PROPFIND_XML,
    signal: AbortSignal.timeout(WEBDAV_TIMEOUT_MS),
  })

  if (resp.status === 200 || resp.status === 207) {
    return { ok: true, status: resp.status, message: 'OK' }
  }

  if (resp.status === 404) {
    const mkcol = await fetch(dirUrl, {
      method: 'MKCOL',
      headers: buildHeaders(authHeader),
      signal: AbortSignal.timeout(WEBDAV_TIMEOUT_MS),
    })
    if (mkcol.status === 200 || mkcol.status === 201 || mkcol.status === 204) {
      return { ok: true, status: mkcol.status, message: 'Directory created' }
    }
    return {
      ok: false,
      status: mkcol.status,
      message: `MKCOL HTTP ${mkcol.status}${mkcol.statusText ? ` ${mkcol.statusText}` : ''}`,
    }
  }

  if (resp.status === 405) {
    const opt = await fetch(dirUrl, {
      method: 'OPTIONS',
      headers: buildHeaders(authHeader),
      signal: AbortSignal.timeout(WEBDAV_TIMEOUT_MS),
    })
    if (opt.status === 200 || opt.status === 204) {
      return { ok: true, status: opt.status, message: 'OK' }
    }
    return {
      ok: false,
      status: opt.status,
      message: `OPTIONS HTTP ${opt.status}${opt.statusText ? ` ${opt.statusText}` : ''}`,
    }
  }

  return {
    ok: false,
    status: resp.status,
    message: `HTTP ${resp.status}${resp.statusText ? ` ${resp.statusText}` : ''}`,
  }
}

export async function listWebDavBackups(
  config: WebDavBackupConfig,
  env: Env
): Promise<WebDavBackupFile[]> {
  const { dirUrl, dirPathname, authHeader } = resolveWebDavEndpoint(config, env)

  const resp = await fetch(dirUrl, {
    method: 'PROPFIND',
    headers: buildHeaders(authHeader, {
      Depth: '1',
      'Content-Type': 'application/xml; charset=utf-8',
    }),
    body: PROPFIND_XML,
    signal: AbortSignal.timeout(WEBDAV_TIMEOUT_MS),
  })

  if (resp.status === 404) {
    return []
  }

  if (!resp.ok && resp.status !== 207) {
    throw new Error(`WebDAV PROPFIND failed: HTTP ${resp.status}`)
  }

  const xml = await resp.text()
  return parseWebDavPropfindXml(xml, dirPathname)
}

export async function deleteWebDavBackup(
  config: WebDavBackupConfig,
  filename: string,
  env: Env
): Promise<void> {
  const safeName = assertSafeBackupFilename(filename)
  const { dirUrl, authHeader } = resolveWebDavEndpoint(config, env)
  const targetUrl = `${dirUrl}${encodeURIComponent(safeName)}`

  const resp = await fetch(targetUrl, {
    method: 'DELETE',
    headers: buildHeaders(authHeader),
    signal: AbortSignal.timeout(WEBDAV_TIMEOUT_MS),
  })

  if (!resp.ok && resp.status !== 404) {
    throw new Error(`WebDAV DELETE failed: HTTP ${resp.status}`)
  }
}

export async function uploadBackupToWebDav(
  config: WebDavBackupConfig,
  payload: FullBackupPayload,
  env: Env
): Promise<{ filename: string; size: number; prunedCount: number }> {
  const { dirUrl, authHeader } = resolveWebDavEndpoint(config, env)
  const prefix = sanitizeFilenamePrefix(config.filenamePrefix)
  const ts = new Date().toISOString().replace(/[:.]/g, '-')
  const filename = `${prefix}-${ts}.json`
  const targetUrl = `${dirUrl}${encodeURIComponent(filename)}`
  const bodyStr = JSON.stringify(payload, null, 2)
  const size = new TextEncoder().encode(bodyStr).byteLength

  let resp = await fetch(targetUrl, {
    method: 'PUT',
    headers: buildHeaders(authHeader, {
      'Content-Type': 'application/json; charset=utf-8',
    }),
    body: bodyStr,
    signal: AbortSignal.timeout(WEBDAV_TIMEOUT_MS),
  })

  if (resp.status === 404 || resp.status === 409) {
    await fetch(dirUrl, {
      method: 'MKCOL',
      headers: buildHeaders(authHeader),
      signal: AbortSignal.timeout(WEBDAV_TIMEOUT_MS),
    }).catch(() => {})

    resp = await fetch(targetUrl, {
      method: 'PUT',
      headers: buildHeaders(authHeader, {
        'Content-Type': 'application/json; charset=utf-8',
      }),
      body: bodyStr,
      signal: AbortSignal.timeout(WEBDAV_TIMEOUT_MS),
    })
  }

  if (!resp.ok) {
    throw new Error(`WebDAV PUT failed: HTTP ${resp.status}`)
  }

  let prunedCount = 0
  if (config.maxBackups > 0) {
    try {
      const files = await listWebDavBackups(config, env)
      const matching = files.filter(
        (f) => f.name.startsWith(`${prefix}-`) && f.name.endsWith('.json')
      )
      if (matching.length > config.maxBackups) {
        for (const oldFile of matching.slice(config.maxBackups)) {
          await deleteWebDavBackup(config, oldFile.name, env)
          prunedCount++
        }
      }
    } catch {
      // Best-effort pruning; upload already succeeded
    }
  }

  return { filename, size, prunedCount }
}

export async function downloadWebDavBackup(
  config: WebDavBackupConfig,
  filename: string,
  env: Env
): Promise<Partial<FullBackupPayload>> {
  const safeName = assertSafeBackupFilename(filename)
  const { dirUrl, authHeader } = resolveWebDavEndpoint(config, env)
  const targetUrl = `${dirUrl}${encodeURIComponent(safeName)}`

  const resp = await fetch(targetUrl, {
    method: 'GET',
    headers: buildHeaders(authHeader),
    signal: AbortSignal.timeout(WEBDAV_TIMEOUT_MS),
  })

  if (!resp.ok) {
    throw new Error(`WebDAV GET failed: HTTP ${resp.status}`)
  }

  const parsed = (await resp.json()) as unknown
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Invalid backup JSON payload')
  }
  const obj = parsed as Record<string, unknown>
  const hasKnownSection =
    'monitors' in obj ||
    'settings' in obj ||
    'statusPages' in obj ||
    'notificationChannels' in obj ||
    'maintenances' in obj
  if (!hasKnownSection) {
    throw new Error('File does not appear to be an UptimEdge backup')
  }
  return obj as Partial<FullBackupPayload>
}
