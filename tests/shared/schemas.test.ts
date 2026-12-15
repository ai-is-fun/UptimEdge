import { describe, expect, it } from 'vitest'
import {
  createStatusPageSchema,
  fullBackupImportSchema,
  normalizeWebDavConfig,
  testMonitorSchema,
  updateGroupOrderSchema,
  updateSettingsSchema,
  upsertMaintenanceSchema,
  upsertMonitorSchema,
  upsertNotificationChannelSchema,
} from '@shared/schemas'

describe('shared/schemas', () => {
  it('validates monitor creation and dry-run test payloads', () => {
    const valid = upsertMonitorSchema.safeParse({
      name: 'Edge API',
      type: 'http',
      intervalSec: '300',
      retryIntervalSec: 60,
      timeoutMs: 5000,
      maxRetries: 2,
      target: 'https://edge.example.com',
      pushToken: null,
      config: { method: 'GET', headers: { 'x-token': '${API_KEY}' } },
      notificationDisabled: true,
      notificationChannelIds: [],
    })
    expect(valid.success).toBe(true)
    if (valid.success) {
      expect(valid.data.intervalSec).toBe(300)
      expect(valid.data.retryIntervalSec).toBe(60)
      expect(valid.data.notificationDisabled).toBe(true)
    }

    expect(
      upsertMonitorSchema.safeParse({
        name: '   ',
        type: 'http',
      }).success
    ).toBe(false)

    expect(
      upsertMonitorSchema.safeParse({
        name: 'Too Fast',
        type: 'http',
        intervalSec: 30,
      }).success
    ).toBe(false)

    expect(
      testMonitorSchema.safeParse({
        type: 'http',
        target: '   ',
      }).success
    ).toBe(false)

    expect(
      testMonitorSchema.safeParse({
        type: 'push',
      }).success
    ).toBe(true)
  })

  it('validates notification channels, status pages, and maintenance windows', () => {
    expect(
      upsertNotificationChannelSchema.safeParse({
        name: 'Hook',
        type: 'webhook',
        config: {
          url: 'https://hooks.example.com/notify',
          payload: { text: '$MSG', count: 1 },
        },
      }).success
    ).toBe(true)

    const pageRes = createStatusPageSchema.safeParse({
      slug: 'Prod Edge',
      title: 'Production Status',
    })
    expect(pageRes.success).toBe(true)
    if (pageRes.success) {
      expect(pageRes.data.slug).toBe('prod-edge')
    }

    expect(
      upsertMaintenanceSchema.safeParse({
        title: 'Window',
        body: 'Details',
        startAt: 2000,
        endAt: 1500,
      }).success
    ).toBe(false)

    expect(
      upsertMaintenanceSchema.safeParse({
        title: 'Window',
        body: 'Details',
        startAt: 2000,
        endAt: null,
      }).success
    ).toBe(true)
  })

  it('normalizes WebDAV drafts and validates settings and backup import payloads', () => {
    const settingsRes = updateSettingsSchema.safeParse({
      timezone: 'Asia/Shanghai',
      defaultNotificationChannelIds: ['ch_1', 'ch_2'],
    })
    expect(settingsRes.success).toBe(true)
    if (settingsRes.success) {
      expect(settingsRes.data.defaultNotificationChannelIds).toEqual(['ch_1', 'ch_2'])
    }

    const normalized = normalizeWebDavConfig({
      url: ' https://dav.example.com/root ',
      username: ' ops ',
      password: 'pw',
      filenamePrefix: '///prod backup///',
      autoBackupIntervalHours: 12,
      maxBackups: 5,
    })
    expect(normalized.enabled).toBe(true)
    expect(normalized.url).toBe('https://dav.example.com/root')
    expect(normalized.username).toBe('ops')
    expect(normalized.filenamePrefix).toBe('prod-backup')
    expect(normalized.lastBackupAttemptAt).toBe(0)

    expect(
      updateGroupOrderSchema.safeParse({
        groupOrder: ['Core', 'Edge'],
        pinnedGroups: ['Core'],
      }).success
    ).toBe(true)

    expect(fullBackupImportSchema.safeParse({}).success).toBe(false)
    expect(
      fullBackupImportSchema.safeParse({
        schemaVersion: 1,
        monitors: [{ name: 'API', type: 'http', intervalSec: 60, notificationDisabled: true }],
      }).success
    ).toBe(true)

    const legacyBackupRes = fullBackupImportSchema.safeParse({
      schemaVersion: 1,
      settings: { timezone: 'UTC', homePageMode: 'status' },
    })
    expect(legacyBackupRes.success).toBe(true)
    if (legacyBackupRes.success) {
      expect(legacyBackupRes.data.settings).toEqual({ timezone: 'UTC' })
    }
  })
})
