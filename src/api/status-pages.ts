import type { z } from 'zod'
import type { createStatusPageSchema, updateStatusPageSchema } from '@shared/schemas/status-page'
import type { StatusPageRecord } from '@shared/types'
import { apiRequest } from './client'

export type CreateStatusPagePayload = z.input<typeof createStatusPageSchema>
export type UpdateStatusPagePayload = z.input<typeof updateStatusPageSchema>

export function createStatusPage(
  payload: CreateStatusPagePayload
): Promise<{ ok: boolean; statusPage: StatusPageRecord }> {
  return apiRequest<{ ok: boolean; statusPage: StatusPageRecord }>('/api/admin/status-pages', {
    method: 'POST',
    json: payload,
  })
}

export function updateStatusPage(
  slug: string,
  payload: UpdateStatusPagePayload
): Promise<{ ok: boolean; statusPage: StatusPageRecord }> {
  return apiRequest<{ ok: boolean; statusPage: StatusPageRecord }>(
    `/api/admin/status-pages/${encodeURIComponent(slug)}`,
    {
      method: 'PUT',
      json: payload,
    }
  )
}

export function deleteStatusPage(slug: string): Promise<{ ok: boolean }> {
  return apiRequest<{ ok: boolean }>(`/api/admin/status-pages/${encodeURIComponent(slug)}`, {
    method: 'DELETE',
  })
}
