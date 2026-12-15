import { asc, desc, eq } from 'drizzle-orm'
import { clampIntervalSec, DEFAULT_INTERVAL_SEC } from '@shared/interval'
import {
  STATUS,
  type MonitorConfigExtra,
  type MonitorRecord,
  type MonitorStatusCode,
  type MonitorType,
  type StatusPageGroup,
} from '@shared/types'
import { generateRandomToken } from '../../auth'
import { createDb } from '../client'
import {
  dailyStats,
  heartbeats,
  monitorNotifications,
  monitors,
  type MonitorDbRow,
} from '../schema'
import { normalizeStringList, safeJsonParse } from './utils'

function mapMonitorRow(row: MonitorDbRow, channelIds: string[]): MonitorRecord {
  return {
    id: row.id,
    name: row.name,
    type: (row.type as MonitorType) || 'http',
    active: row.active === 1,
    groupName: row.groupName || '',
    sortOrder: row.sortOrder ?? 0,
    pinned: row.pinned === 1,
    intervalSec: row.intervalSec || DEFAULT_INTERVAL_SEC,
    retryIntervalSec: row.retryIntervalSec ?? null,
    timeoutMs: row.timeoutMs || 10000,
    maxRetries: row.maxRetries ?? 1,
    retryCount: row.retryCount ?? 0,
    currentStatus: (row.currentStatus ?? STATUS.PENDING) as MonitorStatusCode,
    lastCheckedAt: row.lastCheckedAt ?? 0,
    lastStatusChangeAt: row.lastStatusChangeAt ?? 0,
    lastPushAt: row.lastPushAt ?? 0,
    target: row.target || '',
    pushToken: row.pushToken ?? null,
    config: safeJsonParse<MonitorConfigExtra>(row.configJson, {}),
    notificationChannelIds: channelIds,
    notificationDisabled: row.notificationDisabled === 1,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }
}

export async function listMonitors(d1: D1Database): Promise<MonitorRecord[]> {
  const db = createDb(d1)
  const [monRows, linkRows] = await Promise.all([
    db
      .select()
      .from(monitors)
      .orderBy(desc(monitors.pinned), asc(monitors.sortOrder), asc(monitors.createdAt))
      .all(),
    db.select().from(monitorNotifications).all(),
  ])

  const channelMap = new Map<string, string[]>()
  for (const link of linkRows) {
    const arr = channelMap.get(link.monitorId) ?? []
    arr.push(link.channelId)
    channelMap.set(link.monitorId, arr)
  }

  return monRows.map((row) => mapMonitorRow(row, channelMap.get(row.id) ?? []))
}

export async function getMonitorById(d1: D1Database, id: string): Promise<MonitorRecord | null> {
  const db = createDb(d1)
  const row = await db.select().from(monitors).where(eq(monitors.id, id)).get()
  if (!row) return null
  const links = await db
    .select({ channelId: monitorNotifications.channelId })
    .from(monitorNotifications)
    .where(eq(monitorNotifications.monitorId, id))
    .all()
  return mapMonitorRow(
    row,
    links.map((l) => l.channelId)
  )
}

