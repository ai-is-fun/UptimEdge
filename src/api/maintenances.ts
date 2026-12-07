import type { z } from 'zod'
import type { upsertMaintenanceSchema } from '@shared/schemas/maintenance'
import type { MaintenanceRecord } from '@shared/types'
import { apiRequest } from './client'

export type UpsertMaintenancePayload = z.input<typeof upsertMaintenanceSchema>

export function createMaintenance(
  payload: UpsertMaintenancePayload
): Promise<{ ok: boolean; maintenance: MaintenanceRecord }> {
  return apiRequest<{ ok: boolean; maintenance: MaintenanceRecord }>('/api/admin/maintenances', {
    method: 'POST',
    json: payload,
  })
}

export function updateMaintenance(
  id: string,
  payload: UpsertMaintenancePayload
): Promise<{ ok: boolean; maintenance: MaintenanceRecord }> {
  return apiRequest<{ ok: boolean; maintenance: MaintenanceRecord }>(
    `/api/admin/maintenances/${encodeURIComponent(id)}`,
    {
      method: 'PUT',
      json: payload,
    }
  )
}

export function deleteMaintenance(id: string): Promise<{ ok: boolean }> {
  return apiRequest<{ ok: boolean }>(`/api/admin/maintenances/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}
