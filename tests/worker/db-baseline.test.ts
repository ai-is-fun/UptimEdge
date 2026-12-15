import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { STATUS, type FullBackupPayload } from '@shared/types'
import { ensureSchema, ensureSchemaForDb } from '../../worker/db/migrations'
import {
  deleteMonitor,
  deleteNotificationChannel,
  deleteStatusPage,
  exportFullBackup,
  getActiveMaintenanceMonitorIds,
  getAdminMonitorDetail,
  getChannelsForMonitor,
  getDefaultStatusPage,
  getGlobalSettings,
  getMaintenanceById,
  getMonitorBadgeMetric,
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
} from '../../worker/db/repositories'
import { applySchemaSql, createTestD1 } from '../helpers/d1'

describe('worker/db baseline & migrations', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-06-15T12:00:00Z'))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('initializes matching tables between schema.sql and ensureSchema, handles concurrent calls, and migrates legacy tables', async () => {
    const sqlDb = createTestD1()
    await applySchemaSql(sqlDb)
    const sqlTables = await sqlDb
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
      )
      .all<{ name: string }>()

    const runtimeDb = createTestD1()
    // Verify concurrent ensureSchema calls do not race
    await Promise.all([
      ensureSchema({ DB: runtimeDb }),
      ensureSchema({ DB: runtimeDb }),
      ensureSchemaForDb(runtimeDb),
    ])

    const runtimeTables = await runtimeDb
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
      )
      .all<{ name: string }>()

    expect(runtimeTables.results.map((r) => r.name)).toEqual(sqlTables.results.map((r) => r.name))

    const defaultPage = await getDefaultStatusPage(runtimeDb)
    expect(defaultPage?.slug).toBe('default')

    // Verify legacy monitors table without pinned, last_push_at, retry_interval_sec, notification_disabled upgrades cleanly
    const legacyDb = createTestD1()
    await legacyDb.exec(`
      CREATE TABLE settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
      CREATE TABLE notification_channels (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        type TEXT NOT NULL,
        active INTEGER NOT NULL DEFAULT 1,
        is_default INTEGER NOT NULL DEFAULT 0,
        config_json TEXT NOT NULL DEFAULT '{}',
        created_at INTEGER NOT NULL
      );
      INSERT INTO notification_channels (id, name, type, active, is_default, config_json, created_at)
      VALUES ('legacy-default-ch', 'Legacy TG', 'telegram', 1, 1, '{}', 1700000000);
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
      INSERT INTO monitors (id, name, type, push_token, last_checked_at, created_at, updated_at)
      VALUES ('legacy-push', 'Legacy Push', 'push', 'tok123', 1700000000, 1700000000, 1700000000);
    `)
    await ensureSchema({ DB: legacyDb })
    const cols = await legacyDb.prepare('PRAGMA table_info(monitors)').all<{ name: string }>()
    const colNames = cols.results.map((c) => c.name)
    expect(colNames).toContain('pinned')
    expect(colNames).toContain('last_push_at')
    expect(colNames).toContain('retry_interval_sec')
    expect(colNames).toContain('notification_disabled')

    const migratedPush = await getMonitorById(legacyDb, 'legacy-push')
    expect(migratedPush?.lastPushAt).toBe(1700000000)
    expect(migratedPush?.notificationDisabled).toBe(false)
    expect((await getGlobalSettings(legacyDb)).defaultNotificationChannelIds).toEqual([
      'legacy-default-ch',
    ])
  })

  it('handles monitor CRUD, dynamic global defaults, overrides, notificationDisabled, pinning, and cascading cleanup', async () => {
    const db = createTestD1()
    await applySchemaSql(db)

    // Monitor created BEFORE any global default channel exists
    const m1 = await upsertMonitor(db, {
      name: 'API Gateway',
      type: 'http',
      groupName: 'Core',
      target: 'https://api.example.com/health',
      intervalSec: 60,
    })
    expect(m1.notificationChannelIds).toEqual([])
    expect(m1.notificationDisabled).toBe(false)
    expect(await getChannelsForMonitor(db, m1.id)).toEqual([])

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

    // Global default channel now applies dynamically to existing monitor m1
    expect((await getGlobalSettings(db)).defaultNotificationChannelIds).toEqual([defaultCh.id])
    expect((await getChannelsForMonitor(db, m1.id)).map((c) => c.id)).toEqual([defaultCh.id])

    const m2 = await upsertMonitor(db, {
      name: 'Cron Push',
      type: 'push',
      groupName: 'Core',
      intervalSec: 300,
      notificationChannelIds: [defaultCh.id, inactiveCh.id],
    })
    const m3OverrideInactive = await upsertMonitor(db, {
      name: 'Override Inactive',
      type: 'http',
      target: 'https://inactive-override.example.com',
      intervalSec: 300,
      notificationChannelIds: [inactiveCh.id],
    })
    const m4Disabled = await upsertMonitor(db, {
      name: 'Silent Monitor',
      type: 'http',
      target: 'https://silent.example.com',
      intervalSec: 300,
      notificationDisabled: true,
      notificationChannelIds: [defaultCh.id],
    })

    expect(m2.pushToken).toMatch(/^[0-9a-f]{24}$/)
    expect(m4Disabled.notificationDisabled).toBe(true)
    expect(m4Disabled.notificationChannelIds).toEqual([])

    await upsertStatusPage(db, {
      slug: 'default',
      title: 'Status',
      isDefault: true,
      groups: [{ name: 'Core', monitorIds: [m1.id, m2.id] }],
    })
    const mnt = await upsertMaintenance(db, {
      title: 'Maint',
      body: 'Rolling update',
      monitorIds: [m1.id, m2.id],
      startAt: 1000,
    })

    // Only active channels should be returned for monitor dispatch
    const m2ActiveChannels = await getChannelsForMonitor(db, m2.id)
    expect(m2ActiveChannels.map((c) => c.id)).toEqual([defaultCh.id])

    // Monitor with an inactive override must NOT fall back to global defaults
    expect(await getChannelsForMonitor(db, m3OverrideInactive.id)).toEqual([])

    // Monitor with notificationDisabled = true suppresses global defaults
    expect(await getChannelsForMonitor(db, m4Disabled.id)).toEqual([])

    // Global settings update syncs channel isDefault flags
    await saveGlobalSettings(db, { defaultNotificationChannelIds: [inactiveCh.id] })
    expect((await getGlobalSettings(db)).defaultNotificationChannelIds).toEqual([inactiveCh.id])
    await saveGlobalSettings(db, { defaultNotificationChannelIds: [defaultCh.id] })

    await toggleMonitorPinned(db, m2.id, true)
    const listed = await listMonitors(db)
    expect(listed[0].id).toBe(m2.id)

    await toggleMonitorActive(db, m1.id, false)
    expect((await getMonitorById(db, m1.id))?.active).toBe(false)

    // Deleting m1 must clean up status_pages.groups_json and maintenances.monitor_ids_json
    await deleteMonitor(db, m1.id)
    expect(await getMonitorById(db, m1.id)).toBeNull()
    const defaultPageAfter = await getDefaultStatusPage(db)
    expect(defaultPageAfter?.groups[0].monitorIds).toEqual([m2.id])
    expect((await getMaintenanceById(db, mnt.id))?.monitorIds).toEqual([m2.id])

    await deleteNotificationChannel(db, defaultCh.id)
    expect(await getChannelsForMonitor(db, m2.id)).toEqual([])
    expect((await getGlobalSettings(db)).defaultNotificationChannelIds).toEqual([])
  })

  it('records heartbeats, avoids cross-monitor leakage, and computes overview, detail, and badge stats', async () => {
    const db = createTestD1()
    await applySchemaSql(db)

    const mon = await upsertMonitor(db, {
      id: 'web-edge',
      name: 'Web Edge',
      type: 'http',
      target: 'https://example.com',
      intervalSec: 60,
    })
    const other = await upsertMonitor(db, {
      id: 'other-mon',
      name: 'Other',
      type: 'http',
      target: 'https://other.example.com',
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
    await recordCheckOutcome(db, {
      monitorId: other.id,
      heartbeatStatus: STATUS.DOWN,
      nextMonitorStatus: STATUS.DOWN,
      nextRetryCount: 1,
      important: true,
      ping: 0,
      msg: 'Timeout',
      location: 'LAX',
      checkedAt: nowSec,
      duration: 0,
      statusChanged: true,
      countInStats: true,
    })

    // Overview bundle scoped only to requested monitor
    const { adminItems, publicMap } = await getMonitorOverviewBundle(db, [mon], 10)
    expect(adminItems).toHaveLength(1)
    expect(adminItems[0].uptime24h).toBe(66.67)
    expect(adminItems[0].uptime30d).toBe(66.67)
    expect(adminItems[0].avgPing24h).toBe(150)
    expect(adminItems[0].latestPing).toBe(200)
    expect(adminItems[0].latestLocation).toBe('NRT')
    expect(publicMap.get(mon.id)?.heartbeats).toHaveLength(3)
    expect(publicMap.has(other.id)).toBe(false)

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

    const refreshedMon = (await getMonitorById(db, mon.id))!
    expect(await getMonitorBadgeMetric(db, refreshedMon, 'status')).toEqual({
      kind: 'status',
      status: STATUS.UP,
    })
    expect(await getMonitorBadgeMetric(db, refreshedMon, 'ping')).toEqual({
      kind: 'ping',
      ping: 200,
    })
    expect(await getMonitorBadgeMetric(db, refreshedMon, 'uptime24h')).toEqual({
      kind: 'uptime',
      value: 66.67,
    })
    expect(await getMonitorBadgeMetric(db, refreshedMon, 'uptime30d')).toEqual({
      kind: 'uptime',
      value: 66.67,
    })
  })

  it('manages status pages, reassigns default on delete, and handles redacted vs full backup roundtrips', async () => {
    const db = createTestD1()
    await applySchemaSql(db)

    await saveGlobalSettings(db, {
      timezone: 'Asia/Shanghai',
      heartbeatRetentionDays: 30,
      defaultNotificationChannelIds: ['ch-secret-ref'],
      groupOrder: ['Core'],
      pinnedGroups: ['Core'],
      webdav: {
        url: 'https://dav.example.com/backups',
        username: 'admin',
        password: 'plain-webdav-password',
      },
    })

    const tgPlain = await upsertNotificationChannel(db, {
      id: 'ch-plain',
      name: 'Plain TG',
      type: 'telegram',
      config: { botToken: 'raw-bot-token', chatId: '100' },
    })
    await upsertNotificationChannel(db, {
      id: 'ch-secret-ref',
      name: 'Secret Ref TG',
      type: 'telegram',
      isDefault: true,
      config: { botToken: '${TG_BOT_TOKEN}', chatId: '100' },
    })

    const mon = await upsertMonitor(db, {
      id: 'core-api',
      name: 'Core API',
      type: 'http',
      groupName: 'Core',
      target: 'https://api.example.com',
      intervalSec: 300,
      config: {
        headers: {
          Authorization: 'Bearer raw-api-token',
          'X-Ref': '${API_SECRET}',
        },
      },
      notificationChannelIds: [tgPlain.id],
    })
    const pushMon = await upsertMonitor(db, {
      id: 'push-job',
      name: 'Push Job',
      type: 'push',
      groupName: 'Core',
      intervalSec: 300,
      notificationDisabled: true,
    })

    await upsertStatusPage(db, {
      slug: 'default',
      title: 'Default Page',
      isDefault: true,
      published: true,
      password: 'page-secret-password',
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

    // Deleting the default status page reassigns default to the remaining page
    await deleteStatusPage(db, 'internal')
    const afterDeletePages = await listStatusPages(db)
    expect(afterDeletePages.find((p) => p.slug === 'default')?.isDefault).toBe(true)
    expect((await getGlobalSettings(db)).defaultStatusPageSlug).toBe('default')

    const nowSec = Math.floor(Date.now() / 1000)
    await upsertMaintenance(db, {
      id: 'mnt-active',
      title: 'DB Upgrade',
      body: 'Scheduled upgrade',
      statusPageSlug: 'default',
      monitorIds: [mon.id],
      startAt: nowSec - 60,
      endAt: nowSec + 600,
      color: 'amber',
    })

    const activeIds = await getActiveMaintenanceMonitorIds(db, nowSec)
    expect(activeIds.has(mon.id)).toBe(true)
    expect((await listMaintenances(db, 'default')).map((m) => m.id)).toEqual(['mnt-active'])

    // Default export redacts plaintext passwords, push tokens, and inline headers while keeping ${SECRET} references
    const redactedBackup = await exportFullBackup(db)
    expect(redactedBackup.redacted).toBe(true)
    expect(redactedBackup.settings.defaultNotificationChannelIds).toEqual(['ch-secret-ref'])
    expect(redactedBackup.settings.webdav.password).toBe('')
    expect(redactedBackup.statusPages[0].password).toBe('')
    expect(
      redactedBackup.notificationChannels.find((c) => c.id === 'ch-plain')?.config.botToken
    ).toBe('')
    expect(
      redactedBackup.notificationChannels.find((c) => c.id === 'ch-secret-ref')?.config.botToken
    ).toBe('${TG_BOT_TOKEN}')
    expect(redactedBackup.monitors.find((m) => m.id === 'push-job')?.pushToken).toBe('')
    expect(redactedBackup.monitors.find((m) => m.id === 'push-job')?.notificationDisabled).toBe(
      true
    )
    expect(
      redactedBackup.monitors.find((m) => m.id === 'core-api')?.config.headers?.Authorization
    ).toBe('')
    expect(
      redactedBackup.monitors.find((m) => m.id === 'core-api')?.config.headers?.['X-Ref']
    ).toBe('${API_SECRET}')

    // Importing redacted backup back into existing DB preserves existing secrets & push tokens
    await importFullBackup(db, redactedBackup)
    expect((await getGlobalSettings(db)).webdav.password).toBe('plain-webdav-password')
    expect((await getDefaultStatusPage(db))?.password).toBe('page-secret-password')
    expect((await getMonitorById(db, 'push-job'))?.pushToken).toBe(pushMon.pushToken)
    expect((await getMonitorById(db, 'push-job'))?.notificationDisabled).toBe(true)
    expect((await getMonitorById(db, 'core-api'))?.config.headers?.Authorization).toBe(
      'Bearer raw-api-token'
    )

    // Full export with includeSecrets keeps plaintext secrets and push tokens for lossless disaster recovery
    const fullBackup = await exportFullBackup(db, { includeSecrets: true })
    expect(fullBackup.redacted).toBe(false)
    expect(fullBackup.settings.webdav.password).toBe('plain-webdav-password')
    expect(fullBackup.monitors.find((m) => m.id === 'push-job')?.pushToken).toBe(pushMon.pushToken)
    expect(
      fullBackup.monitors.find((m) => m.id === 'core-api')?.config.headers?.Authorization
    ).toBe('Bearer raw-api-token')

    const restoredDb = createTestD1()
    await applySchemaSql(restoredDb)
    await importFullBackup(restoredDb, fullBackup)

    expect((await getGlobalSettings(restoredDb)).timezone).toBe('Asia/Shanghai')
    expect((await getGlobalSettings(restoredDb)).defaultNotificationChannelIds).toEqual([
      'ch-secret-ref',
    ])
    expect((await getGlobalSettings(restoredDb)).webdav.password).toBe('plain-webdav-password')
    expect((await getMonitorById(restoredDb, 'push-job'))?.notificationDisabled).toBe(true)
    expect((await listMonitors(restoredDb)).map((m) => m.id)).toEqual(['core-api', 'push-job'])
    expect((await listStatusPages(restoredDb)).map((p) => p.slug)).toEqual(['default'])
    expect((await listMaintenances(restoredDb)).map((m) => m.id)).toEqual(['mnt-active'])

    // Legacy backup without settings.defaultNotificationChannelIds derives global defaults from channel.isDefault
    const legacyBackupDb = createTestD1()
    await applySchemaSql(legacyBackupDb)
    await importFullBackup(legacyBackupDb, {
      schemaVersion: 1,
      settings: { timezone: 'UTC' } as unknown as FullBackupPayload['settings'],
      notificationChannels: [
        {
          id: 'legacy-ch',
          name: 'Legacy Slack',
          type: 'slack',
          active: true,
          isDefault: true,
          config: { webhookUrl: 'https://hooks.slack.com/legacy' },
          createdAt: 1000,
        },
      ],
      monitors: [
        {
          id: 'legacy-mon',
          name: 'Legacy Mon',
          type: 'http',
          active: true,
          groupName: '',
          sortOrder: 0,
          pinned: false,
          intervalSec: 60,
          retryIntervalSec: null,
          timeoutMs: 10000,
          maxRetries: 1,
          retryCount: 0,
          currentStatus: STATUS.PENDING,
          lastCheckedAt: 0,
          lastStatusChangeAt: 0,
          lastPushAt: 0,
          target: 'https://legacy.example.com',
          pushToken: null,
          config: {},
          notificationChannelIds: [],
          notificationDisabled: false,
          createdAt: 1000,
          updatedAt: 1000,
        },
      ],
    })
    expect((await getGlobalSettings(legacyBackupDb)).defaultNotificationChannelIds).toEqual([
      'legacy-ch',
    ])
    expect((await getChannelsForMonitor(legacyBackupDb, 'legacy-mon')).map((c) => c.id)).toEqual([
      'legacy-ch',
    ])
  })
})
