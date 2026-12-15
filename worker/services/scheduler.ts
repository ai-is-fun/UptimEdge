import pLimit from 'p-limit'
import {
  STATUS,
  type CheckExecutionResult,
  type MonitorRecord,
  type MonitorStatusCode,
} from '@shared/types'
import { ensureSchema } from '../db/migrations'
import {
  exportFullBackup,
  getActiveMaintenanceMonitorIds,
  getChannelsForMonitor,
  getGlobalSettings,
  listMonitors,
  pruneOldData,
  recordCheckOutcome,
  updateWebDavBackupStatus,
} from '../db/repositories'
import type { Env } from '../env'
import { executeMonitorCheck, getWorkerLocation } from './checker'
import { buildNotificationVars, dispatchMonitorNotifications } from './notifier'
import { uploadBackupToWebDav } from './webdav'

const DEFAULT_PENDING_RETRY_SEC = 60
const WEBDAV_ERROR_COOLDOWN_SEC = 3600

export type SchedulerRunSummary = {
  location: string
  checkedCount: number
  upCount: number
  downCount: number
  pendingCount: number
  maintenanceCount: number
  results: CheckExecutionResult[]
}

export async function applyMonitorOutcome(params: {
  db: D1Database
  env: Env
  monitor: MonitorRecord
  up: boolean
  ping: number
  msg: string
  location: string
  inMaintenance: boolean
  nowSec: number
  timezone: string
  updateLastPushAt?: boolean
}): Promise<{ finalStatus: MonitorStatusCode; notified: boolean }> {
  const {
    db,
    env,
    monitor,
    up,
    ping,
    msg,
    location,
    inMaintenance,
    nowSec,
    timezone,
    updateLastPushAt = false,
  } = params
  const duration = monitor.lastCheckedAt > 0 ? Math.max(0, nowSec - monitor.lastCheckedAt) : 0

  // Active maintenance window suppresses failures and alerts
  if (inMaintenance) {
    const statusChanged = monitor.currentStatus !== STATUS.MAINTENANCE
    await recordCheckOutcome(db, {
      monitorId: monitor.id,
      heartbeatStatus: STATUS.MAINTENANCE,
      nextMonitorStatus: STATUS.MAINTENANCE,
      nextRetryCount: 0,
      important: statusChanged,
      ping,
      msg: `Under maintenance (${msg})`,
      location,
      checkedAt: nowSec,
      duration,
      statusChanged,
      countInStats: false,
      updateLastPushAt,
    })
    return { finalStatus: STATUS.MAINTENANCE, notified: false }
  }

  if (up) {
    const wasDown = monitor.currentStatus === STATUS.DOWN
    const statusChanged = monitor.currentStatus !== STATUS.UP
    await recordCheckOutcome(db, {
      monitorId: monitor.id,
      heartbeatStatus: STATUS.UP,
      nextMonitorStatus: STATUS.UP,
      nextRetryCount: 0,
      important: wasDown || monitor.lastCheckedAt === 0,
      ping,
      msg: msg || 'OK',
      location,
      checkedAt: nowSec,
      duration,
      statusChanged,
      countInStats: true,
      updateLastPushAt,
    })

    if (wasDown) {
      const channels = await getChannelsForMonitor(db, monitor.id)
      if (channels.length === 0) {
        return { finalStatus: STATUS.UP, notified: false }
      }
      const vars = buildNotificationVars({
        monitor,
        isUp: true,
        reason: msg || 'OK',
        ping,
        location,
        timeSec: nowSec,
        timezone,
      })
      const sendResults = await dispatchMonitorNotifications(channels, vars, env)
      for (const res of sendResults) {
        if (!res.ok) {
          console.error(
            `[UptimEdge Notify] monitor=${monitor.id} status=UP channel=${res.channelName}(${res.channelId}) failed: ${res.error || `HTTP ${res.status ?? 'unknown'}`}`
          )
        }
      }
      return { finalStatus: STATUS.UP, notified: sendResults.some((r) => r.ok) }
    }

    return { finalStatus: STATUS.UP, notified: false }
  }

  // Failure path: respect maxRetries debounce before transitioning to DOWN
  const nextRetry = monitor.retryCount + 1
  if (nextRetry <= monitor.maxRetries) {
    const statusChanged = monitor.currentStatus !== STATUS.PENDING
    await recordCheckOutcome(db, {
      monitorId: monitor.id,
      heartbeatStatus: STATUS.PENDING,
      nextMonitorStatus: STATUS.PENDING,
      nextRetryCount: nextRetry,
      important: false,
      ping,
      msg: `[Retry ${nextRetry}/${monitor.maxRetries}] ${msg}`,
      location,
      checkedAt: nowSec,
      duration,
      statusChanged,
      countInStats: false,
      updateLastPushAt,
    })
    return { finalStatus: STATUS.PENDING, notified: false }
  }

  const wasAlreadyDown = monitor.currentStatus === STATUS.DOWN
  const statusChanged = !wasAlreadyDown
  await recordCheckOutcome(db, {
    monitorId: monitor.id,
    heartbeatStatus: STATUS.DOWN,
    nextMonitorStatus: STATUS.DOWN,
    nextRetryCount: nextRetry,
    important: !wasAlreadyDown,
    ping,
    msg: msg || 'Check failed',
    location,
    checkedAt: nowSec,
    duration,
    statusChanged,
    countInStats: true,
    updateLastPushAt,
  })

  if (!wasAlreadyDown) {
    const channels = await getChannelsForMonitor(db, monitor.id)
    if (channels.length === 0) {
      return { finalStatus: STATUS.DOWN, notified: false }
    }
    const vars = buildNotificationVars({
      monitor,
      isUp: false,
      reason: msg || 'Check failed',
      ping,
      location,
      timeSec: nowSec,
      timezone,
    })
    const sendResults = await dispatchMonitorNotifications(channels, vars, env)
    for (const res of sendResults) {
      if (!res.ok) {
        console.error(
          `[UptimEdge Notify] monitor=${monitor.id} status=DOWN channel=${res.channelName}(${res.channelId}) failed: ${res.error || `HTTP ${res.status ?? 'unknown'}`}`
        )
      }
    }
    return { finalStatus: STATUS.DOWN, notified: sendResults.some((r) => r.ok) }
  }

  return { finalStatus: STATUS.DOWN, notified: false }
}

