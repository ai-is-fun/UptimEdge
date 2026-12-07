import type { z } from 'zod'
import type {
  testNotificationChannelSchema,
  upsertNotificationChannelSchema,
} from '@shared/schemas/channel'
import type { NotificationChannel } from '@shared/types'
import { apiRequest } from './client'

export type UpsertNotificationChannelPayload = z.input<typeof upsertNotificationChannelSchema>
export type TestNotificationChannelPayload = z.input<
  typeof testNotificationChannelSchema
>['channel']

export function createNotificationChannel(
  payload: UpsertNotificationChannelPayload
): Promise<{ ok: boolean; channel: NotificationChannel }> {
  return apiRequest<{ ok: boolean; channel: NotificationChannel }>('/api/admin/notifications', {
    method: 'POST',
    json: payload,
  })
}

export function updateNotificationChannel(
  id: string,
  payload: UpsertNotificationChannelPayload
): Promise<{ ok: boolean; channel: NotificationChannel }> {
  return apiRequest<{ ok: boolean; channel: NotificationChannel }>(
    `/api/admin/notifications/${encodeURIComponent(id)}`,
    {
      method: 'PUT',
      json: payload,
    }
  )
}

export function deleteNotificationChannel(id: string): Promise<{ ok: boolean }> {
  return apiRequest<{ ok: boolean }>(`/api/admin/notifications/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}

export function testNotificationChannel(
  channel: TestNotificationChannelPayload
): Promise<{ ok: boolean; result?: { status?: number; error?: string }; error?: string }> {
  return apiRequest<{ ok: boolean; result?: { status?: number; error?: string }; error?: string }>(
    '/api/admin/notifications/test',
    {
      method: 'POST',
      json: { channel },
    }
  )
}
