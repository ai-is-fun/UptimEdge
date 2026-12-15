import { clampIntervalSec } from '@shared/interval'
import {
  STATUS,
  type FullBackupPayload,
  type MonitorConfigExtra,
  type MonitorType,
  type NotificationChannelConfig,
} from '@shared/types'
import { generateRandomToken } from '../../auth'
import { listNotificationChannels } from './channels'
import { listMaintenances } from './maintenances'
import { listMonitors } from './monitors'
import { getGlobalSettings, saveGlobalSettings, type SaveSettingsPatch } from './settings'
import { listStatusPages } from './status-pages'
import { chunkArray, normalizeStringList, runD1Batches } from './utils'

const SECRET_TEMPLATE_RE = /\$\{[A-Z0-9_]+\}/

export function redactSecretValue(value: string): string {
  if (!value) return ''
  return SECRET_TEMPLATE_RE.test(value) ? value : ''
}

function redactChannelConfig(config: NotificationChannelConfig): NotificationChannelConfig {
  const out: NotificationChannelConfig = { ...config }
  if (typeof out.botToken === 'string') out.botToken = redactSecretValue(out.botToken)
  if (typeof out.deviceKey === 'string') out.deviceKey = redactSecretValue(out.deviceKey)
  if (typeof out.webhookUrl === 'string') out.webhookUrl = redactSecretValue(out.webhookUrl)
  if (out.headers && typeof out.headers === 'object') {
    const cleanHeaders: Record<string, string> = {}
    for (const [k, v] of Object.entries(out.headers)) {
      cleanHeaders[k] = redactSecretValue(String(v))
    }
    out.headers = cleanHeaders
  }
  return out
}

function redactMonitorConfig(config: MonitorConfigExtra): MonitorConfigExtra {
  const out: MonitorConfigExtra = { ...config }
  if (out.headers && typeof out.headers === 'object') {
    const cleanHeaders: Record<string, string> = {}
    for (const [k, v] of Object.entries(out.headers)) {
      cleanHeaders[k] = redactSecretValue(String(v))
    }
    out.headers = cleanHeaders
  }
  return out
}

export async function exportFullBackup(
  d1: D1Database,
  options: { includeSecrets?: boolean } = {}
): Promise<FullBackupPayload> {
  const includeSecrets = Boolean(options.includeSecrets)
  const [rawSettings, rawMonitors, rawChannels, rawPages, maintenances] = await Promise.all([
    getGlobalSettings(d1),
    listMonitors(d1),
    listNotificationChannels(d1),
    listStatusPages(d1),
    listMaintenances(d1),
  ])

  const settings = includeSecrets
    ? rawSettings
    : {
        ...rawSettings,
        webdav: {
          ...rawSettings.webdav,
          password: redactSecretValue(rawSettings.webdav.password),
        },
      }

  const monitors = includeSecrets
    ? rawMonitors
    : rawMonitors.map((m) => ({
        ...m,
        pushToken: m.pushToken ? '' : null,
        config: redactMonitorConfig(m.config),
      }))

  const notificationChannels = includeSecrets
    ? rawChannels
    : rawChannels.map((ch) => ({
        ...ch,
        config: redactChannelConfig(ch.config),
      }))

  const statusPages = includeSecrets
    ? rawPages
    : rawPages.map((sp) => ({
        ...sp,
        password: redactSecretValue(sp.password),
      }))

  return {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    redacted: !includeSecrets,
    settings,
    monitors,
    notificationChannels,
    statusPages,
    maintenances,
  }
}

