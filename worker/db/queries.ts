import {
  STATUS,
  type AdminMonitorDetailResponse,
  type AdminMonitorOverviewItem,
  type DailyStatRecord,
  type FullBackupPayload,
  type GlobalSettings,
  type HeartbeatRecord,
  type HomePageMode,
  type MaintenanceRecord,
  type MonitorConfigExtra,
  type MonitorRecord,
  type MonitorStatusCode,
  type MonitorType,
  type NotificationChannel,
  type NotificationChannelConfig,
  type NotificationChannelType,
  type PublicMonitorInfo,
  type StatusPageGroup,
  type StatusPageLink,
  type StatusPageRecord,
  type WebDavBackupConfig,
} from '@shared/types'
import { clampIntervalSec, DEFAULT_INTERVAL_SEC } from '@shared/interval'
import { generateRandomToken } from '../auth'
import { DEFAULT_WEBDAV_CONFIG, sanitizeFilenamePrefix } from '../webdav'

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback
  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

export function utcDayString(unixSec: number): string {
  const d = new Date(unixSec * 1000)
  return d.toISOString().slice(0, 10)
}

// ---------------------------------------------------------------------------
// Global Settings
// ---------------------------------------------------------------------------

function normalizeStringList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const item of raw) {
    if (typeof item !== 'string') continue
    const val = item.trim()
    if (seen.has(val)) continue
    seen.add(val)
    out.push(val)
  }
  return out
}

function normalizeWebDavConfig(
  raw: unknown,
  fallback: WebDavBackupConfig = DEFAULT_WEBDAV_CONFIG
): WebDavBackupConfig {
  const obj =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {}
  const intervalRaw =
    obj.autoBackupIntervalHours !== undefined
      ? Number(obj.autoBackupIntervalHours)
      : fallback.autoBackupIntervalHours
  const autoBackupIntervalHours = Number.isFinite(intervalRaw)
    ? Math.max(0, Math.min(720, Math.round(intervalRaw)))
    : 0
  const maxRaw = obj.maxBackups !== undefined ? Number(obj.maxBackups) : fallback.maxBackups
  const maxBackups = Number.isFinite(maxRaw)
    ? Math.max(0, Math.min(100, Math.round(maxRaw)))
    : 10
  const lastAtRaw =
    obj.lastBackupAt !== undefined ? Number(obj.lastBackupAt) : fallback.lastBackupAt
  const lastBackupAt =
    Number.isFinite(lastAtRaw) && lastAtRaw >= 0 ? Math.round(lastAtRaw) : 0
  const statusRaw = obj.lastBackupStatus
  const lastBackupStatus: WebDavBackupConfig['lastBackupStatus'] =
    statusRaw === 'ok' || statusRaw === 'error' || statusRaw === ''
      ? statusRaw
      : fallback.lastBackupStatus

  return {
    enabled: autoBackupIntervalHours > 0,
    url: typeof obj.url === 'string' ? obj.url.trim() : fallback.url,
    username: typeof obj.username === 'string' ? obj.username.trim() : fallback.username,
    password: typeof obj.password === 'string' ? obj.password : fallback.password,
    filenamePrefix:
      typeof obj.filenamePrefix === 'string' && obj.filenamePrefix.trim()
        ? sanitizeFilenamePrefix(obj.filenamePrefix)
        : fallback.filenamePrefix,
    autoBackupIntervalHours,
    maxBackups,
    lastBackupAt,
    lastBackupStatus,
    lastBackupMessage:
      typeof obj.lastBackupMessage === 'string'
        ? obj.lastBackupMessage
        : fallback.lastBackupMessage,
  }
}

export async function getGlobalSettings(db: D1Database): Promise<GlobalSettings> {
  const { results } = await db.prepare('SELECT key, value FROM settings').all<{
    key: string
    value: string
  }>()
  const map = new Map(results.map((r) => [r.key, r.value]))
  const retention = Number(map.get('heartbeatRetentionDays'))
  const rawHomeMode = map.get('homePageMode')
  const homePageMode: HomePageMode = rawHomeMode === 'status' ? 'status' : 'landing'
  return {
    timezone: map.get('timezone') || 'UTC',
    heartbeatRetentionDays: Number.isFinite(retention) && retention >= 1 ? retention : 14,
    defaultStatusPageSlug: map.get('defaultStatusPageSlug') || 'default',
    homePageMode,
    groupOrder: normalizeStringList(safeJsonParse<unknown>(map.get('groupOrder'), [])),
    pinnedGroups: normalizeStringList(safeJsonParse<unknown>(map.get('pinnedGroups'), [])),
    webdav: normalizeWebDavConfig(safeJsonParse<unknown>(map.get('webdav'), {})),
  }
}

