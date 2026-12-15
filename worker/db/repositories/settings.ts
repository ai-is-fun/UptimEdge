import type { GlobalSettings, WebDavBackupConfig } from '@shared/types'
import { normalizeWebDavConfig } from '@shared/schemas/settings'
import { createDb } from '../client'
import { settings as settingsTable } from '../schema'
import { chunkArray, normalizeStringList, safeJsonParse } from './utils'

export async function getGlobalSettings(d1: D1Database): Promise<GlobalSettings> {
  const db = createDb(d1)
  const rows = await db.select().from(settingsTable).all()
  const map = new Map(rows.map((r) => [r.key, r.value]))
  const retention = Number(map.get('heartbeatRetentionDays'))

  return {
    timezone: map.get('timezone') || 'UTC',
    heartbeatRetentionDays: Number.isFinite(retention) && retention >= 1 ? retention : 14,
    defaultStatusPageSlug: map.get('defaultStatusPageSlug') || 'default',
    defaultNotificationChannelIds: normalizeStringList(
      safeJsonParse<unknown>(map.get('defaultNotificationChannelIds'), [])
    ).filter(Boolean),
    groupOrder: normalizeStringList(safeJsonParse<unknown>(map.get('groupOrder'), [])),
    pinnedGroups: normalizeStringList(safeJsonParse<unknown>(map.get('pinnedGroups'), [])),
    webdav: normalizeWebDavConfig(safeJsonParse<unknown>(map.get('webdav'), {})),
  }
}

export type SaveSettingsPatch = Partial<Omit<GlobalSettings, 'webdav'>> & {
  webdav?: Partial<WebDavBackupConfig>
}

export async function saveGlobalSettings(
  d1: D1Database,
  patch: SaveSettingsPatch
): Promise<GlobalSettings> {
  const current = await getGlobalSettings(d1)
  const mergedWebdav = patch.webdav
    ? normalizeWebDavConfig(
        {
          ...current.webdav,
          ...patch.webdav,
          lastBackupAt:
            patch.webdav.lastBackupAt !== undefined
              ? patch.webdav.lastBackupAt
              : current.webdav.lastBackupAt,
          lastBackupAttemptAt:
            patch.webdav.lastBackupAttemptAt !== undefined
              ? patch.webdav.lastBackupAttemptAt
              : current.webdav.lastBackupAttemptAt,
          lastBackupStatus:
            patch.webdav.lastBackupStatus !== undefined
              ? patch.webdav.lastBackupStatus
              : current.webdav.lastBackupStatus,
          lastBackupMessage:
            patch.webdav.lastBackupMessage !== undefined
              ? patch.webdav.lastBackupMessage
              : current.webdav.lastBackupMessage,
        },
        current.webdav
      )
    : current.webdav

  const merged: GlobalSettings = {
    timezone: patch.timezone?.trim() || current.timezone,
    heartbeatRetentionDays:
      patch.heartbeatRetentionDays !== undefined
        ? Math.max(1, Math.min(90, Math.round(Number(patch.heartbeatRetentionDays) || 14)))
        : current.heartbeatRetentionDays,
    defaultStatusPageSlug: patch.defaultStatusPageSlug?.trim() || current.defaultStatusPageSlug,
    defaultNotificationChannelIds:
      patch.defaultNotificationChannelIds !== undefined
        ? normalizeStringList(patch.defaultNotificationChannelIds).filter(Boolean)
        : current.defaultNotificationChannelIds,
    groupOrder:
      patch.groupOrder !== undefined ? normalizeStringList(patch.groupOrder) : current.groupOrder,
    pinnedGroups:
      patch.pinnedGroups !== undefined
        ? normalizeStringList(patch.pinnedGroups)
        : current.pinnedGroups,
    webdav: mergedWebdav,
  }

  const pairs: Array<[string, string]> = [
    ['timezone', merged.timezone],
    ['heartbeatRetentionDays', String(merged.heartbeatRetentionDays)],
    ['defaultStatusPageSlug', merged.defaultStatusPageSlug],
    ['defaultNotificationChannelIds', JSON.stringify(merged.defaultNotificationChannelIds)],
    ['groupOrder', JSON.stringify(merged.groupOrder)],
    ['pinnedGroups', JSON.stringify(merged.pinnedGroups)],
    ['webdav', JSON.stringify(merged.webdav)],
  ]

  const statements: D1PreparedStatement[] = pairs.map(([k, v]) =>
    d1
      .prepare(
        'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
      )
      .bind(k, v)
  )

  if (patch.defaultNotificationChannelIds !== undefined) {
    statements.push(d1.prepare('UPDATE notification_channels SET is_default = 0'))
    for (const chunk of chunkArray(merged.defaultNotificationChannelIds, 50)) {
      const placeholders = chunk.map(() => '?').join(', ')
      statements.push(
        d1
          .prepare(`UPDATE notification_channels SET is_default = 1 WHERE id IN (${placeholders})`)
          .bind(...chunk)
      )
    }
  }

  await d1.batch(statements)

  return merged
}

export async function updateWebDavBackupStatus(
  d1: D1Database,
  status: {
    lastBackupAt: number
    lastBackupAttemptAt: number
    lastBackupStatus: 'ok' | 'error'
    lastBackupMessage: string
  }
): Promise<WebDavBackupConfig> {
  const current = await getGlobalSettings(d1)
  const nextWebdav: WebDavBackupConfig = {
    ...current.webdav,
    lastBackupAt: status.lastBackupAt,
    lastBackupAttemptAt: status.lastBackupAttemptAt,
    lastBackupStatus: status.lastBackupStatus,
    lastBackupMessage: status.lastBackupMessage,
  }
  await d1
    .prepare(
      'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
    )
    .bind('webdav', JSON.stringify(nextWebdav))
    .run()
  return nextWebdav
}