export function getEffectivePushTimestamp(
  monitor: Pick<MonitorRecord, 'lastPushAt' | 'lastCheckedAt'>
): number {
  return monitor.lastPushAt > 0 ? monitor.lastPushAt : monitor.lastCheckedAt
}

export function isPushMonitorOverdue(
  monitor: Pick<MonitorRecord, 'type' | 'lastPushAt' | 'lastCheckedAt' | 'intervalSec'>,
  nowSec: number
): boolean {
  if (monitor.type !== 'push') return false
  const lastPush = getEffectivePushTimestamp(monitor)
  if (lastPush === 0) return false
  return nowSec - lastPush > monitor.intervalSec + 15
}

export function shouldEvaluateOverduePush(
  monitor: Pick<
    MonitorRecord,
    'type' | 'currentStatus' | 'lastPushAt' | 'lastCheckedAt' | 'intervalSec' | 'retryIntervalSec'
  >,
  nowSec: number
): boolean {
  if (!isPushMonitorOverdue(monitor, nowSec)) return false
  if (monitor.currentStatus === STATUS.UP) return true
  if (monitor.currentStatus === STATUS.PENDING) {
    const retrySec = monitor.retryIntervalSec ?? DEFAULT_PENDING_RETRY_SEC
    return nowSec - monitor.lastCheckedAt >= retrySec - 5
  }
  return nowSec - monitor.lastCheckedAt >= monitor.intervalSec - 5
}

export function isPullMonitorDue(
  monitor: Pick<
    MonitorRecord,
    'type' | 'currentStatus' | 'lastCheckedAt' | 'intervalSec' | 'retryIntervalSec'
  >,
  nowSec: number,
  force = false
): boolean {
  if (monitor.type === 'push') return false
  if (force || monitor.lastCheckedAt === 0) return true
  if (monitor.currentStatus === STATUS.PENDING) {
    const retrySec = monitor.retryIntervalSec ?? DEFAULT_PENDING_RETRY_SEC
    return nowSec - monitor.lastCheckedAt >= retrySec - 5
  }
  return nowSec - monitor.lastCheckedAt >= monitor.intervalSec - 5
}

function needsWorkerLocationForPull(pullDue: MonitorRecord[]): boolean {
  return pullDue.some((m) => {
    const proxy = m.config.checkProxy?.trim()
    if (!proxy) return true
    if (m.config.checkProxyFallback) return true
    return !proxy.startsWith('worker://') && !proxy.startsWith('globalping://')
  })
}

