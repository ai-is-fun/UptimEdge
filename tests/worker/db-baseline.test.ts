import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { STATUS } from '@shared/types'
import {
  deleteMonitor,
  deleteNotificationChannel,
  exportFullBackup,
  getActiveMaintenanceMonitorIds,
  getAdminMonitorDetail,
  getChannelsForMonitor,
  getDefaultStatusPage,
  getGlobalSettings,
  getMonitorById,
  getMonitorOverviewBundle,
  importFullBackup,
  listMaintenances,
  listMonitors,
  listStatusPages,
  recordCheckOutcome,
  saveGlobalSettings,
  toggleMonitorActive,
  toggleMonitorPinned,
  upsertMaintenance,
  upsertMonitor,
  upsertNotificationChannel,
  upsertStatusPage,
} from '../../worker/db/queries'
import { applySchemaSql, createTestD1 } from '../helpers/d1'

describe('worker/db baseline', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-06-15T12:00:00Z'))
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.resetModules()
  })

  it('initializes matching tables between schema.sql and ensureSchema, and migrates legacy monitors missing pinned', async () => {
    const sqlDb = createTestD1()
    await applySchemaSql(sqlDb)
    const sqlTables = await sqlDb
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
      )
      .all<{ name: string }>()

    vi.resetModules()
    const { ensureSchema } = await import('../../worker/db/schema')
    const runtimeDb = createTestD1()
    await ensureSchema({ DB: runtimeDb })
    const runtimeTables = await runtimeDb
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
      )
      .all<{ name: string }>()

    expect(runtimeTables.results.map((r) => r.name)).toEqual(sqlTables.results.map((r) => r.name))

    const defaultPage = await getDefaultStatusPage(runtimeDb)
    expect(defaultPage?.slug).toBe('default')

    // Verify legacy monitors table without `pinned` gets altered cleanly
    vi.resetModules()
    const { ensureSchema: ensureLegacy } = await import('../../worker/db/schema')
    const legacyDb = createTestD1()
    await legacyDb.exec(`
      CREATE TABLE monitors (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        type TEXT NOT NULL DEFAULT 'http',
        active INTEGER NOT NULL DEFAULT 1,
        group_name TEXT NOT NULL DEFAULT '',
        sort_order INTEGER NOT NULL DEFAULT 0,
        interval_sec INTEGER NOT NULL DEFAULT 3600,
        timeout_ms INTEGER NOT NULL DEFAULT 10000,
        max_retries INTEGER NOT NULL DEFAULT 1,
        retry_count INTEGER NOT NULL DEFAULT 0,
        current_status INTEGER NOT NULL DEFAULT 2,
        last_checked_at INTEGER NOT NULL DEFAULT 0,
        last_status_change_at INTEGER NOT NULL DEFAULT 0,
        target TEXT NOT NULL DEFAULT '',
        push_token TEXT UNIQUE,
        config_json TEXT NOT NULL DEFAULT '{}',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
    `)
    await ensureLegacy({ DB: legacyDb })
    const cols = await legacyDb.prepare('PRAGMA table_info(monitors)').all<{ name: string }>()
    expect(cols.results.some((c) => c.name === 'pinned')).toBe(true)
  })

  it('handles monitor CRUD, default channel binding, pinning, and cascading delete', async () => {
    const db = createTestD1()
    await applySchemaSql(db)

    const defaultCh = await upsertNotificationChannel(db, {
      name: 'Default TG',
      type: 'telegram',
      active: true,
      isDefault: true,
      config: { botToken: '${TG_TOKEN}', chatId: '123' },
    })
    const inactiveCh = await upsertNotificationChannel(db, {
      name: 'Disabled Slack',
      type: 'slack',
      active: false,
      isDefault: false,
      config: { webhookUrl: 'https://hooks.slack.com/test' },
    })

    const m1 = await upsertMonitor(db, {
      name: 'API Gateway',
      type: 'http',
      groupName: 'Core',
      target: 'https://api.example.com/health',
      intervalSec: 60,
    })
    const m2 = await upsertMonitor(db, {
      name: 'Cron Push',
      type: 'push',
      groupName: 'Core',
      intervalSec: 300,
      notificationChannelIds: [defaultCh.id, inactiveCh.id],
    })

    expect(m1.notificationChannelIds).toEqual([defaultCh.id])
    expect(m2.pushToken).toMatch(/^[0-9a-f]{24}$/)

    // Only active channels should be returned for monitor dispatch
    const m2ActiveChannels = await getChannelsForMonitor(db, m2.id)
    expect(m2ActiveChannels.map((c) => c.id)).toEqual([defaultCh.id])

    await toggleMonitorPinned(db, m2.id, true)
    const listed = await listMonitors(db)
    expect(listed.map((m) => m.id)).toEqual([m2.id, m1.id])

    await toggleMonitorActive(db, m1.id, false)
    expect((await getMonitorById(db, m1.id))?.active).toBe(false)

    await deleteMonitor(db, m1.id)
    expect(await getMonitorById(db, m1.id)).toBeNull()

    await deleteNotificationChannel(db, defaultCh.id)
    expect(await getChannelsForMonitor(db, m2.id)).toEqual([])
  })

  it('records heartbeats and computes overview & detail stats accurately', async () => {
    const db = createTestD1()
    await applySchemaSql(db)

    const mon = await upsertMonitor(db, {
      id: 'web-edge',
      name: 'Web Edge',
      type: 'http',
      target: 'https://example.com',
      intervalSec: 60,
    })

    const nowSec = Math.floor(Date.now() / 1000)
    await recordCheckOutcome(db, {
      monitorId: mon.id,
      heartbeatStatus: STATUS.UP,
      nextMonitorStatus: STATUS.UP,
      nextRetryCount: 0,
      important: true,
      ping: 100,
      msg: 'HTTP 200 OK',
      location: 'SJC',
      checkedAt: nowSec - 120,
      duration: 0,
      statusChanged: true,
      countInStats: true,
    })
    await recordCheckOutcome(db, {
      monitorId: mon.id,
      heartbeatStatus: STATUS.DOWN,
      nextMonitorStatus: STATUS.DOWN,
      nextRetryCount: 2,
      important: true,
      ping: 0,
      msg: 'HTTP 502',
      location: 'SJC',
      checkedAt: nowSec - 60,
      duration: 60,
      statusChanged: true,
      countInStats: true,
    })
    await recordCheckOutcome(db, {
      monitorId: mon.id,
      heartbeatStatus: STATUS.UP,
      nextMonitorStatus: STATUS.UP,
      nextRetryCount: 0,
      important: true,
      ping: 200,
      msg: 'HTTP 200 OK',
      location: 'NRT',
      checkedAt: nowSec,
      duration: 60,
      statusChanged: true,
      countInStats: true,
    })

    const { adminItems, publicMap } = await getMonitorOverviewBundle(db, [mon], 10)
    expect(adminItems).toHaveLength(1)
    expect(adminItems[0].uptime24h).toBe(66.67)
    expect(adminItems[0].uptime30d).toBe(66.67)
    expect(adminItems[0].avgPing24h).toBe(150)
    expect(adminItems[0].latestPing).toBe(200)
    expect(adminItems[0].latestLocation).toBe('NRT')
    expect(publicMap.get(mon.id)?.heartbeats).toHaveLength(3)

    const detail = await getAdminMonitorDetail(db, mon.id)
    expect(detail?.uptime7d).toBe(66.67)
    expect(detail?.importantEvents).toHaveLength(3)
    expect(detail?.dailyStats[0]).toMatchObject({
      totalChecks: 3,
      upChecks: 2,
      downChecks: 1,
      pingMin: 100,
      pingMax: 200,
      pingSum: 300,
      pingCount: 2,
    })
  })

  it('manages status pages, maintenances, and full backup export/import roundtrip', async () => {
    const db = createTestD1()
    await applySchemaSql(db)

    await saveGlobalSettings(db, {
      timezone: 'Asia/Shanghai',
      heartbeatRetentionDays: 30,
      homePageMode: 'status',
      groupOrder: ['Core'],
      pinnedGroups: ['Core'],
    })

    const mon = await upsertMonitor(db, {
      id: 'core-api',
      name: 'Core API',
      type: 'http',
      groupName: 'Core',
      target: 'https://api.example.com',
      intervalSec: 300,
    })

    await upsertStatusPage(db, {
      slug: 'default',
      title: 'Default Page',
      isDefault: true,
      published: true,
    })
    await upsertStatusPage(db, {
      slug: 'internal',
      title: 'Internal Ops',
      isDefault: true,
      published: false,
      groups: [{ name: 'Core', monitorIds: [mon.id] }],
    })

    const pages = await listStatusPages(db)
    expect(pages.find((p) => p.slug === 'internal')?.isDefault).toBe(true)
    expect(pages.find((p) => p.slug === 'default')?.isDefault).toBe(false)

    const nowSec = Math.floor(Date.now() / 1000)
    await upsertMaintenance(db, {
      id: 'mnt-active',
      title: 'DB Upgrade',
      body: 'Scheduled upgrade',
      statusPageSlug: 'internal',
      monitorIds: [mon.id],
      startAt: nowSec - 60,
      endAt: nowSec + 600,
      color: 'amber',
    })
    await upsertMaintenance(db, {
      id: 'mnt-future',
      title: 'Future Window',
      body: 'Later',
      statusPageSlug: '',
      monitorIds: [mon.id],
      startAt: nowSec + 3600,
      endAt: nowSec + 7200,
      color: 'blue',
    })

    const activeIds = await getActiveMaintenanceMonitorIds(db, nowSec)
    expect(activeIds.has(mon.id)).toBe(true)
    expect((await listMaintenances(db, 'default')).map((m) => m.id)).toEqual(['mnt-future'])

    const backup = await exportFullBackup(db)
    expect(backup.schemaVersion).toBe(1)

    const restoredDb = createTestD1()
    await applySchemaSql(restoredDb)
    await importFullBackup(restoredDb, backup)

    expect((await getGlobalSettings(restoredDb)).timezone).toBe('Asia/Shanghai')
    expect((await listMonitors(restoredDb)).map((m) => m.id)).toEqual(['core-api'])
    expect((await listStatusPages(restoredDb)).map((p) => p.slug)).toEqual(['internal', 'default'])
    expect((await listMaintenances(restoredDb)).map((m) => m.id)).toEqual([
      'mnt-future',
      'mnt-active',
    ])
  })
})
