import { beforeEach, describe, expect, it } from 'vitest'
import type { FullBackupPayload } from '@shared/types'
import { app } from '../../worker/app'
import { getMonitorById, listMaintenances, listStatusPages } from '../../worker/db/repositories'
import type { Env } from '../../worker/env'
import { createTestD1 } from '../helpers/d1'

describe('worker/app Hono API routes', () => {
  let db: D1Database
  let env: Env

  beforeEach(() => {
    db = createTestD1()
    env = {
      DB: db,
      ADMIN_PASSWORD: 'admin-secret-password',
      TG_BOT_TOKEN: 'resolved-tg-secret',
    }
  })

  async function req(path: string, init: RequestInit = {}, overrideEnv = env): Promise<Response> {
    return app.fetch(new Request(`https://status.example.com${path}`, init), overrideEnv)
  }

  function adminHeaders(extra: Record<string, string> = {}): Record<string, string> {
    return {
      Authorization: 'Bearer admin-secret-password',
      'Content-Type': 'application/json',
      ...extra,
    }
  }

  it('handles admin auth status, cookie login/logout, 401 guard, and malformed encoding as 400', async () => {
    const unconfiguredRes = await req('/api/admin/status', {}, { DB: db })
    expect(unconfiguredRes.status).toBe(200)
    expect(await unconfiguredRes.json()).toEqual({
      configured: false,
      authenticated: false,
      secretKeys: [],
    })

    const denied = await req('/api/admin/dashboard')
    expect(denied.status).toBe(401)

    const badLogin = await req('/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'wrong' }),
    })
    expect(badLogin.status).toBe(401)

    const goodLogin = await req('/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'admin-secret-password' }),
    })
    expect(goodLogin.status).toBe(200)
    const setCookie = goodLogin.headers.get('set-cookie') || ''
    expect(setCookie).toContain('ue_admin_session=')

    const cookieVal = setCookie.split(';')[0]
    const authedStatus = await req('/api/admin/status', {
      headers: { Cookie: `${cookieVal}; broken=%E0%A4%A` },
    })
    expect(authedStatus.status).toBe(200)
    expect(await authedStatus.json()).toEqual({
      configured: true,
      authenticated: true,
      secretKeys: ['TG_BOT_TOKEN'],
    })

    // Malformed percent encoding in path returns 400 rather than 500
    const malformedSlug = await req('/api/status/%E0')
    expect(malformedSlug.status).toBe(400)

    const logoutRes = await req('/api/admin/logout', { method: 'POST' })
    expect(logoutRes.status).toBe(200)
    expect(logoutRes.headers.get('set-cookie')).toContain('Max-Age=0')
  })

  it('enforces CRUD validation, 404 on missing PUT targets, and cascade cleanup on monitor delete', async () => {
    // Missing monitor on PUT returns 404 instead of silently creating a row
    const missingPut = await req('/api/admin/monitors/non-existent', {
      method: 'PUT',
      headers: adminHeaders(),
      body: JSON.stringify({ name: 'Ghost', type: 'http', target: 'https://example.com' }),
    })
    expect(missingPut.status).toBe(404)

    // Invalid interval returns 400 via Zod
    const badInterval = await req('/api/admin/monitors', {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify({ name: 'Bad', type: 'http', intervalSec: 15 }),
    })
    expect(badInterval.status).toBe(400)

    // Create two monitors
    const c1 = await req('/api/admin/monitors', {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify({
        id: 'api-one',
        name: 'API One',
        type: 'http',
        target: 'https://one.example.com',
        intervalSec: 60,
      }),
    })
    expect(c1.status).toBe(201)

    const c2 = await req('/api/admin/monitors', {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify({
        id: 'api-two',
        name: 'API Two',
        type: 'http',
        target: 'https://two.example.com',
        intervalSec: 60,
      }),
    })
    expect(c2.status).toBe(201)

    // Attach both monitors to default status page and a maintenance notice
    await req('/api/admin/status-pages/default', {
      method: 'PUT',
      headers: adminHeaders(),
      body: JSON.stringify({
        title: 'Status',
        groups: [{ name: 'Core', monitorIds: ['api-one', 'api-two'] }],
      }),
    })

    await req('/api/admin/maintenances', {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify({
        title: 'Upgrade',
        body: 'Maintenance body',
        monitorIds: ['api-one', 'api-two'],
        startAt: 1700000000,
      }),
    })

    // Delete api-one and confirm references are cleaned
    const delRes = await req('/api/admin/monitors/api-one', {
      method: 'DELETE',
      headers: adminHeaders(),
    })
    expect(delRes.status).toBe(200)

    const pages = await listStatusPages(db)
    expect(pages[0].groups[0].monitorIds).toEqual(['api-two'])
    const maints = await listMaintenances(db)
    expect(maints[0].monitorIds).toEqual(['api-two'])
  })

  it('supports public status ETag, password unlock, unpublished 404, and lightweight /api/incidents', async () => {
    await req('/api/admin/monitors', {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify({
        id: 'pub-api',
        name: 'Public API',
        type: 'http',
        target: 'https://pub.example.com',
        intervalSec: 60,
      }),
    })

    await req('/api/admin/maintenances', {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify({
        title: 'Planned Maintenance',
        body: 'Router upgrade',
        monitorIds: ['pub-api'],
        startAt: 1700000000,
      }),
    })

    // ETag 304 flow on /api/status
    const status1 = await req('/api/status')
    expect(status1.status).toBe(200)
    const etag = status1.headers.get('etag')
    expect(etag).toBeTruthy()
    const status304 = await req('/api/status', { headers: { 'If-None-Match': etag! } })
    expect(status304.status).toBe(304)

    // Lightweight /api/incidents returns monitor id->name map without heartbeats
    const incRes = await req('/api/incidents')
    expect(incRes.status).toBe(200)
    const incBody = (await incRes.json()) as {
      monitors: Array<{ id: string; name: string }>
      maintenances: Array<{ title: string }>
    }
    expect(incBody.monitors).toEqual([{ id: 'pub-api', name: 'Public API' }])
    expect(incBody.maintenances[0].title).toBe('Planned Maintenance')
    expect('summary' in incBody).toBe(false)

    // Create duplicate status page returns 409; draft page rejects unlock with 404
    const dupRes = await req('/api/admin/status-pages', {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify({ slug: 'default', title: 'Duplicate' }),
    })
    expect(dupRes.status).toBe(409)

    const draftRes = await req('/api/admin/status-pages', {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify({
        slug: 'draft-ops',
        title: 'Draft Ops',
        published: false,
        password: 'pw',
      }),
    })
    expect(draftRes.status).toBe(201)

    const unlockDraft = await req('/api/status/draft-ops/unlock', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'pw' }),
    })
    expect(unlockDraft.status).toBe(404)

    // Create published locked status page, test 401 -> unlock -> 200
    await req('/api/admin/status-pages', {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify({
        slug: 'vip',
        title: 'VIP Status',
        published: true,
        password: 'vip-password',
        badgeAuthExempt: false,
        groups: [{ name: 'VIP', monitorIds: ['pub-api'] }],
      }),
    })

    const vipLocked = await req('/api/status/vip', {
      headers: { 'X-UptimEdge-UI': '1' },
    })
    expect(vipLocked.status).toBe(401)
    expect(vipLocked.headers.get('www-authenticate')).toBeNull()

    const unlockVip = await req('/api/status/vip/unlock', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'vip-password' }),
    })
    expect(unlockVip.status).toBe(200)
    const vipCookie = (unlockVip.headers.get('set-cookie') || '').split(';')[0]

    const vipUnlocked = await req('/api/status/vip', { headers: { Cookie: vipCookie } })
    expect(vipUnlocked.status).toBe(200)

    const removedSite = await req('/api/site')
    expect(removedSite.status).toBe(404)
  })

  it('enforces strict per-page badge authorization', async () => {
    await req('/api/admin/monitors', {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify({
        id: 'pub-mon',
        name: 'Public Mon',
        type: 'http',
        target: 'https://pub.example.com',
      }),
    })
    await req('/api/admin/monitors', {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify({
        id: 'secret-mon',
        name: 'Secret Mon',
        type: 'http',
        target: 'https://secret.example.com',
      }),
    })
    await req('/api/admin/monitors', {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify({
        id: 'orphan-mon',
        name: 'Orphan Mon',
        type: 'http',
        target: 'https://orphan.example.com',
      }),
    })

    // Default page only includes pub-mon
    await req('/api/admin/status-pages/default', {
      method: 'PUT',
      headers: adminHeaders(),
      body: JSON.stringify({
        title: 'Public Status',
        groups: [{ name: 'Public', monitorIds: ['pub-mon'] }],
      }),
    })

    // Private locked page includes secret-mon with badgeAuthExempt = false
    await req('/api/admin/status-pages', {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify({
        slug: 'private-ops',
        title: 'Private Ops',
        published: true,
        password: 'ops-password',
        badgeAuthExempt: false,
        groups: [{ name: 'Ops', monitorIds: ['secret-mon'] }],
      }),
    })

    // 1. Public page monitor -> 200
    const bPub = await req('/api/badge?id=pub-mon')
    expect(bPub.status).toBe(200)

    // 2. Orphan monitor not on any published page -> 404 to public, 200 to admin
    expect((await req('/api/badge?id=orphan-mon')).status).toBe(404)
    expect((await req('/api/badge?id=orphan-mon', { headers: adminHeaders() })).status).toBe(200)

    // 3. Locked page monitor with badgeAuthExempt=false -> 401 to public
    expect((await req('/api/badge?id=secret-mon')).status).toBe(401)
    expect((await req('/api/badge?id=secret-mon&page=private-ops')).status).toBe(401)

    // 4. Unlocked page cookie grants badge access
    const unlock = await req('/api/status/private-ops/unlock', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'ops-password' }),
    })
    const cookie = (unlock.headers.get('set-cookie') || '').split(';')[0]
    expect((await req('/api/badge?id=secret-mon', { headers: { Cookie: cookie } })).status).toBe(
      200
    )
  })

  it('updates last_push_at via /api/push/:token and supports redacted vs full backup endpoints', async () => {
    const createPush = await req('/api/admin/monitors', {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify({
        id: 'cron-job',
        name: 'Cron Job',
        type: 'push',
        intervalSec: 300,
      }),
    })
    const createdJson = (await createPush.json()) as { monitor: { pushToken: string } }
    const token = createdJson.monitor.pushToken

    const pushRes = await req(`/api/push/${token}?status=up&msg=Synced&ping=12`)
    expect(pushRes.status).toBe(200)

    const updatedMon = await getMonitorById(db, 'cron-job')
    expect(updatedMon?.lastPushAt).toBeGreaterThan(0)

    // Save WebDAV password and verify /api/admin/backup redacts by default
    await req('/api/admin/backup/webdav/config', {
      method: 'PUT',
      headers: adminHeaders(),
      body: JSON.stringify({
        webdav: {
          url: 'https://dav.example.com/root',
          password: 'super-secret-webdav-pw',
        },
      }),
    })

    const redactedRes = await req('/api/admin/backup', { headers: adminHeaders() })
    expect(redactedRes.status).toBe(200)
    const redactedPayload = (await redactedRes.json()) as FullBackupPayload
    expect(redactedPayload.redacted).toBe(true)
    expect(redactedPayload.settings.webdav.password).toBe('')

    const fullRes = await req('/api/admin/backup?includeSecrets=1', { headers: adminHeaders() })
    const fullPayload = (await fullRes.json()) as FullBackupPayload
    expect(fullPayload.redacted).toBe(false)
    expect(fullPayload.settings.webdav.password).toBe('super-secret-webdav-pw')

    // Re-importing redacted payload preserves DB password
    const importRes = await req('/api/admin/backup/import', {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify(redactedPayload),
    })
    expect(importRes.status).toBe(200)

    const dashRes = await req('/api/admin/dashboard', { headers: adminHeaders() })
    const dashJson = (await dashRes.json()) as {
      settings: { webdav: { password: string } }
    }
    expect(dashJson.settings.webdav.password).toBe('super-secret-webdav-pw')
  })

  it('syncs global default notification settings and persists/clones monitor notificationDisabled state', async () => {
    const ch1Res = await req('/api/admin/notifications', {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify({
        id: 'ch-one',
        name: 'Slack One',
        type: 'slack',
        active: true,
        isDefault: false,
        config: { webhookUrl: 'https://hooks.slack.com/1' },
      }),
    })
    expect(ch1Res.status).toBe(201)

    const ch2Res = await req('/api/admin/notifications', {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify({
        id: 'ch-two',
        name: 'Slack Two',
        type: 'slack',
        active: true,
        isDefault: true,
        config: { webhookUrl: 'https://hooks.slack.com/2' },
      }),
    })
    expect(ch2Res.status).toBe(201)

    // PUT /api/admin/settings updates defaultNotificationChannelIds and syncs channel.isDefault
    const settingsRes = await req('/api/admin/settings', {
      method: 'PUT',
      headers: adminHeaders(),
      body: JSON.stringify({
        defaultNotificationChannelIds: ['ch-one'],
      }),
    })
    expect(settingsRes.status).toBe(200)
    const settingsBody = (await settingsRes.json()) as {
      settings: { defaultNotificationChannelIds: string[] }
    }
    expect(settingsBody.settings.defaultNotificationChannelIds).toEqual(['ch-one'])

    // Create monitor with notificationDisabled: true
    const monCreateRes = await req('/api/admin/monitors', {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify({
        id: 'silent-api',
        name: 'Silent API',
        type: 'http',
        target: 'https://silent.example.com',
        notificationDisabled: true,
        notificationChannelIds: ['ch-one'],
      }),
    })
    expect(monCreateRes.status).toBe(201)
    const monCreateBody = (await monCreateRes.json()) as {
      monitor: { notificationDisabled: boolean; notificationChannelIds: string[] }
    }
    expect(monCreateBody.monitor.notificationDisabled).toBe(true)
    expect(monCreateBody.monitor.notificationChannelIds).toEqual([])

    // Clone preserves notificationDisabled: true
    const cloneRes = await req('/api/admin/monitors/silent-api/clone', {
      method: 'POST',
      headers: adminHeaders(),
    })
    expect(cloneRes.status).toBe(201)
    const cloneBody = (await cloneRes.json()) as {
      monitor: { id: string; notificationDisabled: boolean }
    }
    expect(cloneBody.monitor.notificationDisabled).toBe(true)

    // PUT /api/admin/monitors/:id can re-enable notifications to follow global default
    const monUpdateRes = await req('/api/admin/monitors/silent-api', {
      method: 'PUT',
      headers: adminHeaders(),
      body: JSON.stringify({
        name: 'Silent API',
        type: 'http',
        target: 'https://silent.example.com',
        notificationDisabled: false,
        notificationChannelIds: [],
      }),
    })
    expect(monUpdateRes.status).toBe(200)
    const monUpdateBody = (await monUpdateRes.json()) as {
      monitor: { notificationDisabled: boolean; notificationChannelIds: string[] }
    }
    expect(monUpdateBody.monitor.notificationDisabled).toBe(false)
    expect(monUpdateBody.monitor.notificationChannelIds).toEqual([])

    const dashRes = await req('/api/admin/dashboard', { headers: adminHeaders() })
    const dashJson = (await dashRes.json()) as {
      notificationChannels: Array<{ id: string; isDefault: boolean }>
      settings: { defaultNotificationChannelIds: string[] }
    }
    expect(dashJson.settings.defaultNotificationChannelIds).toEqual(['ch-one'])
    expect(dashJson.notificationChannels.find((c) => c.id === 'ch-one')?.isDefault).toBe(true)
    expect(dashJson.notificationChannels.find((c) => c.id === 'ch-two')?.isDefault).toBe(false)
  })
})
