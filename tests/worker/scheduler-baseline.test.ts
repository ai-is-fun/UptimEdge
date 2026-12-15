import { afterEach, describe, expect, it, vi } from 'vitest'
import { STATUS, type MonitorRecord } from '@shared/types'
import {
  getGlobalSettings,
  getMonitorById,
  saveGlobalSettings,
  upsertMonitor,
  upsertNotificationChannel,
} from '../../worker/db/repositories'
import {
  applyMonitorOutcome,
  isPullMonitorDue,
  isPushMonitorOverdue,
  runDueChecks,
  shouldEvaluateOverduePush,
} from '../../worker/services/scheduler'
import { applySchemaSql, createTestD1 } from '../helpers/d1'

function makeMonitorStub(overrides: Partial<MonitorRecord> = {}): MonitorRecord {
  return {
    id: 'mon-1',
    name: 'Test Monitor',
    type: 'http',
    active: true,
    groupName: '',
    sortOrder: 0,
    pinned: false,
    intervalSec: 300,
    retryIntervalSec: null,
    timeoutMs: 10000,
    maxRetries: 1,
    retryCount: 0,
    currentStatus: STATUS.PENDING,
    lastCheckedAt: 0,
    lastStatusChangeAt: 0,
    lastPushAt: 0,
    target: 'https://example.com',
    pushToken: null,
    config: {},
    notificationChannelIds: [],
    notificationDisabled: false,
    createdAt: 1000,
    updatedAt: 1000,
    ...overrides,
  }
}

