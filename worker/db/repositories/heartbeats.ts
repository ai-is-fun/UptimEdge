import { and, desc, eq, gte, inArray, asc } from 'drizzle-orm'
import {
  STATUS,
  type AdminMonitorDetailResponse,
  type AdminMonitorOverviewItem,
  type DailyStatRecord,
  type HeartbeatRecord,
  type MonitorRecord,
  type MonitorStatusCode,
  type PublicMonitorInfo,
} from '@shared/types'
import { createDb } from '../client'
import { dailyStats, heartbeats, type DailyStatDbRow, type HeartbeatDbRow } from '../schema'
import { getMonitorById } from './monitors'
import { chunkArray, utcDayString } from './utils'

type HeartbeatRowRaw = {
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

function mapHeartbeatRaw(row: HeartbeatRowRaw): HeartbeatRecord {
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

function mapHeartbeatOrm(row: HeartbeatDbRow): HeartbeatRecord {
  return {
    id: row.id,
    monitorId: row.monitorId,
    status: row.status as MonitorStatusCode,
    ping: row.ping,
    msg: row.msg,
    location: row.location,
    important: row.important === 1,
    duration: row.duration,
    checkedAt: row.checkedAt,
  }
}

function mapDailyStatOrm(row: DailyStatDbRow): DailyStatRecord {
  return {
    monitorId: row.monitorId,
    day: row.day,
    totalChecks: row.totalChecks,
    upChecks: row.upChecks,
    downChecks: row.downChecks,
    pingSum: row.pingSum,
    pingCount: row.pingCount,
    pingMin: row.pingMin,
    pingMax: row.pingMax,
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

export async function recordCheckOutcome(
  d1: D1Database,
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
    updateLastPushAt?: boolean
  }
): Promise<void> {
  const day = utcDayString(params.checkedAt)
  const safePing = Math.max(0, Math.round(params.ping))
  const isUpCheck = params.heartbeatStatus === STATUS.UP ? 1 : 0
  const isDownCheck = params.heartbeatStatus === STATUS.DOWN ? 1 : 0
  const pingCount = safePing > 0 && params.heartbeatStatus === STATUS.UP ? 1 : 0
  const pingVal = pingCount ? safePing : 0

  const statements: D1PreparedStatement[] = [
    d1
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
    d1
      .prepare(
        `UPDATE monitors SET
          current_status = ?,
          retry_count = ?,
          last_checked_at = ?,
          last_status_change_at = CASE WHEN ? = 1 THEN ? ELSE last_status_change_at END,
          last_push_at = CASE WHEN ? = 1 THEN ? ELSE last_push_at END
         WHERE id = ?`
      )
      .bind(
        params.nextMonitorStatus,
        params.nextRetryCount,
        params.checkedAt,
        params.statusChanged ? 1 : 0,
        params.checkedAt,
        params.updateLastPushAt ? 1 : 0,
        params.checkedAt,
        params.monitorId
      ),
  ]

  if (params.countInStats) {
    statements.push(
      d1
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
        .bind(params.monitorId, day, isUpCheck, isDownCheck, pingVal, pingCount, pingVal, pingVal)
    )
  }

  await d1.batch(statements)
}

export async function pruneOldData(d1: D1Database, retentionDays: number): Promise<void> {
  const now = Math.floor(Date.now() / 1000)
  const hbCutoff = now - retentionDays * 86400
  const dailyCutoff = utcDayString(now - 365 * 86400)
  await d1.batch([
    d1.prepare('DELETE FROM heartbeats WHERE checked_at < ? AND important = 0').bind(hbCutoff),
    d1
      .prepare('DELETE FROM heartbeats WHERE checked_at < ? AND important = 1')
      .bind(now - 90 * 86400),
    d1.prepare('DELETE FROM daily_stats WHERE day < ?').bind(dailyCutoff),
  ])
}

export async function getMonitorOverviewBundle(
  d1: D1Database,
  targetMonitors: MonitorRecord[],
  recentLimit = 45
): Promise<{
  adminItems: AdminMonitorOverviewItem[]
  publicMap: Map<string, PublicMonitorInfo>
}> {
  if (targetMonitors.length === 0) {
    return { adminItems: [], publicMap: new Map() }
  }

  const db = createDb(d1)
  const now = Math.floor(Date.now() / 1000)
  const cutoff24h = now - 86400
  const cutoff90d = utcDayString(now - 89 * 86400)

  const idChunks = chunkArray(
    targetMonitors.map((m) => m.id),
    50
  )

  const agg24Map = new Map<
    string,
    { monitor_id: string; total: number; up_count: number; avg_ping: number | null }
  >()
  const dailyMap = new Map<string, DailyStatRecord[]>()
  const hbMap = new Map<string, HeartbeatRecord[]>()

  for (const ids of idChunks) {
    const placeholders = ids.map(() => '?').join(', ')
    const [agg24Res, dailyRows, hbBatchResults] = await Promise.all([
      d1
        .prepare(
          `SELECT monitor_id,
                  COUNT(*) AS total,
                  SUM(CASE WHEN status = 1 THEN 1 ELSE 0 END) AS up_count,
                  AVG(CASE WHEN status = 1 AND ping > 0 THEN ping END) AS avg_ping
           FROM heartbeats
           WHERE monitor_id IN (${placeholders}) AND checked_at >= ? AND status IN (0, 1)
           GROUP BY monitor_id`
        )
        .bind(...ids, cutoff24h)
        .all<{ monitor_id: string; total: number; up_count: number; avg_ping: number | null }>(),
      db
        .select()
        .from(dailyStats)
        .where(and(inArray(dailyStats.monitorId, ids), gte(dailyStats.day, cutoff90d)))
        .orderBy(asc(dailyStats.day))
        .all(),
      d1.batch<HeartbeatRowRaw>(
        ids.map((id) =>
          d1
            .prepare(
              `SELECT id, monitor_id, status, ping, msg, location, important, duration, checked_at
               FROM heartbeats
               WHERE monitor_id = ?
               ORDER BY checked_at DESC, id DESC
               LIMIT ?`
            )
            .bind(id, recentLimit)
        )
      ),
    ])

    for (const r of agg24Res.results) {
      agg24Map.set(r.monitor_id, r)
    }

    for (const row of dailyRows) {
      const arr = dailyMap.get(row.monitorId) ?? []
      arr.push(mapDailyStatOrm(row))
      dailyMap.set(row.monitorId, arr)
    }

    for (let i = 0; i < ids.length; i++) {
      const id = ids[i]
      const rows = hbBatchResults[i]?.results ?? []
      hbMap.set(id, rows.map(mapHeartbeatRaw).reverse())
    }
  }

  const adminItems: AdminMonitorOverviewItem[] = []
  const publicMap = new Map<string, PublicMonitorInfo>()

  for (const mon of targetMonitors) {
    const agg24 = agg24Map.get(mon.id)
    const daily = dailyMap.get(mon.id) ?? []
    const hbs = hbMap.get(mon.id) ?? []
    const latest = hbs.length > 0 ? hbs[hbs.length - 1] : null

    const uptime24h =
      agg24 && agg24.total > 0 ? Number(((agg24.up_count / agg24.total) * 100).toFixed(2)) : null
    const uptime30d = calcDailyUptime(daily, 30, now)
    const uptime90d = calcDailyUptime(daily, 90, now)
    const avgPing24h = agg24 && agg24.avg_ping !== null ? Math.round(agg24.avg_ping) : null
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
  d1: D1Database,
  monitorId: string
): Promise<AdminMonitorDetailResponse | null> {
  const monitor = await getMonitorById(d1, monitorId)
  if (!monitor) return null

  const db = createDb(d1)
  const now = Math.floor(Date.now() / 1000)
  const cutoff24h = now - 86400
  const cutoff90d = utcDayString(now - 89 * 86400)

  const [agg24, hbRows, eventRows, dailyRows] = await Promise.all([
    d1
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
      .select()
      .from(heartbeats)
      .where(eq(heartbeats.monitorId, monitorId))
      .orderBy(desc(heartbeats.checkedAt), desc(heartbeats.id))
      .limit(120)
      .all(),
    db
      .select()
      .from(heartbeats)
      .where(and(eq(heartbeats.monitorId, monitorId), eq(heartbeats.important, 1)))
      .orderBy(desc(heartbeats.checkedAt), desc(heartbeats.id))
      .limit(40)
      .all(),
    db
      .select()
      .from(dailyStats)
      .where(and(eq(dailyStats.monitorId, monitorId), gte(dailyStats.day, cutoff90d)))
      .orderBy(asc(dailyStats.day))
      .all(),
  ])

  const recentHbs = hbRows.map(mapHeartbeatOrm).reverse()
  const importantEvents = eventRows.map(mapHeartbeatOrm)
  const stats = dailyRows.map(mapDailyStatOrm)
  const latest = recentHbs.length > 0 ? recentHbs[recentHbs.length - 1] : null

  return {
    monitor,
    uptime24h:
      agg24 && agg24.total > 0 ? Number(((agg24.up_count / agg24.total) * 100).toFixed(2)) : null,
    uptime7d: calcDailyUptime(stats, 7, now),
    uptime30d: calcDailyUptime(stats, 30, now),
    uptime90d: calcDailyUptime(stats, 90, now),
    avgPing24h: agg24 && agg24.avg_ping !== null ? Math.round(agg24.avg_ping) : null,
    latestPing: latest ? latest.ping : null,
    latestLocation: latest?.location ?? '',
    heartbeats: recentHbs,
    importantEvents,
    dailyStats: stats,
  }
}

export type BadgeMetricType = 'status' | 'ping' | 'uptime24h' | 'uptime30d' | 'uptime90d'

export async function getMonitorBadgeMetric(
  d1: D1Database,
  monitor: MonitorRecord,
  badgeType: string
): Promise<
  | { kind: 'status'; status: MonitorStatusCode }
  | { kind: 'ping'; ping: number | null }
  | { kind: 'uptime'; value: number | null }
> {
  if (badgeType === 'ping') {
    const row = await d1
      .prepare(
        `SELECT ping FROM heartbeats
         WHERE monitor_id = ?
         ORDER BY checked_at DESC, id DESC
         LIMIT 1`
      )
      .bind(monitor.id)
      .first<{ ping: number }>()
    return { kind: 'ping', ping: row ? row.ping : null }
  }

  const now = Math.floor(Date.now() / 1000)

  if (badgeType === 'uptime24h') {
    const row = await d1
      .prepare(
        `SELECT COUNT(*) AS total,
                SUM(CASE WHEN status = 1 THEN 1 ELSE 0 END) AS up_count
         FROM heartbeats
         WHERE monitor_id = ? AND checked_at >= ? AND status IN (0, 1)`
      )
      .bind(monitor.id, now - 86400)
      .first<{ total: number; up_count: number }>()
    const value =
      row && row.total > 0 ? Number(((row.up_count / row.total) * 100).toFixed(2)) : null
    return { kind: 'uptime', value }
  }

  if (badgeType === 'uptime30d' || badgeType === 'uptime90d') {
    const days = badgeType === 'uptime30d' ? 30 : 90
    const cutoff = utcDayString(now - (days - 1) * 86400)
    const row = await d1
      .prepare(
        `SELECT COALESCE(SUM(total_checks), 0) AS total,
                COALESCE(SUM(up_checks), 0) AS up_count
         FROM daily_stats
         WHERE monitor_id = ? AND day >= ?`
      )
      .bind(monitor.id, cutoff)
      .first<{ total: number; up_count: number }>()
    const value =
      row && row.total > 0 ? Number(((row.up_count / row.total) * 100).toFixed(2)) : null
    return { kind: 'uptime', value }
  }

  return { kind: 'status', status: monitor.currentStatus }
}
