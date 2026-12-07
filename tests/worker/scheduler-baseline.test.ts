import { afterEach, describe, expect, it, vi } from 'vitest'
import { STATUS, type MonitorRecord } from '@shared/types'
import { getMonitorById, upsertMonitor, upsertNotificationChannel } from '../../worker/db/queries'
import { applyMonitorOutcome, isPullMonitorDue, isPushMonitorOverdue } from '../../worker/scheduler'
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
    timeoutMs: 10000,
    maxRetries: 1,
    retryCount: 0,
    currentStatus: STATUS.PENDING,
    lastCheckedAt: 0,
    lastStatusChangeAt: 0,
    target: 'https://example.com',
    pushToken: null,
    config: {},
    notificationChannelIds: [],
    createdAt: 1000,
    updatedAt: 1000,
    ...overrides,
  }
}

describe('worker/scheduler baseline', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('evaluates pull and push monitor schedules accurately', () => {
    expect(isPullMonitorDue(makeMonitorStub({ type: 'push' }), 2000)).toBe(false)
    expect(isPullMonitorDue(makeMonitorStub({ intervalSec: 300, lastCheckedAt: 1705 }), 2000)).toBe(
      true
    )
    expect(isPullMonitorDue(makeMonitorStub({ intervalSec: 300, lastCheckedAt: 1706 }), 2000)).toBe(
      false
    )
    expect(
      isPullMonitorDue(makeMonitorStub({ intervalSec: 300, lastCheckedAt: 1999 }), 2000, true)
    ).toBe(true)

    expect(isPushMonitorOverdue(makeMonitorStub({ type: 'http', lastCheckedAt: 100 }), 2000)).toBe(
      false
    )
    expect(isPushMonitorOverdue(makeMonitorStub({ type: 'push', lastCheckedAt: 0 }), 2000)).toBe(
      false
    )
    expect(
      isPushMonitorOverdue(
        makeMonitorStub({ type: 'push', intervalSec: 300, lastCheckedAt: 1685 }),
        2000
      )
    ).toBe(false)
    expect(
      isPushMonitorOverdue(
        makeMonitorStub({ type: 'push', intervalSec: 300, lastCheckedAt: 1684 }),
        2000
      )
    ).toBe(true)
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

    // 1. Initial UP check: transitions to UP, no alert dispatched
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

    // 2. First failure: enters PENDING debounce without notifying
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

    // 3. Second consecutive failure: exceeds maxRetries, transitions to DOWN and notifies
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

    // 4. Subsequent DOWN check does not spam duplicate alert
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

    // 5. Recovery UP from DOWN notifies once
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
})