export async function getMonitorByPushToken(
  d1: D1Database,
  token: string
): Promise<MonitorRecord | null> {
  const db = createDb(d1)
  const row = await db.select().from(monitors).where(eq(monitors.pushToken, token)).get()
  if (!row || row.type !== 'push') return null
  const links = await db
    .select({ channelId: monitorNotifications.channelId })
    .from(monitorNotifications)
    .where(eq(monitorNotifications.monitorId, row.id))
    .all()
  return mapMonitorRow(
    row,
    links.map((l) => l.channelId)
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
  retryIntervalSec?: number | null
  timeoutMs?: number
  maxRetries?: number
  target?: string
  pushToken?: string | null
  config?: MonitorConfigExtra
  notificationChannelIds?: string[]
  notificationDisabled?: boolean
}

export async function upsertMonitor(
  d1: D1Database,
  input: UpsertMonitorInput,
  existingId?: string
): Promise<MonitorRecord> {
  const now = Math.floor(Date.now() / 1000)
  const existing = existingId ? await getMonitorById(d1, existingId) : null

  const id =
    existing?.id ||
    existingId?.trim() ||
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
  const retryIntervalSec =
    input.retryIntervalSec === undefined
      ? (existing?.retryIntervalSec ?? null)
      : input.retryIntervalSec === null
        ? null
        : clampIntervalSec(input.retryIntervalSec)
  const timeoutMs = Math.max(1000, Math.min(60000, Math.round(Number(input.timeoutMs) || 10000)))
  const maxRetries = Math.max(0, Math.min(10, Math.round(Number(input.maxRetries ?? 1))))
  const active = input.active !== false ? 1 : 0
  const groupName = input.groupName?.trim() ?? existing?.groupName ?? ''
  const pinned = input.pinned !== undefined ? (input.pinned ? 1 : 0) : existing?.pinned ? 1 : 0

  let sortOrder: number
  if (input.sortOrder !== undefined) {
    sortOrder = input.sortOrder
  } else if (existing) {
    sortOrder = existing.sortOrder
  } else {
    const maxRow = await d1
      .prepare('SELECT COALESCE(MAX(sort_order), -1) + 1 AS next_order FROM monitors')
      .first<{ next_order: number }>()
    sortOrder = maxRow?.next_order ?? 0
  }

  const target = (input.target ?? '').trim()
  const configJson = JSON.stringify(input.config ?? {})

  const requestedChannelIds =
    input.notificationChannelIds !== undefined
      ? normalizeStringList(input.notificationChannelIds).filter(Boolean)
      : undefined

  const notificationDisabled =
    input.notificationDisabled !== undefined
      ? Boolean(input.notificationDisabled)
      : requestedChannelIds && requestedChannelIds.length > 0
        ? false
        : (existing?.notificationDisabled ?? false)

  const channelIds = notificationDisabled
    ? []
    : requestedChannelIds !== undefined
      ? requestedChannelIds
      : existing
        ? existing.notificationChannelIds
        : []

  const statements: D1PreparedStatement[] = []
  if (existing) {
    statements.push(
      d1
        .prepare(
          `UPDATE monitors SET
            name = ?, type = ?, active = ?, group_name = ?, sort_order = ?, pinned = ?,
            interval_sec = ?, retry_interval_sec = ?, timeout_ms = ?, max_retries = ?, target = ?,
            push_token = ?, config_json = ?, notification_disabled = ?, updated_at = ?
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
          input.name.trim(),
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
          now,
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

  await d1.batch(statements)
  return (await getMonitorById(d1, id))!
}

export async function deleteMonitor(d1: D1Database, id: string): Promise<void> {
  const [pagesRes, maintsRes] = await Promise.all([
    d1.prepare('SELECT slug, groups_json FROM status_pages').all<{
      slug: string
      groups_json: string
    }>(),
    d1.prepare('SELECT id, monitor_ids_json FROM maintenances').all<{
      id: string
      monitor_ids_json: string
    }>(),
  ])

  const statements: D1PreparedStatement[] = [
    d1.prepare('DELETE FROM monitors WHERE id = ?').bind(id),
    d1.prepare('DELETE FROM heartbeats WHERE monitor_id = ?').bind(id),
    d1.prepare('DELETE FROM daily_stats WHERE monitor_id = ?').bind(id),
    d1.prepare('DELETE FROM monitor_notifications WHERE monitor_id = ?').bind(id),
  ]

  for (const page of pagesRes.results) {
    const groups = safeJsonParse<StatusPageGroup[]>(page.groups_json, [])
    let changed = false
    const nextGroups = groups.map((g) => {
      if (!g.monitorIds.includes(id)) return g
      changed = true
      return { ...g, monitorIds: g.monitorIds.filter((mid) => mid !== id) }
    })
    if (changed) {
      statements.push(
        d1
          .prepare('UPDATE status_pages SET groups_json = ? WHERE slug = ?')
          .bind(JSON.stringify(nextGroups), page.slug)
      )
    }
  }

  for (const mnt of maintsRes.results) {
    const ids = safeJsonParse<string[]>(mnt.monitor_ids_json, [])
    if (ids.includes(id)) {
      statements.push(
        d1
          .prepare('UPDATE maintenances SET monitor_ids_json = ? WHERE id = ?')
          .bind(JSON.stringify(ids.filter((mid) => mid !== id)), mnt.id)
      )
    }
  }

  await d1.batch(statements)
}

export async function toggleMonitorActive(
  d1: D1Database,
  id: string,
  active: boolean
): Promise<MonitorRecord | null> {
  const db = createDb(d1)
  const now = Math.floor(Date.now() / 1000)
  await db
    .update(monitors)
    .set({ active: active ? 1 : 0, updatedAt: now })
    .where(eq(monitors.id, id))
  return getMonitorById(d1, id)
}

export async function reorderMonitors(
  d1: D1Database,
  items: Array<{ id: string; sortOrder: number; pinned?: boolean }>
): Promise<void> {
  if (items.length === 0) return
  const now = Math.floor(Date.now() / 1000)
  const statements = items.map((item) =>
    item.pinned !== undefined
      ? d1
          .prepare('UPDATE monitors SET sort_order = ?, pinned = ?, updated_at = ? WHERE id = ?')
          .bind(Math.round(item.sortOrder), item.pinned ? 1 : 0, now, item.id)
      : d1
          .prepare('UPDATE monitors SET sort_order = ?, updated_at = ? WHERE id = ?')
          .bind(Math.round(item.sortOrder), now, item.id)
  )
  await d1.batch(statements)
}

export async function toggleMonitorPinned(
  d1: D1Database,
  id: string,
  pinned: boolean
): Promise<MonitorRecord | null> {
  const current = await getMonitorById(d1, id)
  if (!current) return null

  const { results } = await d1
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
  await d1.batch(
    ordered.map((item, idx) =>
      d1
        .prepare('UPDATE monitors SET pinned = ?, sort_order = ?, updated_at = ? WHERE id = ?')
        .bind(item.pinned, idx, now, item.id)
    )
  )

  return getMonitorById(d1, id)
}

export async function clearMonitorHeartbeats(d1: D1Database, monitorId?: string): Promise<void> {
  const db = createDb(d1)
  if (monitorId) {
    await db.batch([
      db.delete(heartbeats).where(eq(heartbeats.monitorId, monitorId)),
      db.delete(dailyStats).where(eq(dailyStats.monitorId, monitorId)),
      db
        .update(monitors)
        .set({
          currentStatus: STATUS.PENDING,
          retryCount: 0,
          lastCheckedAt: 0,
          lastPushAt: 0,
        })
        .where(eq(monitors.id, monitorId)),
    ])
  } else {
    await db.batch([
      db.delete(heartbeats),
      db.delete(dailyStats),
      db.update(monitors).set({
        currentStatus: STATUS.PENDING,
        retryCount: 0,
        lastCheckedAt: 0,
        lastPushAt: 0,
      }),
    ])
  }
}
