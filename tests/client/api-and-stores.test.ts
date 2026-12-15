import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, apiRequest, setUnauthorizedHandler } from '@/api'
import { useAuthStore, useDashboardStore, useMonitorsStore } from '@/stores'
import { STATUS, type AdminMonitorOverviewItem } from '@shared/types'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function makeMonitor(overrides: Partial<AdminMonitorOverviewItem>): AdminMonitorOverviewItem {
  return {
    id: 'm1',
    name: 'Monitor 1',
    type: 'http',
    active: true,
    groupName: 'Core',
    sortOrder: 0,
    pinned: false,
    intervalSec: 60,
    retryIntervalSec: null,
    timeoutMs: 10000,
    maxRetries: 1,
    retryCount: 0,
    target: 'https://example.com',
    pushToken: null,
    config: {},
    notificationChannelIds: [],
    notificationDisabled: false,
    currentStatus: STATUS.UP,
    lastCheckedAt: 1700000000,
    lastStatusChangeAt: 1700000000,
    lastPushAt: 0,
    createdAt: 1700000000,
    updatedAt: 1700000000,
    uptime24h: 100,
    uptime30d: 100,
    uptime90d: 100,
    avgPing24h: 20,
    latestPing: 20,
    latestLocation: 'SJC',
    recentHeartbeats: [],
    ...overrides,
  }
}

describe('API client & Pinia stores', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  afterEach(() => {
    setUnauthorizedHandler(null)
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('normalizes ApiError on non-2xx and triggers 401 handler only on protected admin endpoints', async () => {
    const onUnauthorized = vi.fn()
    setUnauthorizedHandler(onUnauthorized)

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url === '/api/admin/login' || url === '/api/admin/status') {
        return jsonResponse({ error: 'Unauthorized' }, 401)
      }
      if (url === '/api/admin/dashboard') {
        return jsonResponse({ error: 'Session expired' }, 401)
      }
      return jsonResponse({ ok: true })
    })
    vi.stubGlobal('fetch', fetchMock)

    await expect(
      apiRequest('/api/admin/login', { method: 'POST', json: { password: 'bad' } })
    ).rejects.toBeInstanceOf(ApiError)
    await expect(apiRequest('/api/admin/status')).rejects.toBeInstanceOf(ApiError)
    expect(onUnauthorized).not.toHaveBeenCalled()

    await expect(apiRequest('/api/admin/dashboard')).rejects.toMatchObject({
      status: 401,
      message: 'Session expired',
    })
    expect(onUnauthorized).toHaveBeenCalledTimes(1)

    await expect(apiRequest('/api/status')).resolves.toEqual({ ok: true })
  })

  it('manages authStore checkStatus, login error codes, and logout store teardown', async () => {
    const dashboardPayload = {
      monitors: [makeMonitor({ id: 'm1', name: 'API' })],
      notificationChannels: [],
      statusPages: [],
      maintenances: [],
      settings: {
        timezone: 'UTC',
        heartbeatRetentionDays: 14,
        defaultStatusPageSlug: 'default',
        defaultNotificationChannelIds: [],
        groupOrder: [],
        pinnedGroups: [],
      },
      secretKeys: ['SECRET_A'],
      globalSitePasswordSet: false,
    }

    let loginStatus = 401
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url === '/api/admin/status') {
          return jsonResponse({ configured: true, authenticated: false, secretKeys: ['SECRET_A'] })
        }
        if (url === '/api/admin/login') {
          if (loginStatus === 401) return jsonResponse({ error: 'Invalid password' }, 401)
          if (loginStatus === 503) return jsonResponse({ error: 'Not configured' }, 503)
          return jsonResponse({ ok: true })
        }
        if (url === '/api/admin/dashboard') return jsonResponse(dashboardPayload)
        if (url.startsWith('/api/admin/monitors/')) {
          return jsonResponse({
            monitor: dashboardPayload.monitors[0],
            uptime24h: 100,
            uptime7d: 100,
            uptime30d: 100,
            uptime90d: 100,
            avgPing24h: 20,
            latestPing: 20,
            latestLocation: 'SJC',
            heartbeats: [],
            importantEvents: [],
            dailyStats: [],
          })
        }
        if (url === '/api/admin/logout') return jsonResponse({ ok: true })
        return jsonResponse({})
      })
    )

    const authStore = useAuthStore()
    const dashboardStore = useDashboardStore()

    expect(await authStore.checkStatus()).toBe(false)
    expect(authStore.configured).toBe(true)
    expect(authStore.authenticated).toBe(false)

    loginStatus = 401
    expect(await authStore.login('wrong')).toBe(false)
    expect(authStore.loginErrorCode).toBe('invalid_password')

    loginStatus = 503
    expect(await authStore.login('wrong')).toBe(false)
    expect(authStore.loginErrorCode).toBe('not_configured')

    loginStatus = 200
    expect(await authStore.login('secret')).toBe(true)
    expect(authStore.authenticated).toBe(true)
    expect(dashboardStore.monitors).toHaveLength(1)

    await authStore.logout()
    expect(authStore.authenticated).toBe(false)
    expect(dashboardStore.monitors).toHaveLength(0)
  })

  it('optimistically updates monitor pin order and rolls back on API failure', async () => {
    const m1 = makeMonitor({ id: 'm1', name: 'Alpha', sortOrder: 0, pinned: false })
    const m2 = makeMonitor({ id: 'm2', name: 'Beta', sortOrder: 1, pinned: false })

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url === '/api/admin/monitors/m2/pin') {
        return jsonResponse({ error: 'Database write failed' }, 500)
      }
      return jsonResponse({ ok: true })
    })
    vi.stubGlobal('fetch', fetchMock)

    const dashboardStore = useDashboardStore()
    const monitorsStore = useMonitorsStore()
    dashboardStore.monitors = [m1, m2]

    await expect(monitorsStore.pinMonitor(m2)).rejects.toBeInstanceOf(ApiError)
    // Rolled back cleanly to original order & unpinned state
    expect(dashboardStore.monitors.map((m) => m.id)).toEqual(['m1', 'm2'])
    expect(dashboardStore.monitors[1].pinned).toBe(false)
  })

  it('syncs defaultNotificationChannelIds and notificationChannels[].isDefault on saveSettings', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input) === '/api/admin/settings') {
          return jsonResponse({
            ok: true,
            settings: {
              timezone: 'UTC',
              heartbeatRetentionDays: 14,
              defaultStatusPageSlug: 'default',
              defaultNotificationChannelIds: ['ch-2'],
              groupOrder: [],
              pinnedGroups: [],
            },
          })
        }
        return jsonResponse({})
      })
    )

    const dashboardStore = useDashboardStore()
    dashboardStore.notificationChannels = [
      {
        id: 'ch-1',
        name: 'Channel 1',
        type: 'slack',
        active: true,
        isDefault: true,
        config: {},
        createdAt: 1000,
      },
      {
        id: 'ch-2',
        name: 'Channel 2',
        type: 'telegram',
        active: true,
        isDefault: false,
        config: {},
        createdAt: 1001,
      },
    ]

    await dashboardStore.saveSettings({ defaultNotificationChannelIds: ['ch-2'] })
    expect(dashboardStore.settings.defaultNotificationChannelIds).toEqual(['ch-2'])
    expect(dashboardStore.notificationChannels.map((c) => [c.id, c.isDefault])).toEqual([
      ['ch-1', false],
      ['ch-2', true],
    ])
  })
})