export async function importFullBackup(
  d1: D1Database,
  payload: Partial<FullBackupPayload>
): Promise<void> {
  const isRedacted = payload.redacted !== false
  const [existingSettings, existingChannels, existingPages, existingMonitors] = await Promise.all([
    getGlobalSettings(d1),
    listNotificationChannels(d1),
    listStatusPages(d1),
    listMonitors(d1),
  ])

  const existingChannelMap = new Map(existingChannels.map((c) => [c.id, c]))
  const existingPageMap = new Map(existingPages.map((p) => [p.slug, p]))
  const existingMonitorMap = new Map(existingMonitors.map((m) => [m.id, m]))

  if (payload.settings) {
    const patch: SaveSettingsPatch = {
      ...payload.settings,
      webdav: payload.settings.webdav
        ? {
            ...payload.settings.webdav,
            password:
              isRedacted && !payload.settings.webdav.password
                ? existingSettings.webdav.password
                : payload.settings.webdav.password,
          }
        : undefined,
    }
    await saveGlobalSettings(d1, patch)
  }

  const now = Math.floor(Date.now() / 1000)
  const statements: D1PreparedStatement[] = []
  const hasExplicitSettingsDefaults = payload.settings?.defaultNotificationChannelIds !== undefined
  const explicitDefaultList = normalizeStringList(
    payload.settings?.defaultNotificationChannelIds ?? []
  ).filter(Boolean)
  const explicitDefaultSet = new Set(explicitDefaultList)

  if (Array.isArray(payload.notificationChannels)) {
    for (const ch of payload.notificationChannels) {
      if (!ch?.name || !ch?.type) continue
      const id = ch.id?.trim() || `ch_${generateRandomToken(6)}`
      const existing = existingChannelMap.get(id)
      const active = ch.active !== false ? 1 : 0
      const isDefault = hasExplicitSettingsDefaults
        ? explicitDefaultSet.has(id)
          ? 1
          : 0
        : ch.isDefault
          ? 1
          : 0

      let mergedConfig: NotificationChannelConfig = { ...ch.config }
      if (isRedacted && existing) {
        if (!mergedConfig.botToken && existing.config.botToken) {
          mergedConfig.botToken = existing.config.botToken
        }
        if (!mergedConfig.deviceKey && existing.config.deviceKey) {
          mergedConfig.deviceKey = existing.config.deviceKey
        }
        if (!mergedConfig.webhookUrl && existing.config.webhookUrl) {
          mergedConfig.webhookUrl = existing.config.webhookUrl
        }
        if (mergedConfig.headers && existing.config.headers) {
          const restoredHeaders: Record<string, string> = { ...mergedConfig.headers }
          for (const [k, v] of Object.entries(restoredHeaders)) {
            if (!v && existing.config.headers[k]) {
              restoredHeaders[k] = existing.config.headers[k]
            }
          }
          mergedConfig.headers = restoredHeaders
        }
      }

      statements.push(
        d1
          .prepare(
            `INSERT INTO notification_channels (id, name, type, active, is_default, config_json, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET
               name = excluded.name,
               type = excluded.type,
               active = excluded.active,
               is_default = excluded.is_default,
               config_json = excluded.config_json`
          )
          .bind(
            id,
            ch.name.trim(),
            ch.type,
            active,
            isDefault,
            JSON.stringify(mergedConfig),
            ch.createdAt || now
          )
      )
    }

    if (hasExplicitSettingsDefaults) {
      statements.push(d1.prepare('UPDATE notification_channels SET is_default = 0'))
      for (const chunk of chunkArray(explicitDefaultList, 50)) {
        const placeholders = chunk.map(() => '?').join(', ')
        statements.push(
          d1
            .prepare(
              `UPDATE notification_channels SET is_default = 1 WHERE id IN (${placeholders})`
            )
            .bind(...chunk)
        )
      }
    }
  }

  if (Array.isArray(payload.monitors)) {
    let nextSortOrder = existingMonitors.reduce((max, m) => Math.max(max, m.sortOrder), -1) + 1

    for (const mon of payload.monitors) {
      if (!mon?.name || !mon?.type) continue
      const existing = mon.id ? existingMonitorMap.get(mon.id) : undefined
      const id =
        existing?.id ||
        mon.id?.trim() ||
        mon.name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '')
          .slice(0, 40) +
          '-' +
          generateRandomToken(3)

      const type: MonitorType = ['http', 'tcp', 'dns', 'push'].includes(mon.type)
        ? mon.type
        : 'http'
      const pushToken =
        type === 'push'
          ? mon.pushToken?.trim() || existing?.pushToken || generateRandomToken(12)
          : null
      const intervalSec = clampIntervalSec(mon.intervalSec)
      const retryIntervalSec =
        mon.retryIntervalSec === undefined
          ? (existing?.retryIntervalSec ?? null)
          : mon.retryIntervalSec === null
            ? null
            : clampIntervalSec(mon.retryIntervalSec)
      const timeoutMs = Math.max(1000, Math.min(60000, Math.round(Number(mon.timeoutMs) || 10000)))
      const maxRetries = Math.max(0, Math.min(10, Math.round(Number(mon.maxRetries ?? 1))))
      const active = mon.active !== false ? 1 : 0
      const groupName = mon.groupName?.trim() ?? existing?.groupName ?? ''
      const pinned = mon.pinned !== undefined ? (mon.pinned ? 1 : 0) : existing?.pinned ? 1 : 0
      const sortOrder =
        mon.sortOrder !== undefined ? mon.sortOrder : (existing?.sortOrder ?? nextSortOrder++)
      const target = (mon.target ?? '').trim()
      const mergedConfig: MonitorConfigExtra = { ...mon.config }
      if (isRedacted && existing?.config.headers && mergedConfig.headers) {
        const restoredHeaders: Record<string, string> = {}
        for (const [k, v] of Object.entries(mergedConfig.headers)) {
          restoredHeaders[k] = v || existing.config.headers[k] || ''
        }
        mergedConfig.headers = restoredHeaders
      }
      const configJson = JSON.stringify(mergedConfig)

      const requestedChannelIds =
        mon.notificationChannelIds !== undefined
          ? normalizeStringList(mon.notificationChannelIds).filter(Boolean)
          : undefined
      const notificationDisabled =
        mon.notificationDisabled !== undefined
          ? Boolean(mon.notificationDisabled)
          : requestedChannelIds && requestedChannelIds.length > 0
            ? false
            : (existing?.notificationDisabled ?? false)
      const channelIds = notificationDisabled
        ? []
        : requestedChannelIds !== undefined
          ? requestedChannelIds
          : (existing?.notificationChannelIds ?? [])

      if (existing) {
        statements.push(
          d1
            .prepare(
              `UPDATE monitors SET
                name = ?, type = ?, active = ?, group_name = ?, sort_order = ?, pinned = ?,
                interval_sec = ?, retry_interval_sec = ?, timeout_ms = ?, max_retries = ?,
                target = ?, push_token = ?, config_json = ?, notification_disabled = ?, updated_at = ?
               WHERE id = ?`
            )
            .bind(
              mon.name.trim(),
              type,
              active,
              groupName,
              sortOrder,
              pinned,
              intervalSec,
              retryIntervalSec,
              timeoutMs,
              maxRetries,
              target,
              pushToken,
              configJson,
              notificationDisabled ? 1 : 0,
              now,
              id
            )
        )
      } else {
        statements.push(
          d1
            .prepare(
              `INSERT INTO monitors
                (id, name, type, active, group_name, sort_order, pinned, interval_sec, retry_interval_sec,
                 timeout_ms, max_retries, retry_count, current_status, last_checked_at, last_status_change_at,
                 last_push_at, target, push_token, config_json, notification_disabled, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 0, 0, 0, ?, ?, ?, ?, ?, ?)`
            )
            .bind(
              id,
              mon.name.trim(),
              type,
              active,
              groupName,
              sortOrder,
              pinned,
              intervalSec,
              retryIntervalSec,
              timeoutMs,
              maxRetries,
              STATUS.PENDING,
              target,
              pushToken,
              configJson,
              notificationDisabled ? 1 : 0,
              mon.createdAt || now,
              now
            )
        )
      }

      statements.push(d1.prepare('DELETE FROM monitor_notifications WHERE monitor_id = ?').bind(id))
      for (const chId of channelIds) {
        statements.push(
          d1
            .prepare(
              'INSERT OR IGNORE INTO monitor_notifications (monitor_id, channel_id) VALUES (?, ?)'
            )
            .bind(id, chId)
        )
      }
    }
  }

  if (Array.isArray(payload.statusPages)) {
    const hasDefaultInImport = payload.statusPages.some((sp) => Boolean(sp?.isDefault))
    if (hasDefaultInImport) {
      statements.push(d1.prepare('UPDATE status_pages SET is_default = 0'))
    }

    for (const sp of payload.statusPages) {
      if (!sp?.slug || !sp?.title) continue
      const slug = sp.slug
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_-]/g, '-')
      const existing = existingPageMap.get(slug)
      const password =
        isRedacted && !sp.password && existing?.password ? existing.password : (sp.password ?? '')

      statements.push(
        d1
          .prepare(
            `INSERT INTO status_pages
             (slug, title, description, logo_url, favicon_url, custom_footer, published, is_default,
              password, badge_auth_exempt, show_powered_by, links_json, groups_json, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(slug) DO UPDATE SET
               title = excluded.title,
               description = excluded.description,
               logo_url = excluded.logo_url,
               favicon_url = excluded.favicon_url,
               custom_footer = excluded.custom_footer,
               published = excluded.published,
               is_default = excluded.is_default,
               password = excluded.password,
               badge_auth_exempt = excluded.badge_auth_exempt,
               show_powered_by = excluded.show_powered_by,
               links_json = excluded.links_json,
               groups_json = excluded.groups_json,
               updated_at = excluded.updated_at`
          )
          .bind(
            slug,
            sp.title.trim(),
            sp.description ?? '',
            sp.logoUrl ?? '',
            sp.faviconUrl ?? '',
            sp.customFooter ?? '',
            sp.published !== false ? 1 : 0,
            sp.isDefault ? 1 : 0,
            password,
            sp.badgeAuthExempt !== false ? 1 : 0,
            sp.showPoweredBy !== false ? 1 : 0,
            JSON.stringify(sp.links ?? []),
            JSON.stringify(sp.groups ?? []),
            now
          )
      )
    }
  }

  if (Array.isArray(payload.maintenances)) {
    for (const m of payload.maintenances) {
      if (!m?.title || !m?.startAt) continue
      const id = m.id?.trim() || `mnt_${generateRandomToken(6)}`
      statements.push(
        d1
          .prepare(
            `INSERT INTO maintenances (id, title, body, status_page_slug, monitor_ids_json, start_at, end_at, color, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET
               title = excluded.title,
               body = excluded.body,
               status_page_slug = excluded.status_page_slug,
               monitor_ids_json = excluded.monitor_ids_json,
               start_at = excluded.start_at,
               end_at = excluded.end_at,
               color = excluded.color`
          )
          .bind(
            id,
            m.title.trim(),
            (m.body ?? '').trim(),
            m.statusPageSlug?.trim() ?? '',
            JSON.stringify(m.monitorIds ?? []),
            Math.round(m.startAt),
            m.endAt ? Math.round(m.endAt) : null,
            m.color || 'amber',
            m.createdAt || now
          )
      )
    }
  }

  if (statements.length > 0) {
    await runD1Batches(d1, statements)
  }

  if (!hasExplicitSettingsDefaults && Array.isArray(payload.notificationChannels)) {
    const defaultChannels = await d1
      .prepare('SELECT id FROM notification_channels WHERE is_default = 1 ORDER BY created_at ASC')
      .all<{ id: string }>()
    await d1
      .prepare(
        'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
      )
      .bind(
        'defaultNotificationChannelIds',
        JSON.stringify(defaultChannels.results.map((r) => r.id))
      )
      .run()
  }
}