export async function saveGlobalSettings(
  db: D1Database,
  settings: Partial<Omit<GlobalSettings, 'webdav'>> & {
    webdav?: Partial<WebDavBackupConfig>
  }
): Promise<GlobalSettings> {
  const current = await getGlobalSettings(db)
  const mergedWebdav = settings.webdav
    ? normalizeWebDavConfig(
        {
          ...current.webdav,
          ...settings.webdav,
          lastBackupAt:
            settings.webdav.lastBackupAt !== undefined
              ? settings.webdav.lastBackupAt
              : current.webdav.lastBackupAt,
          lastBackupStatus:
            settings.webdav.lastBackupStatus !== undefined
              ? settings.webdav.lastBackupStatus
              : current.webdav.lastBackupStatus,
          lastBackupMessage:
            settings.webdav.lastBackupMessage !== undefined
              ? settings.webdav.lastBackupMessage
              : current.webdav.lastBackupMessage,
        },
        current.webdav
      )
    : current.webdav

  const merged: GlobalSettings = {
    timezone: settings.timezone?.trim() || current.timezone,
    heartbeatRetentionDays:
      settings.heartbeatRetentionDays !== undefined
        ? Math.max(1, Math.min(90, Math.round(Number(settings.heartbeatRetentionDays) || 14)))
        : current.heartbeatRetentionDays,
    defaultStatusPageSlug: settings.defaultStatusPageSlug?.trim() || current.defaultStatusPageSlug,
    homePageMode:
      settings.homePageMode === 'landing' || settings.homePageMode === 'status'
        ? settings.homePageMode
        : current.homePageMode,
    groupOrder:
      settings.groupOrder !== undefined
        ? normalizeStringList(settings.groupOrder)
        : current.groupOrder,
    pinnedGroups:
      settings.pinnedGroups !== undefined
        ? normalizeStringList(settings.pinnedGroups)
        : current.pinnedGroups,
    webdav: mergedWebdav,
  }

  await db.batch([
    db
      .prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
      .bind('timezone', merged.timezone),
    db
      .prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
      .bind('heartbeatRetentionDays', String(merged.heartbeatRetentionDays)),
    db
      .prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
      .bind('defaultStatusPageSlug', merged.defaultStatusPageSlug),
    db
      .prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
      .bind('homePageMode', merged.homePageMode),
    db
      .prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
      .bind('groupOrder', JSON.stringify(merged.groupOrder)),
    db
      .prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
      .bind('pinnedGroups', JSON.stringify(merged.pinnedGroups)),
    db
      .prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
      .bind('webdav', JSON.stringify(merged.webdav)),
  ])

  return merged
}

export async function updateWebDavBackupStatus(
  db: D1Database,
  status: {
    lastBackupAt: number
    lastBackupStatus: 'ok' | 'error'
    lastBackupMessage: string
  }
): Promise<WebDavBackupConfig> {
  const current = await getGlobalSettings(db)
  const nextWebdav: WebDavBackupConfig = {
    ...current.webdav,
    lastBackupAt: status.lastBackupAt,
    lastBackupStatus: status.lastBackupStatus,
    lastBackupMessage: status.lastBackupMessage,
  }
  await db
    .prepare(
      'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
    )
    .bind('webdav', JSON.stringify(nextWebdav))
    .run()
  return nextWebdav
}

// ---------------------------------------------------------------------------
// Monitors
// ---------------------------------------------------------------------------

type MonitorRow = {
  id: string
  name: string
  type: string
  active: number
  group_name: string
  sort_order: number
  pinned?: number
  interval_sec: number
  timeout_ms: number
  max_retries: number
  retry_count: number
  current_status: number
  last_checked_at: number
  last_status_change_at: number
  target: string
  push_token: string | null
  config_json: string
  created_at: number
  updated_at: number
}