describe('worker/services/scheduler', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('accelerates PENDING pull retries on next 1-minute cron while respecting normal interval when UP/DOWN', () => {
    expect(isPullMonitorDue(makeMonitorStub({ type: 'push' }), 2000)).toBe(false)
    // Never checked yet -> immediately due
    expect(isPullMonitorDue(makeMonitorStub({ intervalSec: 3600, lastCheckedAt: 0 }), 2000)).toBe(
      true
    )

    // UP monitor with 1h interval waits full interval
    expect(
      isPullMonitorDue(
        makeMonitorStub({ currentStatus: STATUS.UP, intervalSec: 3600, lastCheckedAt: 1940 }),
        2000
      )
    ).toBe(false)
    expect(
      isPullMonitorDue(
        makeMonitorStub({ currentStatus: STATUS.UP, intervalSec: 3600, lastCheckedAt: 1705 }),
        5300
      )
    ).toBe(true)

    // PENDING monitor with 1h interval retries in ~60s instead of waiting 1h
    expect(
      isPullMonitorDue(
        makeMonitorStub({ currentStatus: STATUS.PENDING, intervalSec: 3600, lastCheckedAt: 1940 }),
        2000
      )
    ).toBe(true)
    expect(
      isPullMonitorDue(
        makeMonitorStub({ currentStatus: STATUS.PENDING, intervalSec: 3600, lastCheckedAt: 1980 }),
        2000
      )
    ).toBe(false)

    // Custom retryIntervalSec is respected when set
    expect(
      isPullMonitorDue(
        makeMonitorStub({
          currentStatus: STATUS.PENDING,
          intervalSec: 3600,
          retryIntervalSec: 180,
          lastCheckedAt: 1900,
        }),
        2000
      )
    ).toBe(false)
    expect(
      isPullMonitorDue(
        makeMonitorStub({
          currentStatus: STATUS.PENDING,
          intervalSec: 3600,
          retryIntervalSec: 180,
          lastCheckedAt: 1820,
        }),
        2000
      )
    ).toBe(true)
  })

  it('evaluates push overdue using lastPushAt without being corrupted by overdue checks', () => {
    expect(isPushMonitorOverdue(makeMonitorStub({ type: 'http', lastPushAt: 100 }), 2000)).toBe(
      false
    )
    expect(
      isPushMonitorOverdue(makeMonitorStub({ type: 'push', lastPushAt: 0, lastCheckedAt: 0 }), 2000)
    ).toBe(false)
    expect(
      isPushMonitorOverdue(
        makeMonitorStub({ type: 'push', intervalSec: 300, lastPushAt: 1685 }),
        2000
      )
    ).toBe(false)
    expect(
      isPushMonitorOverdue(
        makeMonitorStub({ type: 'push', intervalSec: 300, lastPushAt: 1684 }),
        2000
      )
    ).toBe(true)

    // Even when lastCheckedAt was updated recently by cron, lastPushAt stays old so it remains overdue
    const overduePending = makeMonitorStub({
      type: 'push',
      currentStatus: STATUS.PENDING,
      intervalSec: 300,
      lastPushAt: 1000,
      lastCheckedAt: 1940,
    })
    expect(isPushMonitorOverdue(overduePending, 2000)).toBe(true)
    expect(shouldEvaluateOverduePush(overduePending, 2000)).toBe(true)

    // Once DOWN, only records periodic heartbeat every intervalSec rather than every 60s
    const overdueDownRecent = makeMonitorStub({
      type: 'push',
      currentStatus: STATUS.DOWN,
      intervalSec: 300,
      lastPushAt: 1000,
      lastCheckedAt: 1940,
    })
    expect(shouldEvaluateOverduePush(overdueDownRecent, 2000)).toBe(false)
    expect(shouldEvaluateOverduePush({ ...overdueDownRecent, lastCheckedAt: 1700 }, 2000)).toBe(
      true
    )
  })

  it('handles UP -> PENDING -> DOWN -> UP transitions with retries and notifications', async () => {
    const db = createTestD1()
    await applySchemaSql(db)

    const fetchMock = vi.fn().mockResolvedValue(new Response('ok', { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)

    await upsertNotificationChannel(db, {
      name: 'Slack Alerts',
      type: 'slack',
      active: true,
      isDefault: true,
      config: { webhookUrl: 'https://hooks.slack.com/services/test' },
    })

    let monitor = await upsertMonitor(db, {
      id: 'api-prod',
      name: 'API Prod',
      type: 'http',
      target: 'https://api.example.com',
      intervalSec: 300,
      maxRetries: 1,
    })

    const r1 = await applyMonitorOutcome({
      db,
      env: {},
      monitor,
      up: true,
      ping: 45,
      msg: 'HTTP 200 OK',
      location: 'SJC',
      inMaintenance: false,
      nowSec: 1000,
      timezone: 'UTC',
    })
    expect(r1).toEqual({ finalStatus: STATUS.UP, notified: false })
    expect(fetchMock).not.toHaveBeenCalled()

    monitor = (await getMonitorById(db, monitor.id))!
    const r2 = await applyMonitorOutcome({
      db,
      env: {},
      monitor,
      up: false,
      ping: 0,
      msg: 'HTTP 503',
      location: 'SJC',
      inMaintenance: false,
      nowSec: 1060,
      timezone: 'UTC',
    })
    expect(r2).toEqual({ finalStatus: STATUS.PENDING, notified: false })
    expect(fetchMock).not.toHaveBeenCalled()

    monitor = (await getMonitorById(db, monitor.id))!
    const r3 = await applyMonitorOutcome({
      db,
      env: {},
      monitor,
      up: false,
      ping: 0,
      msg: 'HTTP 503',
      location: 'SJC',
      inMaintenance: false,
      nowSec: 1120,
      timezone: 'UTC',
    })
    expect(r3).toEqual({ finalStatus: STATUS.DOWN, notified: true })
    expect(fetchMock).toHaveBeenCalledTimes(1)

    monitor = (await getMonitorById(db, monitor.id))!
    const r4 = await applyMonitorOutcome({
      db,
      env: {},
      monitor,
      up: false,
      ping: 0,
      msg: 'HTTP 503',
      location: 'SJC',
      inMaintenance: false,
      nowSec: 1180,
      timezone: 'UTC',
    })
    expect(r4).toEqual({ finalStatus: STATUS.DOWN, notified: false })
    expect(fetchMock).toHaveBeenCalledTimes(1)

    monitor = (await getMonitorById(db, monitor.id))!
    const r5 = await applyMonitorOutcome({
      db,
      env: {},
      monitor,
      up: true,
      ping: 38,
      msg: 'HTTP 200 OK',
      location: 'SJC',
      inMaintenance: false,
      nowSec: 1240,
      timezone: 'UTC',
    })
    expect(r5).toEqual({ finalStatus: STATUS.UP, notified: true })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('suppresses failures and notifications during active maintenance window', async () => {
    const db = createTestD1()
    await applySchemaSql(db)

    const fetchMock = vi.fn().mockResolvedValue(new Response('ok', { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)

    await upsertNotificationChannel(db, {
      name: 'Slack Alerts',
      type: 'slack',
      active: true,
      isDefault: true,
      config: { webhookUrl: 'https://hooks.slack.com/services/test' },
    })

    const monitor = await upsertMonitor(db, {
      id: 'maint-mon',
      name: 'Maint Monitor',
      type: 'http',
      target: 'https://maint.example.com',
      intervalSec: 300,
      maxRetries: 0,
    })

    const outcome = await applyMonitorOutcome({
      db,
      env: {},
      monitor,
      up: false,
      ping: 0,
      msg: 'Connection refused',
      location: 'LAX',
      inMaintenance: true,
      nowSec: 2000,
      timezone: 'UTC',
    })

    expect(outcome).toEqual({ finalStatus: STATUS.MAINTENANCE, notified: false })
    expect(fetchMock).not.toHaveBeenCalled()
    expect((await getMonitorById(db, monitor.id))?.currentStatus).toBe(STATUS.MAINTENANCE)
  })

  it('skips cdn-cgi/trace when no pull monitors are due and cools down failed WebDAV backups', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-06-15T12:10:00Z'))

    const db = createTestD1()
    await applySchemaSql(db)

    const fetchMock = vi.fn().mockResolvedValue(new Response('Unauthorized', { status: 401 }))
    vi.stubGlobal('fetch', fetchMock)

    // Configure WebDAV auto backup
    await saveGlobalSettings(db, {
      webdav: {
        url: 'https://dav.example.com/backups',
        autoBackupIntervalHours: 6,
      },
    })

    // First cron: WebDAV PUT fails -> records lastBackupAttemptAt and error status; no trace fetch
    await runDueChecks({ DB: db })
    const afterFirst = await getGlobalSettings(db)
    expect(afterFirst.webdav.lastBackupStatus).toBe('error')
    expect(afterFirst.webdav.lastBackupAttemptAt).toBe(Math.floor(Date.now() / 1000))
    const traceCalls = fetchMock.mock.calls.filter((c) => String(c[0]).includes('cdn-cgi/trace'))
    expect(traceCalls).toHaveLength(0)

    const callsAfterFirst = fetchMock.mock.calls.length
    expect(callsAfterFirst).toBe(1) // 1 WebDAV PUT attempt

    // Second cron 5 minutes later: in 1h cooldown, WebDAV must NOT retry
    vi.advanceTimersByTime(5 * 60 * 1000)
    await runDueChecks({ DB: db })
    expect(fetchMock).toHaveBeenCalledTimes(callsAfterFirst)

    // Third cron 61 minutes after initial failure: cooldown expired, WebDAV retries once
    vi.advanceTimersByTime(57 * 60 * 1000)
    await runDueChecks({ DB: db })
    expect(fetchMock).toHaveBeenCalledTimes(callsAfterFirst + 1)
  })

  it('dispatches via global default channels, respects monitor overrides and notificationDisabled, and returns notified=false when unconfigured', async () => {
    const db = createTestD1()
    await applySchemaSql(db)

    const fetchMock = vi.fn().mockResolvedValue(new Response('ok', { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)

    // 1. Monitor created BEFORE any global default exists
    const inheritingMon = await upsertMonitor(db, {
      id: 'inherit-mon',
      name: 'Inherit Mon',
      type: 'http',
      target: 'https://inherit.example.com',
      intervalSec: 300,
      maxRetries: 0,
    })

    // No channels configured yet -> notified must be false and fetch not called
    const noChRes = await applyMonitorOutcome({
      db,
      env: {},
      monitor: inheritingMon,
      up: false,
      ping: 0,
      msg: 'HTTP 500',
      location: 'SJC',
      inMaintenance: false,
      nowSec: 1000,
      timezone: 'UTC',
    })
    expect(noChRes).toEqual({ finalStatus: STATUS.DOWN, notified: false })
    expect(fetchMock).not.toHaveBeenCalled()

    // Now configure a global default channel and an override channel
    const globalCh = await upsertNotificationChannel(db, {
      id: 'ch-global',
      name: 'Global Slack',
      type: 'slack',
      active: true,
      isDefault: false,
      config: { webhookUrl: 'https://hooks.slack.com/services/global' },
    })
    const overrideCh = await upsertNotificationChannel(db, {
      id: 'ch-override',
      name: 'Override Slack',
      type: 'slack',
      active: true,
      isDefault: false,
      config: { webhookUrl: 'https://hooks.slack.com/services/override' },
    })
    await saveGlobalSettings(db, { defaultNotificationChannelIds: [globalCh.id] })

    // Recovery of existing monitor created before global default now dispatches to globalCh
    const latestInheriting = (await getMonitorById(db, inheritingMon.id))!
    const recoverRes = await applyMonitorOutcome({
      db,
      env: {},
      monitor: latestInheriting,
      up: true,
      ping: 25,
      msg: 'HTTP 200 OK',
      location: 'SJC',
      inMaintenance: false,
      nowSec: 1060,
      timezone: 'UTC',
    })
    expect(recoverRes).toEqual({ finalStatus: STATUS.UP, notified: true })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(String(fetchMock.mock.calls[0][0])).toBe('https://hooks.slack.com/services/global')

    // 2. Monitor with custom override sends ONLY to override channel
    const overrideMon = await upsertMonitor(db, {
      id: 'override-mon',
      name: 'Override Mon',
      type: 'http',
      target: 'https://override.example.com',
      intervalSec: 300,
      maxRetries: 0,
      notificationChannelIds: [overrideCh.id],
    })
    const overrideRes = await applyMonitorOutcome({
      db,
      env: {},
      monitor: overrideMon,
      up: false,
      ping: 0,
      msg: 'Timeout',
      location: 'NRT',
      inMaintenance: false,
      nowSec: 1120,
      timezone: 'UTC',
    })
    expect(overrideRes).toEqual({ finalStatus: STATUS.DOWN, notified: true })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(String(fetchMock.mock.calls[1][0])).toBe('https://hooks.slack.com/services/override')

    // 3. Monitor with notificationDisabled = true suppresses global default alerts
    const silentMon = await upsertMonitor(db, {
      id: 'silent-mon',
      name: 'Silent Mon',
      type: 'http',
      target: 'https://silent.example.com',
      intervalSec: 300,
      maxRetries: 0,
      notificationDisabled: true,
    })
    const silentRes = await applyMonitorOutcome({
      db,
      env: {},
      monitor: silentMon,
      up: false,
      ping: 0,
      msg: 'HTTP 502',
      location: 'LAX',
      inMaintenance: false,
      nowSec: 1180,
      timezone: 'UTC',
    })
    expect(silentRes).toEqual({ finalStatus: STATUS.DOWN, notified: false })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})
