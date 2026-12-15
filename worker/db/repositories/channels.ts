import { asc, eq } from 'drizzle-orm'
import type {
  NotificationChannel,
  NotificationChannelConfig,
  NotificationChannelType,
} from '@shared/types'
import { generateRandomToken } from '../../auth'
import { createDb } from '../client'
import { notificationChannels, type ChannelDbRow } from '../schema'
import { getGlobalSettings } from './settings'
import { chunkArray, safeJsonParse } from './utils'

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
  const monRow = await d1
    .prepare('SELECT notification_disabled FROM monitors WHERE id = ?')
    .bind(monitorId)
    .first<{ notification_disabled: number }>()

  if (!monRow || monRow.notification_disabled === 1) {
    return []
  }

  const boundLinks = await d1
    .prepare('SELECT channel_id FROM monitor_notifications WHERE monitor_id = ?')
    .bind(monitorId)
    .all<{ channel_id: string }>()

  if (boundLinks.results.length > 0) {
    const { results } = await d1
      .prepare(
        `SELECT nc.id, nc.name, nc.type, nc.active, nc.is_default AS isDefault,
                nc.config_json AS configJson, nc.created_at AS createdAt
         FROM notification_channels nc
         INNER JOIN monitor_notifications mn ON mn.channel_id = nc.id
         WHERE mn.monitor_id = ? AND nc.active = 1
         ORDER BY nc.created_at ASC`
      )
      .bind(monitorId)
      .all<ChannelDbRow>()
    return results.map(mapChannelRow)
  }

  const { defaultNotificationChannelIds } = await getGlobalSettings(d1)
  if (defaultNotificationChannelIds.length === 0) {
    return []
  }

  const channels: ChannelDbRow[] = []
  for (const chunk of chunkArray(defaultNotificationChannelIds, 50)) {
    const placeholders = chunk.map(() => '?').join(', ')
    const { results } = await d1
      .prepare(
        `SELECT id, name, type, active, is_default AS isDefault,
                config_json AS configJson, created_at AS createdAt
         FROM notification_channels
         WHERE id IN (${placeholders}) AND active = 1
         ORDER BY created_at ASC`
      )
      .bind(...chunk)
      .all<ChannelDbRow>()
    channels.push(...results)
  }

  channels.sort((a, b) => a.createdAt - b.createdAt)
  return channels.map(mapChannelRow)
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
  const existing = existingId ? await getNotificationChannelById(d1, existingId) : null
  const id = existingId || input.id?.trim() || `ch_${generateRandomToken(6)}`
  const active = input.active !== false ? 1 : 0
  const isDefault =
    existingId && input.isDefault === undefined
      ? existing?.isDefault
        ? 1
        : 0
      : input.isDefault
        ? 1
        : 0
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

  const settings = await getGlobalSettings(d1)
  const currentDefaults = settings.defaultNotificationChannelIds
  const nextDefaults =
    isDefault === 1
      ? currentDefaults.includes(id)
        ? currentDefaults
        : [...currentDefaults, id]
      : currentDefaults.filter((chId) => chId !== id)

  if (
    nextDefaults.length !== currentDefaults.length ||
    nextDefaults.some((v, idx) => v !== currentDefaults[idx])
  ) {
    await d1
      .prepare(
        'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
      )
      .bind('defaultNotificationChannelIds', JSON.stringify(nextDefaults))
      .run()
  }

  return (await getNotificationChannelById(d1, id))!
}

export async function deleteNotificationChannel(d1: D1Database, id: string): Promise<void> {
  const settings = await getGlobalSettings(d1)
  const nextDefaultIds = settings.defaultNotificationChannelIds.filter((chId) => chId !== id)

  const statements: D1PreparedStatement[] = [
    d1.prepare('DELETE FROM notification_channels WHERE id = ?').bind(id),
    d1.prepare('DELETE FROM monitor_notifications WHERE channel_id = ?').bind(id),
  ]

  if (nextDefaultIds.length !== settings.defaultNotificationChannelIds.length) {
    statements.push(
      d1
        .prepare(
          'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
        )
        .bind('defaultNotificationChannelIds', JSON.stringify(nextDefaultIds))
    )
  }

  await d1.batch(statements)
}