export async function runDueChecks(
  env: Env,
  options: { forceAll?: boolean; monitorIds?: string[] } = {}
): Promise<SchedulerRunSummary> {
  const db = await ensureSchema(env)
  const nowSec = Math.floor(Date.now() / 1000)
  const [settings, allMonitors, maintenanceSet] = await Promise.all([
    getGlobalSettings(db),
    listMonitors(db),
    getActiveMaintenanceMonitorIds(db, nowSec),
  ])

  const activeMonitors = allMonitors.filter((m) => {
    if (!m.active) return false
    if (options.monitorIds && options.monitorIds.length > 0) {
      return options.monitorIds.includes(m.id)
    }
    return true
  })

  const results: CheckExecutionResult[] = []
  let upCount = 0
  let downCount = 0
  let pendingCount = 0
  let maintenanceCount = 0

  // 1. Check overdue Push (passive heartbeat) monitors
  const pushMonitors = activeMonitors.filter((m) => m.type === 'push')
  for (const mon of pushMonitors) {
    if (!shouldEvaluateOverduePush(mon, nowSec)) continue
    const lastPush = getEffectivePushTimestamp(mon)
    const elapsed = nowSec - lastPush
    const res: CheckExecutionResult = {
      monitorId: mon.id,
      up: false,
      ping: 0,
      msg: `Push heartbeat missed (${elapsed}s since last push, interval ${mon.intervalSec}s)`,
      location: 'PUSH',
    }
    results.push(res)
    const outcome = await applyMonitorOutcome({
      db,
      env,
      monitor: mon,
      up: false,
      ping: 0,
      msg: res.msg,
      location: 'PUSH',
      inMaintenance: maintenanceSet.has(mon.id),
      nowSec,
      timezone: settings.timezone,
      updateLastPushAt: false,
    })
    if (outcome.finalStatus === STATUS.DOWN) downCount++
    else if (outcome.finalStatus === STATUS.PENDING) pendingCount++
    else if (outcome.finalStatus === STATUS.MAINTENANCE) maintenanceCount++
  }

  // 2. Run due active pull monitors (HTTP / TCP / DNS)
  const forcePull = Boolean(
    options.forceAll || (options.monitorIds && options.monitorIds.length > 0)
  )
  const pullDue = activeMonitors.filter((m) => isPullMonitorDue(m, nowSec, forcePull))
  let location = 'EDGE'

  if (pullDue.length > 0) {
    if (needsWorkerLocationForPull(pullDue)) {
      location = await getWorkerLocation()
    }
    const limit = pLimit(5)
    const checkResults = await Promise.all(
      pullDue.map((mon) => limit(() => executeMonitorCheck(mon, location, env)))
    )

    for (let i = 0; i < pullDue.length; i++) {
      const mon = pullDue[i]
      const res = checkResults[i]
      results.push(res)

      const outcome = await applyMonitorOutcome({
        db,
        env,
        monitor: mon,
        up: res.up,
        ping: res.ping,
        msg: res.msg,
        location: res.location,
        inMaintenance: maintenanceSet.has(mon.id),
        nowSec,
        timezone: settings.timezone,
      })

      if (outcome.finalStatus === STATUS.UP) upCount++
      else if (outcome.finalStatus === STATUS.DOWN) downCount++
      else if (outcome.finalStatus === STATUS.PENDING) pendingCount++
      else if (outcome.finalStatus === STATUS.MAINTENANCE) maintenanceCount++
    }
  }

  // Hourly lightweight retention pruning (runs on minute 0 of each hour)
  if (!options.monitorIds && new Date(nowSec * 1000).getUTCMinutes() === 0) {
    await pruneOldData(db, settings.heartbeatRetentionDays).catch((err) => {
      console.log('Prune error:', err)
    })
  }

  // Scheduled WebDAV cloud backup when enabled, due, and outside error cooldown
  if (
    !options.monitorIds &&
    settings.webdav.enabled &&
    settings.webdav.url.trim() &&
    settings.webdav.autoBackupIntervalHours > 0
  ) {
    const intervalSec = settings.webdav.autoBackupIntervalHours * 3600
    const dueBySchedule = nowSec - settings.webdav.lastBackupAt >= intervalSec
    const inErrorCooldown =
      settings.webdav.lastBackupStatus === 'error' &&
      settings.webdav.lastBackupAttemptAt > 0 &&
      nowSec - settings.webdav.lastBackupAttemptAt < WEBDAV_ERROR_COOLDOWN_SEC

    if (dueBySchedule && !inErrorCooldown) {
      try {
        const backup = await exportFullBackup(db, { includeSecrets: false })
        const res = await uploadBackupToWebDav(settings.webdav, backup, env)
        await updateWebDavBackupStatus(db, {
          lastBackupAt: nowSec,
          lastBackupAttemptAt: nowSec,
          lastBackupStatus: 'ok',
          lastBackupMessage: res.filename,
        })
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err)
        console.log('Scheduled WebDAV backup error:', msg)
        await updateWebDavBackupStatus(db, {
          lastBackupAt: settings.webdav.lastBackupAt,
          lastBackupAttemptAt: nowSec,
          lastBackupStatus: 'error',
          lastBackupMessage: msg,
        }).catch(() => {})
      }
    }
  }

  return {
    location,
    checkedCount: results.length,
    upCount,
    downCount,
    pendingCount,
    maintenanceCount,
    results,
  }
}
