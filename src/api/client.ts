export class ApiError extends Error {
  status: number
  body: unknown

  constructor(message: string, status: number, body?: unknown) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.body = body
  }
}

let unauthorizedHandler: (() => void) | null = null

export function setUnauthorizedHandler(handler: (() => void) | null) {
  unauthorizedHandler = handler
}

const AUTH_EXEMPT_ADMIN_PATHS = new Set([
  '/api/admin/login',
  '/api/admin/status',
  '/api/admin/logout',
])

function isAdminAuthExempt(url: string): boolean {
  const pathOnly = url.split('?')[0] ?? url
  return AUTH_EXEMPT_ADMIN_PATHS.has(pathOnly)
}

function handleAdminUnauthorized(url: string, status: number) {
  if (status === 401 && url.startsWith('/api/admin/') && !isAdminAuthExempt(url)) {
    unauthorizedHandler?.()
  }
}

function extractErrorMessage(data: unknown, status: number): string {
  if (
    data &&
    typeof data === 'object' &&
    'error' in data &&
    typeof data.error === 'string' &&
    data.error
  ) {
    return data.error
  }
  return `Request failed (${status})`
}

export interface ApiRequestInit extends RequestInit {
  json?: unknown
}

export async function apiRequest<T>(url: string, init: ApiRequestInit = {}): Promise<T> {
  const { json, headers: rawHeaders, body, ...rest } = init
  const headers = new Headers(rawHeaders)
  let finalBody = body

  if (json !== undefined) {
    if (!headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json')
    }
    finalBody = JSON.stringify(json)
  }

  const resp = await fetch(url, {
    ...rest,
    headers,
    body: finalBody,
    credentials: 'same-origin',
  })

  handleAdminUnauthorized(url, resp.status)

  if (resp.status === 204) {
    if (!resp.ok) {
      throw new ApiError(extractErrorMessage(null, resp.status), resp.status, null)
    }
    return undefined as T
  }

  const contentType = resp.headers.get('content-type') || ''
  let data: unknown = null

  if (contentType.includes('application/json')) {
    try {
      data = await resp.json()
    } catch {
      data = null
    }
  } else {
    const text = await resp.text()
    try {
      data = text ? JSON.parse(text) : null
    } catch {
      data = text
    }
  }

  if (!resp.ok) {
    throw new ApiError(extractErrorMessage(data, resp.status), resp.status, data)
  }

  return data as T
}

export async function apiConditionalGet<T>(
  url: string,
  options: { etag?: string; headers?: HeadersInit; signal?: AbortSignal } = {}
): Promise<{ notModified: true; etag: string } | { notModified: false; etag: string; data: T }> {
  const headers = new Headers(options.headers)
  if (options.etag) {
    headers.set('If-None-Match', options.etag)
  }

  const resp = await fetch(url, {
    headers,
    signal: options.signal,
    credentials: 'same-origin',
  })

  handleAdminUnauthorized(url, resp.status)

  if (resp.status === 304) {
    return { notModified: true, etag: resp.headers.get('ETag') || options.etag || '' }
  }

  let data: unknown = null
  try {
    data = await resp.json()
  } catch {
    data = null
  }

  if (!resp.ok) {
    throw new ApiError(extractErrorMessage(data, resp.status), resp.status, data)
  }

  return {
    notModified: false,
    etag: resp.headers.get('ETag') || '',
    data: data as T,
  }
}

export async function apiText(url: string, init: RequestInit = {}): Promise<string> {
  const resp = await fetch(url, {
    ...init,
    credentials: 'same-origin',
  })

  handleAdminUnauthorized(url, resp.status)

  const text = await resp.text()
  if (!resp.ok) {
    let parsed: unknown = text
    try {
      parsed = text ? JSON.parse(text) : null
    } catch {
      parsed = text
    }
    throw new ApiError(extractErrorMessage(parsed, resp.status), resp.status, parsed)
  }

  return text
}
