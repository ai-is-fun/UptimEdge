import { asc, eq } from 'drizzle-orm'
import type {
  NotificationChannel,
  NotificationChannelConfig,
  NotificationChannelType,
} from '@shared/types'
import { generateRandomToken } from '../../auth'
import { createDb } from '../client'
import { monitorNotifications, notificationChannels, type ChannelDbRow } from '../schema'
import { safeJsonParse } from './utils'

function mapChannelRow(row: ChannelDbRow): NotificationChannel {
  return {
    id: row.id,
    name: row.name,
    type: row.type as NotificationChannelType,
    active: row.active === 1,
    isDefault: row.isDefault === 1,
    config: safeJsonParse<NotificationChannelConfig>(row.configJson, {}),
    createdAt: row.createdAt,
  }
}

export async function listNotificationChannels(d1: D1Database): Promise<NotificationChannel[]> {
  const db = createDb(d1)
  const rows = await db
    .select()
    .from(notificationChannels)
    .orderBy(asc(notificationChannels.createdAt))
    .all()
  return rows.map(mapChannelRow)
}

export async function getNotificationChannelById(
  d1: D1Database,
  id: string
): Promise<NotificationChannel | null> {
  const db = createDb(d1)
  const row = await db
    .select()
    .from(notificationChannels)
    .where(eq(notificationChannels.id, id))
    .get()
  return row ? mapChannelRow(row) : null
}

export async function getChannelsForMonitor(
  d1: D1Database,
  monitorId: string
): Promise<NotificationChannel[]> {
  const { results } = await d1
    .prepare(
      `SELECT nc.id, nc.name, nc.type, nc.active, nc.is_default AS isDefault,
              nc.config_json AS configJson, nc.created_at AS createdAt
       FROM notification_channels nc
       INNER JOIN monitor_notifications mn ON mn.channel_id = nc.id
       WHERE mn.monitor_id = ? AND nc.active = 1`
    )
    .bind(monitorId)
    .all<ChannelDbRow>()
  return results.map(mapChannelRow)
}

export type UpsertChannelInput = {
  id?: string
  name: string
  type: NotificationChannelType
  active?: boolean
  isDefault?: boolean
  config: NotificationChannelConfig
}

export async function upsertNotificationChannel(
  d1: D1Database,
  input: UpsertChannelInput,
  existingId?: string
): Promise<NotificationChannel> {
  const db = createDb(d1)
  const now = Math.floor(Date.now() / 1000)
  const id = existingId || input.id?.trim() || `ch_${generateRandomToken(6)}`
  const active = input.active !== false ? 1 : 0
  const isDefault = input.isDefault ? 1 : 0
  const configJson = JSON.stringify(input.config ?? {})

  await db
    .insert(notificationChannels)
    .values({
      id,
      name: input.name.trim(),
      type: input.type,
      active,
      isDefault,
      configJson,
      createdAt: now,
    })
    .onConflictDoUpdate({
      target: notificationChannels.id,
      set: {
        name: input.name.trim(),
        type: input.type,
        active,
        isDefault,
        configJson,
      },
    })

  return (await getNotificationChannelById(d1, id))!
}

export async function deleteNotificationChannel(d1: D1Database, id: string): Promise<void> {
  const db = createDb(d1)
  await db.batch([
    db.delete(notificationChannels).where(eq(notificationChannels.id, id)),
    db.delete(monitorNotifications).where(eq(monitorNotifications.channelId, id)),
  ])
}
