import type { z } from 'zod'
import type { updateSettingsSchema } from '@shared/schemas/settings'
import type { GlobalSettings, WebDavBackupConfig, WebDavBackupFile } from '@shared/types'
import { apiRequest, apiText } from './client'

export type UpdateSettingsPayload = z.input<typeof updateSettingsSchema>

export function updateSettings(
  payload: UpdateSettingsPayload
): Promise<{ ok: boolean; settings: GlobalSettings }> {
  return apiRequest<{ ok: boolean; settings: GlobalSettings }>('/api/admin/settings', {
    method: 'PUT',
    json: payload,
  })
}

export function updateGroupOrder(
  groupOrder: string[],
  pinnedGroups: string[]
): Promise<{ ok: boolean; groupOrder: string[]; pinnedGroups: string[] }> {
  return apiRequest<{ ok: boolean; groupOrder: string[]; pinnedGroups: string[] }>(
    '/api/admin/groups/order',
    {
      method: 'PUT',
      json: { groupOrder, pinnedGroups },
    }
  )
}

export function exportBackup(includeSecrets = false): Promise<string> {
  const query = includeSecrets ? '?includeSecrets=1' : ''
  return apiText(`/api/admin/backup${query}`)
}

export function importBackup(payload: unknown): Promise<{ ok: boolean }> {
  return apiRequest<{ ok: boolean }>('/api/admin/backup/import', {
    method: 'POST',
    json: payload,
  })
}

export function saveWebDavConfig(
  webdav: Partial<WebDavBackupConfig>
): Promise<{ ok: boolean; webdav: WebDavBackupConfig }> {
  return apiRequest<{ ok: boolean; webdav: WebDavBackupConfig }>(
    '/api/admin/backup/webdav/config',
    {
      method: 'PUT',
      json: { webdav },
    }
  )
}

export function testWebDavConnection(
  webdav?: Partial<WebDavBackupConfig>,
  save = false
): Promise<{ ok: boolean; status: number; message: string }> {
  return apiRequest<{ ok: boolean; status: number; message: string }>(
    '/api/admin/backup/webdav/test',
    {
      method: 'POST',
      json: { webdav, save },
    }
  )
}

export function pushWebDavBackup(
  webdav?: Partial<WebDavBackupConfig>,
  save = false
): Promise<{
  ok: boolean
  filename: string
  size: number
  prunedCount: number
  webdav: WebDavBackupConfig
}> {
  return apiRequest<{
    ok: boolean
    filename: string
    size: number
    prunedCount: number
    webdav: WebDavBackupConfig
  }>('/api/admin/backup/webdav/push', {
    method: 'POST',
    json: { webdav, save },
  })
}

export function listWebDavBackups(
  webdav?: Partial<WebDavBackupConfig>,
  save = false
): Promise<{ ok: boolean; files: WebDavBackupFile[] }> {
  return apiRequest<{ ok: boolean; files: WebDavBackupFile[] }>('/api/admin/backup/webdav/list', {
    method: 'POST',
    json: { webdav, save },
  })
}

export function restoreWebDavBackup(
  filename: string,
  webdav?: Partial<WebDavBackupConfig>
): Promise<{ ok: boolean }> {
  return apiRequest<{ ok: boolean }>('/api/admin/backup/webdav/restore', {
    method: 'POST',
    json: { filename, webdav },
  })
}

export function deleteWebDavBackup(
  filename: string,
  webdav?: Partial<WebDavBackupConfig>
): Promise<{ ok: boolean }> {
  return apiRequest<{ ok: boolean }>('/api/admin/backup/webdav/delete', {
    method: 'POST',
    json: { filename, webdav },
  })
}