function mapMonitorRow(row: MonitorRow, channelIds: string[]): MonitorRecord {
  return {
    id: row.id,
    name: row.name,
    type: (row.type as MonitorType) || 'http',
    active: row.active === 1,
    groupName: row.group_name || '',
    sortOrder: row.sort_order ?? 0,
    pinned: row.pinned === 1,
    intervalSec: row.interval_sec || DEFAULT_INTERVAL_SEC,
    timeoutMs: row.timeout_ms || 10000,
    maxRetries: row.max_retries ?? 1,
    retryCount: row.retry_count ?? 0,
    currentStatus: (row.current_status ?? STATUS.PENDING) as MonitorStatusCode,
    lastCheckedAt: row.last_checked_at ?? 0,
    lastStatusChangeAt: row.last_status_change_at ?? 0,
    target: row.target || '',
    pushToken: row.push_token ?? null,
    config: safeJsonParse<MonitorConfigExtra>(row.config_json, {}),
    notificationChannelIds: channelIds,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export async function listMonitors(db: D1Database): Promise<MonitorRecord[]> {
  const [monRes, linkRes] = await Promise.all([
    db
      .prepare('SELECT * FROM monitors ORDER BY pinned DESC, sort_order ASC, created_at ASC')
      .all<MonitorRow>(),
    db
      .prepare('SELECT monitor_id, channel_id FROM monitor_notifications')
      .all<{ monitor_id: string; channel_id: string }>(),
  ])

  const channelMap = new Map<string, string[]>()
  for (const row of linkRes.results) {
    const arr = channelMap.get(row.monitor_id) ?? []
    arr.push(row.channel_id)
    channelMap.set(row.monitor_id, arr)
  }

  return monRes.results.map((row) => mapMonitorRow(row, channelMap.get(row.id) ?? []))
}

export async function getMonitorById(db: D1Database, id: string): Promise<MonitorRecord | null> {
  const row = await db.prepare('SELECT * FROM monitors WHERE id = ?').bind(id).first<MonitorRow>()
  if (!row) return null
  const { results } = await db
    .prepare('SELECT channel_id FROM monitor_notifications WHERE monitor_id = ?')
    .bind(id)
    .all<{ channel_id: string }>()
  return mapMonitorRow(
    row,
    results.map((r) => r.channel_id)
  )
}

export async function getMonitorByPushToken(
  db: D1Database,
  token: string
): Promise<MonitorRecord | null> {
  const row = await db
    .prepare('SELECT * FROM monitors WHERE push_token = ? AND type = ?')
    .bind(token, 'push')
    .first<MonitorRow>()
  if (!row) return null
  const { results } = await db
    .prepare('SELECT channel_id FROM monitor_notifications WHERE monitor_id = ?')
    .bind(row.id)
    .all<{ channel_id: string }>()
  return mapMonitorRow(
    row,
    results.map((r) => r.channel_id)
  )
}

export type UpsertMonitorInput = {
  id?: string
  name: string
  type: MonitorType
  active?: boolean
  groupName?: string
  sortOrder?: number
  pinned?: boolean
  intervalSec?: number
  timeoutMs?: number
  maxRetries?: number
  target?: string
  pushToken?: string | null
  config?: MonitorConfigExtra
  notificationChannelIds?: string[]
}

export async function upsertMonitor(
  db: D1Database,
  input: UpsertMonitorInput,
  existingId?: string
): Promise<MonitorRecord> {
  const now = Math.floor(Date.now() / 1000)
  const existing = existingId ? await getMonitorById(db, existingId) : null

  const id =
    existing?.id ||
    input.id?.trim() ||
    input.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40) +
      '-' +
      generateRandomToken(3)

  const type: MonitorType = ['http', 'tcp', 'dns', 'push'].includes(input.type)
    ? input.type
    : 'http'
  const pushToken =
    type === 'push'
      ? input.pushToken?.trim() || existing?.pushToken || generateRandomToken(12)
      : null

  const intervalSec = clampIntervalSec(input.intervalSec)
  const timeoutMs = Math.max(1000, Math.min(60000, Math.round(Number(input.timeoutMs) || 10000)))
  const maxRetries = Math.max(0, Math.min(10, Math.round(Number(input.maxRetries ?? 1))))
  const active = input.active !== false ? 1 : 0
  const groupName = input.groupName?.trim() ?? existing?.groupName ?? ''
  const pinned =
    input.pinned !== undefined ? (input.pinned ? 1 : 0) : existing?.pinned ? 1 : 0

  let sortOrder: number
  if (input.sortOrder !== undefined) {
    sortOrder = input.sortOrder
  } else if (existing) {
    sortOrder = existing.sortOrder
  } else {
    const maxRow = await db
      .prepare('SELECT COALESCE(MAX(sort_order), -1) + 1 AS next_order FROM monitors')
      .first<{ next_order: number }>()
    sortOrder = maxRow?.next_order ?? 0
  }

  const target = (input.target ?? '').trim()
  const configJson = JSON.stringify(input.config ?? {})

  let channelIds = input.notificationChannelIds
  if (channelIds === undefined) {
    if (existing) {
      channelIds = existing.notificationChannelIds
    } else {
      // Auto-attach default notification channels for brand-new monitors
      const defaults = await db
        .prepare('SELECT id FROM notification_channels WHERE is_default = 1')
        .all<{ id: string }>()
      channelIds = defaults.results.map((r) => r.id)
    }
  }

  const statements: D1PreparedStatement[] = []
  if (existing) {
    statements.push(
      db
        .prepare(
          `UPDATE monitors SET
            name = ?, type = ?, active = ?, group_name = ?, sort_order = ?, pinned = ?,
            interval_sec = ?, timeout_ms = ?, max_retries = ?, target = ?,
            push_token = ?, config_json = ?, updated_at = ?
           WHERE id = ?`
        )
        .bind(
          input.name.trim(),
          type,
          active,
          groupName,
          sortOrder,
          pinned,
          intervalSec,
          timeoutMs,
          maxRetries,
          target,
          pushToken,
          configJson,
          now,
          id
        )
    )
  } else {
    statements.push(
      db
        .prepare(
          `INSERT INTO monitors
            (id, name, type, active, group_name, sort_order, pinned, interval_sec, timeout_ms, max_retries,
             retry_count, current_status, last_checked_at, last_status_change_at, target, push_token,
             config_json, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 0, 0, ?, ?, ?, ?, ?)`
        )
        .bind(
          id,
          input.name.trim(),
          type,
          active,
          groupName,
          sortOrder,
          pinned,
          intervalSec,
          timeoutMs,
          maxRetries,
          STATUS.PENDING,
          target,
          pushToken,
          configJson,
          now,
          now
        )
    )
  }

  statements.push(db.prepare('DELETE FROM monitor_notifications WHERE monitor_id = ?').bind(id))
  for (const chId of channelIds) {
    statements.push(
      db
        .prepare('INSERT OR IGNORE INTO monitor_notifications (monitor_id, channel_id) VALUES (?, ?)')
        .bind(id, chId)
    )
  }

  await db.batch(statements)
  return (await getMonitorById(db, id))!
}

export async function deleteMonitor(db: D1Database, id: string): Promise<void> {
  await db.batch([
    db.prepare('DELETE FROM monitors WHERE id = ?').bind(id),
    db.prepare('DELETE FROM heartbeats WHERE monitor_id = ?').bind(id),
    db.prepare('DELETE FROM daily_stats WHERE monitor_id = ?').bind(id),
    db.prepare('DELETE FROM monitor_notifications WHERE monitor_id = ?').bind(id),
  ])
}

export async function toggleMonitorActive(
  db: D1Database,
  id: string,
  active: boolean
): Promise<MonitorRecord | null> {
  const now = Math.floor(Date.now() / 1000)
  await db
    .prepare('UPDATE monitors SET active = ?, updated_at = ? WHERE id = ?')
    .bind(active ? 1 : 0, now, id)
    .run()
  return getMonitorById(db, id)
}

export async function reorderMonitors(
  db: D1Database,
  items: Array<{ id: string; sortOrder: number; pinned?: boolean }>
): Promise<void> {
  if (items.length === 0) return
  const now = Math.floor(Date.now() / 1000)
  const statements = items.map((item) =>
    item.pinned !== undefined
      ? db
          .prepare('UPDATE monitors SET sort_order = ?, pinned = ?, updated_at = ? WHERE id = ?')
          .bind(Math.round(item.sortOrder), item.pinned ? 1 : 0, now, item.id)
      : db
          .prepare('UPDATE monitors SET sort_order = ?, updated_at = ? WHERE id = ?')
          .bind(Math.round(item.sortOrder), now, item.id)
  )
  await db.batch(statements)
}

export async function toggleMonitorPinned(
  db: D1Database,
  id: string,
  pinned: boolean
): Promise<MonitorRecord | null> {
  const current = await getMonitorById(db, id)
  if (!current) return null

  const { results } = await db
    .prepare(
      'SELECT id, pinned FROM monitors WHERE group_name = ? ORDER BY pinned DESC, sort_order ASC, created_at ASC'
    )
    .bind(current.groupName)
    .all<{ id: string; pinned: number }>()

  const otherPinned = results.filter((r) => r.id !== id && r.pinned === 1)
  const otherUnpinned = results.filter((r) => r.id !== id && r.pinned !== 1)

  const ordered: Array<{ id: string; pinned: number }> = pinned
    ? [
        { id, pinned: 1 },
        ...otherPinned.map((r) => ({ id: r.id, pinned: 1 })),
        ...otherUnpinned.map((r) => ({ id: r.id, pinned: 0 })),
      ]
    : [
        ...otherPinned.map((r) => ({ id: r.id, pinned: 1 })),
        { id, pinned: 0 },
        ...otherUnpinned.map((r) => ({ id: r.id, pinned: 0 })),
      ]

  const now = Math.floor(Date.now() / 1000)
  await db.batch(
    ordered.map((item, idx) =>
      db
        .prepare('UPDATE monitors SET pinned = ?, sort_order = ?, updated_at = ? WHERE id = ?')
        .bind(item.pinned, idx, now, item.id)
    )
  )

  return getMonitorById(db, id)
}

export async function clearMonitorHeartbeats(db: D1Database, monitorId?: string): Promise<void> {
  if (monitorId) {
    await db.batch([
      db.prepare('DELETE FROM heartbeats WHERE monitor_id = ?').bind(monitorId),
      db.prepare('DELETE FROM daily_stats WHERE monitor_id = ?').bind(monitorId),
      db
        .prepare(
          'UPDATE monitors SET current_status = ?, retry_count = 0, last_checked_at = 0 WHERE id = ?'
        )
        .bind(STATUS.PENDING, monitorId),
    ])
  } else {
    await db.batch([
      db.prepare('DELETE FROM heartbeats'),
      db.prepare('DELETE FROM daily_stats'),
      db
        .prepare('UPDATE monitors SET current_status = ?, retry_count = 0, last_checked_at = 0')
        .bind(STATUS.PENDING),
    ])
  }
}

// ---------------------------------------------------------------------------
// Heartbeats & Daily Stats Recording
// ---------------------------------------------------------------------------

export async function recordCheckOutcome(
  db: D1Database,
  params: {
    monitorId: string
    heartbeatStatus: MonitorStatusCode
    nextMonitorStatus: MonitorStatusCode
    nextRetryCount: number
    important: boolean
    ping: number
    msg: string
    location: string
    checkedAt: number
    duration: number
    statusChanged: boolean
    countInStats: boolean
  }
): Promise<void> {
  const day = utcDayString(params.checkedAt)
  const safePing = Math.max(0, Math.round(params.ping))
  const isUpCheck = params.heartbeatStatus === STATUS.UP ? 1 : 0
  const isDownCheck = params.heartbeatStatus === STATUS.DOWN ? 1 : 0
  const pingCount = safePing > 0 && params.heartbeatStatus === STATUS.UP ? 1 : 0
  const pingVal = pingCount ? safePing : 0

  const statements: D1PreparedStatement[] = [
    db
      .prepare(
        `INSERT INTO heartbeats (monitor_id, status, ping, msg, location, important, duration, checked_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        params.monitorId,
        params.heartbeatStatus,
        safePing,
        params.msg.slice(0, 400),
        params.location.slice(0, 64),
        params.important ? 1 : 0,
        Math.max(0, params.duration),
        params.checkedAt
      ),
    db
      .prepare(
        `UPDATE monitors SET
          current_status = ?,
          retry_count = ?,
          last_checked_at = ?,
          last_status_change_at = CASE WHEN ? = 1 THEN ? ELSE last_status_change_at END
         WHERE id = ?`
      )
      .bind(
        params.nextMonitorStatus,
        params.nextRetryCount,
        params.checkedAt,
        params.statusChanged ? 1 : 0,
        params.checkedAt,
        params.monitorId
      ),
  ]

  if (params.countInStats) {
    statements.push(
      db
        .prepare(
          `INSERT INTO daily_stats (monitor_id, day, total_checks, up_checks, down_checks, ping_sum, ping_count, ping_min, ping_max)
           VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(monitor_id, day) DO UPDATE SET
             total_checks = total_checks + 1,
             up_checks = up_checks + excluded.up_checks,
             down_checks = down_checks + excluded.down_checks,
             ping_sum = ping_sum + excluded.ping_sum,
             ping_count = ping_count + excluded.ping_count,
             ping_min = CASE
               WHEN excluded.ping_count = 0 THEN ping_min
               WHEN ping_min = 0 THEN excluded.ping_min
               ELSE MIN(ping_min, excluded.ping_min)
             END,
             ping_max = MAX(ping_max, excluded.ping_max)`
        )
        .bind(
          params.monitorId,
          day,
          isUpCheck,
          isDownCheck,
          pingVal,
          pingCount,
          pingVal,
          pingVal
        )
    )
  }

  await db.batch(statements)
}

export async function pruneOldData(db: D1Database, retentionDays: number): Promise<void> {
  const now = Math.floor(Date.now() / 1000)
  const hbCutoff = now - retentionDays * 86400
  const dailyCutoff = utcDayString(now - 365 * 86400)
  await db.batch([
    db.prepare('DELETE FROM heartbeats WHERE checked_at < ? AND important = 0').bind(hbCutoff),
    db
      .prepare('DELETE FROM heartbeats WHERE checked_at < ? AND important = 1')
      .bind(now - 90 * 86400),
    db.prepare('DELETE FROM daily_stats WHERE day < ?').bind(dailyCutoff),
  ])
}

// ---------------------------------------------------------------------------
// Stats & Read Projections
// ---------------------------------------------------------------------------

type HeartbeatRow = {
  id: number
  monitor_id: string
  status: number
  ping: number
  msg: string
  location: string
  important: number
  duration: number
  checked_at: number
}

type DailyStatRow = {
  monitor_id: string
  day: string
  total_checks: number
  up_checks: number
  down_checks: number
  ping_sum: number
  ping_count: number
  ping_min: number
  ping_max: number
}

function mapHeartbeat(row: HeartbeatRow): HeartbeatRecord {
  return {
    id: row.id,
    monitorId: row.monitor_id,
    status: row.status as MonitorStatusCode,
    ping: row.ping,
    msg: row.msg,
    location: row.location,
    important: row.important === 1,
    duration: row.duration,
    checkedAt: row.checked_at,
  }
}

function mapDailyStat(row: DailyStatRow): DailyStatRecord {
  return {
    monitorId: row.monitor_id,
    day: row.day,
    totalChecks: row.total_checks,
    upChecks: row.up_checks,
    downChecks: row.down_checks,
    pingSum: row.ping_sum,
    pingCount: row.ping_count,
    pingMin: row.ping_min,
    pingMax: row.ping_max,
  }
}

function calcDailyUptime(stats: DailyStatRecord[], days: number, nowSec: number): number | null {
  const cutoff = utcDayString(nowSec - (days - 1) * 86400)
  let total = 0
  let up = 0
  for (const s of stats) {
    if (s.day >= cutoff) {
      total += s.totalChecks
      up += s.upChecks
    }
  }
  if (total === 0) return null
  return Number(((up / total) * 100).toFixed(2))
}

export async function getMonitorOverviewBundle(
  db: D1Database,
  monitors: MonitorRecord[],
  recentLimit = 45
): Promise<{
  adminItems: AdminMonitorOverviewItem[]
  publicMap: Map<string, PublicMonitorInfo>
}> {
  if (monitors.length === 0) {
    return { adminItems: [], publicMap: new Map() }
  }

  const now = Math.floor(Date.now() / 1000)
  const cutoff24h = now - 86400
  const cutoff90d = utcDayString(now - 89 * 86400)

  // Query 24h aggregate + 90-day daily_stats + recent heartbeats using window function
  const [agg24hRes, dailyRes, recentHbRes] = await Promise.all([
    db
      .prepare(
        `SELECT monitor_id,
                COUNT(*) AS total,
                SUM(CASE WHEN status = 1 THEN 1 ELSE 0 END) AS up_count,
                AVG(CASE WHEN status = 1 AND ping > 0 THEN ping END) AS avg_ping
         FROM heartbeats
         WHERE checked_at >= ? AND status IN (0, 1)
         GROUP BY monitor_id`
      )
      .bind(cutoff24h)
      .all<{ monitor_id: string; total: number; up_count: number; avg_ping: number | null }>(),
    db
      .prepare('SELECT * FROM daily_stats WHERE day >= ? ORDER BY day ASC')
      .bind(cutoff90d)
      .all<DailyStatRow>(),
    db
      .prepare(
        `SELECT id, monitor_id, status, ping, msg, location, important, duration, checked_at
         FROM (
           SELECT *, ROW_NUMBER() OVER (PARTITION BY monitor_id ORDER BY checked_at DESC, id DESC) AS rn
           FROM heartbeats
         )
         WHERE rn <= ?
         ORDER BY checked_at ASC, id ASC`
      )
      .bind(recentLimit)
      .all<HeartbeatRow>(),
  ])

  const agg24Map = new Map(agg24hRes.results.map((r) => [r.monitor_id, r]))
  const dailyMap = new Map<string, DailyStatRecord[]>()
  for (const row of dailyRes.results) {
    const arr = dailyMap.get(row.monitor_id) ?? []
    arr.push(mapDailyStat(row))
    dailyMap.set(row.monitor_id, arr)
  }

  const hbMap = new Map<string, HeartbeatRecord[]>()
  for (const row of recentHbRes.results) {
    const arr = hbMap.get(row.monitor_id) ?? []
    arr.push(mapHeartbeat(row))
    hbMap.set(row.monitor_id, arr)
  }

  const adminItems: AdminMonitorOverviewItem[] = []
  const publicMap = new Map<string, PublicMonitorInfo>()

  for (const mon of monitors) {
    const agg24 = agg24Map.get(mon.id)
    const daily = dailyMap.get(mon.id) ?? []
    const hbs = hbMap.get(mon.id) ?? []
    const latest = hbs.length > 0 ? hbs[hbs.length - 1] : null

    const uptime24h =
      agg24 && agg24.total > 0 ? Number(((agg24.up_count / agg24.total) * 100).toFixed(2)) : null
    const uptime30d = calcDailyUptime(daily, 30, now)
    const uptime90d = calcDailyUptime(daily, 90, now)
    const avgPing24h =
      agg24 && agg24.avg_ping !== null ? Math.round(agg24.avg_ping) : null
    const latestPing = latest ? latest.ping : null
    const latestLocation = latest?.location ?? ''

    adminItems.push({
      ...mon,
      uptime24h,
      uptime30d,
      uptime90d,
      avgPing24h,
      latestPing,
      latestLocation,
      recentHeartbeats: hbs,
    })

    publicMap.set(mon.id, {
      id: mon.id,
      name: mon.name,
      type: mon.type,
      groupName: mon.groupName,
      pinned: mon.pinned,
      intervalSec: mon.intervalSec,
      currentStatus: mon.currentStatus,
      lastCheckedAt: mon.lastCheckedAt,
      description: mon.config.description,
      url: mon.config.url,
      hideLatencyChart: mon.config.hideLatencyChart,
      uptime24h,
      uptime30d,
      uptime90d,
      avgPing24h,
      latestPing,
      latestLocation,
      heartbeats: hbs,
      dailyStats: daily,
    })
  }

  return { adminItems, publicMap }
}

export async function getAdminMonitorDetail(
  db: D1Database,
  monitorId: string
): Promise<AdminMonitorDetailResponse | null> {
  const monitor = await getMonitorById(db, monitorId)
  if (!monitor) return null

  const now = Math.floor(Date.now() / 1000)
  const cutoff24h = now - 86400
  const cutoff90d = utcDayString(now - 89 * 86400)

  const [agg24, hbRes, eventsRes, dailyRes] = await Promise.all([
    db
      .prepare(
        `SELECT COUNT(*) AS total,
                SUM(CASE WHEN status = 1 THEN 1 ELSE 0 END) AS up_count,
                AVG(CASE WHEN status = 1 AND ping > 0 THEN ping END) AS avg_ping
         FROM heartbeats
         WHERE monitor_id = ? AND checked_at >= ? AND status IN (0, 1)`
      )
      .bind(monitorId, cutoff24h)
      .first<{ total: number; up_count: number; avg_ping: number | null }>(),
    db
      .prepare(
        `SELECT * FROM heartbeats
         WHERE monitor_id = ?
         ORDER BY checked_at DESC, id DESC
         LIMIT 120`
      )
      .bind(monitorId)
      .all<HeartbeatRow>(),
    db
      .prepare(
        `SELECT * FROM heartbeats
         WHERE monitor_id = ? AND important = 1
         ORDER BY checked_at DESC, id DESC
         LIMIT 40`
      )
      .bind(monitorId)
      .all<HeartbeatRow>(),
    db
      .prepare('SELECT * FROM daily_stats WHERE monitor_id = ? AND day >= ? ORDER BY day ASC')
      .bind(monitorId, cutoff90d)
      .all<DailyStatRow>(),
  ])

  const heartbeats = hbRes.results.map(mapHeartbeat).reverse()
  const importantEvents = eventsRes.results.map(mapHeartbeat)
  const dailyStats = dailyRes.results.map(mapDailyStat)
  const latest = heartbeats.length > 0 ? heartbeats[heartbeats.length - 1] : null

  return {
    monitor,
    uptime24h:
      agg24 && agg24.total > 0 ? Number(((agg24.up_count / agg24.total) * 100).toFixed(2)) : null,
    uptime7d: calcDailyUptime(dailyStats, 7, now),
    uptime30d: calcDailyUptime(dailyStats, 30, now),
    uptime90d: calcDailyUptime(dailyStats, 90, now),
    avgPing24h: agg24 && agg24.avg_ping !== null ? Math.round(agg24.avg_ping) : null,
    latestPing: latest ? latest.ping : null,
    latestLocation: latest?.location ?? '',
    heartbeats,
    importantEvents,
    dailyStats,
  }
}

// ---------------------------------------------------------------------------
// Notification Channels
// ---------------------------------------------------------------------------

type ChannelRow = {
  id: string
  name: string
  type: string
  active: number
  is_default: number
  config_json: string
  created_at: number
}

function mapChannelRow(row: ChannelRow): NotificationChannel {
  return {
    id: row.id,
    name: row.name,
    type: row.type as NotificationChannelType,
    active: row.active === 1,
    isDefault: row.is_default === 1,
    config: safeJsonParse<NotificationChannelConfig>(row.config_json, {}),
    createdAt: row.created_at,
  }
}

export async function listNotificationChannels(db: D1Database): Promise<NotificationChannel[]> {
  const { results } = await db
    .prepare('SELECT * FROM notification_channels ORDER BY created_at ASC')
    .all<ChannelRow>()
  return results.map(mapChannelRow)
}

export async function getChannelsForMonitor(
  db: D1Database,
  monitorId: string
): Promise<NotificationChannel[]> {
  const { results } = await db
    .prepare(
      `SELECT nc.* FROM notification_channels nc
       INNER JOIN monitor_notifications mn ON mn.channel_id = nc.id
       WHERE mn.monitor_id = ? AND nc.active = 1`
    )
    .bind(monitorId)
    .all<ChannelRow>()
  return results.map(mapChannelRow)
}

export async function upsertNotificationChannel(
  db: D1Database,
  input: {
    id?: string
    name: string
    type: NotificationChannelType
    active?: boolean
    isDefault?: boolean
    config: NotificationChannelConfig
  },
  existingId?: string
): Promise<NotificationChannel> {
  const now = Math.floor(Date.now() / 1000)
  const id = existingId || input.id?.trim() || `ch_${generateRandomToken(6)}`
  const active = input.active !== false ? 1 : 0
  const isDefault = input.isDefault ? 1 : 0
  const configJson = JSON.stringify(input.config ?? {})

  await db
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
    .bind(id, input.name.trim(), input.type, active, isDefault, configJson, now)
    .run()

  const row = await db
    .prepare('SELECT * FROM notification_channels WHERE id = ?')
    .bind(id)
    .first<ChannelRow>()
  return mapChannelRow(row!)
}

export async function deleteNotificationChannel(db: D1Database, id: string): Promise<void> {
  await db.batch([
    db.prepare('DELETE FROM notification_channels WHERE id = ?').bind(id),
    db.prepare('DELETE FROM monitor_notifications WHERE channel_id = ?').bind(id),
  ])
}

// ---------------------------------------------------------------------------
// Status Pages
// ---------------------------------------------------------------------------

type StatusPageRow = {
  slug: string
  title: string
  description: string
  logo_url: string
  favicon_url: string
  custom_footer: string
  published: number
  is_default: number
  password: string
  badge_auth_exempt: number
  show_powered_by: number
  links_json: string
  groups_json: string
  updated_at: number
}

function mapStatusPage(row: StatusPageRow): StatusPageRecord {
  return {
    slug: row.slug,
    title: row.title,
    description: row.description || '',
    logoUrl: row.logo_url || '',
    faviconUrl: row.favicon_url || '',
    customFooter: row.custom_footer || '',
    published: row.published === 1,
    isDefault: row.is_default === 1,
    password: row.password || '',
    badgeAuthExempt: row.badge_auth_exempt !== 0,
    showPoweredBy: row.show_powered_by !== 0,
    links: safeJsonParse<StatusPageLink[]>(row.links_json, []),
    groups: safeJsonParse<StatusPageGroup[]>(row.groups_json, []),
    updatedAt: row.updated_at,
  }
}

export async function listStatusPages(db: D1Database): Promise<StatusPageRecord[]> {
  const { results } = await db
    .prepare('SELECT * FROM status_pages ORDER BY is_default DESC, slug ASC')
    .all<StatusPageRow>()
  return results.map(mapStatusPage)
}

export async function getStatusPageBySlug(
  db: D1Database,
  slug: string
): Promise<StatusPageRecord | null> {
  const row = await db
    .prepare('SELECT * FROM status_pages WHERE slug = ?')
    .bind(slug)
    .first<StatusPageRow>()
  return row ? mapStatusPage(row) : null
}

export async function getDefaultStatusPage(db: D1Database): Promise<StatusPageRecord | null> {
  const row = await db
    .prepare('SELECT * FROM status_pages ORDER BY is_default DESC, slug ASC LIMIT 1')
    .first<StatusPageRow>()
  return row ? mapStatusPage(row) : null
}

export async function upsertStatusPage(
  db: D1Database,
  input: Partial<StatusPageRecord> & { slug: string; title: string }
): Promise<StatusPageRecord> {
  const now = Math.floor(Date.now() / 1000)
  const slug = input.slug
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '-')

  const statements: D1PreparedStatement[] = []
  if (input.isDefault) {
    statements.push(db.prepare('UPDATE status_pages SET is_default = 0'))
  }

  statements.push(
    db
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
        input.title.trim(),
        input.description ?? '',
        input.logoUrl ?? '',
        input.faviconUrl ?? '',
        input.customFooter ?? '',
        input.published !== false ? 1 : 0,
        input.isDefault ? 1 : 0,
        input.password ?? '',
        input.badgeAuthExempt !== false ? 1 : 0,
        input.showPoweredBy !== false ? 1 : 0,
        JSON.stringify(input.links ?? []),
        JSON.stringify(input.groups ?? []),
        now
      )
  )

  await db.batch(statements)
  return (await getStatusPageBySlug(db, slug))!
}

export async function deleteStatusPage(db: D1Database, slug: string): Promise<void> {
  await db.prepare('DELETE FROM status_pages WHERE slug = ?').bind(slug).run()
}

// ---------------------------------------------------------------------------
// Maintenances
// ---------------------------------------------------------------------------

type MaintenanceRow = {
  id: string
  title: string
  body: string
  status_page_slug: string
  monitor_ids_json: string
  start_at: number
  end_at: number | null
  color: string
  created_at: number
}

function mapMaintenance(row: MaintenanceRow): MaintenanceRecord {
  return {
    id: row.id,
    title: row.title,
    body: row.body,
    statusPageSlug: row.status_page_slug || '',
    monitorIds: safeJsonParse<string[]>(row.monitor_ids_json, []),
    startAt: row.start_at,
    endAt: row.end_at ?? null,
    color: (row.color as MaintenanceRecord['color']) || 'amber',
    createdAt: row.created_at,
  }
}

export async function listMaintenances(
  db: D1Database,
  statusPageSlug?: string
): Promise<MaintenanceRecord[]> {
  const { results } = statusPageSlug
    ? await db
        .prepare(
          `SELECT * FROM maintenances
           WHERE status_page_slug = '' OR status_page_slug = ?
           ORDER BY start_at DESC`
        )
        .bind(statusPageSlug)
        .all<MaintenanceRow>()
    : await db.prepare('SELECT * FROM maintenances ORDER BY start_at DESC').all<MaintenanceRow>()
  return results.map(mapMaintenance)
}

export async function getActiveMaintenanceMonitorIds(
  db: D1Database,
  nowSec: number
): Promise<Set<string>> {
  const { results } = await db
    .prepare(
      `SELECT monitor_ids_json FROM maintenances
       WHERE start_at <= ? AND (end_at IS NULL OR end_at >= ?)`
    )
    .bind(nowSec, nowSec)
    .all<{ monitor_ids_json: string }>()

  const set = new Set<string>()
  for (const row of results) {
    for (const id of safeJsonParse<string[]>(row.monitor_ids_json, [])) {
      set.add(id)
    }
  }
  return set
}

export async function upsertMaintenance(
  db: D1Database,
  input: {
    id?: string
    title: string
    body: string
    statusPageSlug?: string
    monitorIds?: string[]
    startAt: number
    endAt?: number | null
    color?: MaintenanceRecord['color']
  },
  existingId?: string
): Promise<MaintenanceRecord> {
  const now = Math.floor(Date.now() / 1000)
  const id = existingId || input.id?.trim() || `mnt_${generateRandomToken(6)}`

  await db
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
      input.title.trim(),
      input.body.trim(),
      input.statusPageSlug?.trim() ?? '',
      JSON.stringify(input.monitorIds ?? []),
      Math.round(input.startAt),
      input.endAt ? Math.round(input.endAt) : null,
      input.color || 'amber',
      now
    )
    .run()

  const row = await db
    .prepare('SELECT * FROM maintenances WHERE id = ?')
    .bind(id)
    .first<MaintenanceRow>()
  return mapMaintenance(row!)
}

export async function deleteMaintenance(db: D1Database, id: string): Promise<void> {
  await db.prepare('DELETE FROM maintenances WHERE id = ?').bind(id).run()
}

// ---------------------------------------------------------------------------
// Backup Export / Import
// ---------------------------------------------------------------------------

export async function exportFullBackup(db: D1Database): Promise<FullBackupPayload> {
  const [settings, monitors, notificationChannels, statusPages, maintenances] = await Promise.all([
    getGlobalSettings(db),
    listMonitors(db),
    listNotificationChannels(db),
    listStatusPages(db),
    listMaintenances(db),
  ])
  return {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    settings,
    monitors,
    notificationChannels,
    statusPages,
    maintenances,
  }
}

export async function importFullBackup(
  db: D1Database,
  payload: Partial<FullBackupPayload>
): Promise<void> {
  if (payload.settings) {
    await saveGlobalSettings(db, payload.settings)
  }

  if (Array.isArray(payload.notificationChannels)) {
    for (const ch of payload.notificationChannels) {
      if (!ch?.name || !ch?.type) continue
      await upsertNotificationChannel(db, ch, ch.id)
    }
  }

  if (Array.isArray(payload.monitors)) {
    for (const mon of payload.monitors) {
      if (!mon?.name || !mon?.type) continue
      await upsertMonitor(db, mon, mon.id)
    }
  }

  if (Array.isArray(payload.statusPages)) {
    for (const sp of payload.statusPages) {
      if (!sp?.slug || !sp?.title) continue
      await upsertStatusPage(db, sp)
    }
  }

  if (Array.isArray(payload.maintenances)) {
    for (const m of payload.maintenances) {
      if (!m?.title || !m?.startAt) continue
      await upsertMaintenance(db, m, m.id)
    }
  }
}
