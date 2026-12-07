import type {
  PublicIncidentsResponse,
  PublicSiteInfoResponse,
  PublicStatusPageResponse,
} from '@shared/types'
import { ApiError, apiConditionalGet, apiRequest } from './client'

export interface StatusAuthErrorBody {
  error?: string
  authRequired?: boolean
  slug?: string
  title?: string
  adminConfigured?: boolean
}

export function isStatusAuthError(err: unknown): err is ApiError & { body: StatusAuthErrorBody } {
  if (!(err instanceof ApiError) || err.status !== 401) return false
  const body = err.body as StatusAuthErrorBody | null
  return Boolean(body && body.authRequired)
}

export function fetchSiteInfo(signal?: AbortSignal): Promise<PublicSiteInfoResponse> {
  return apiRequest<PublicSiteInfoResponse>('/api/site', { signal })
}

export function fetchStatusPage(
  slug?: string,
  options: { etag?: string; signal?: AbortSignal } = {}
) {
  const path = slug ? `/api/status/${encodeURIComponent(slug)}` : '/api/status'
  return apiConditionalGet<PublicStatusPageResponse>(path, {
    etag: options.etag,
    headers: { 'X-UptimEdge-UI': '1' },
    signal: options.signal,
  })
}

export function unlockStatusPage(slug: string, password: string): Promise<{ ok: boolean }> {
  return apiRequest<{ ok: boolean }>(`/api/status/${encodeURIComponent(slug)}/unlock`, {
    method: 'POST',
    json: { password },
  })
}

export function fetchIncidentsPage(
  slug?: string,
  signal?: AbortSignal
): Promise<PublicIncidentsResponse> {
  const path = slug ? `/api/incidents/${encodeURIComponent(slug)}` : '/api/incidents'
  return apiRequest<PublicIncidentsResponse>(path, {
    headers: { 'X-UptimEdge-UI': '1' },
    signal,
  })
}
