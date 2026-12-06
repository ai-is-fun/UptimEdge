import {
  STATUS,
  type FullBackupPayload,
  type GlobalSettings,
  type MaintenanceRecord,
  type MonitorRecord,
  type NotificationChannel,
  type PublicMonitorInfo,
  type PublicSiteInfoResponse,
  type PublicStatusPageResponse,
  type StatusPageRecord,
  type WebDavBackupConfig,
} from '@shared/types'
import { clampIntervalSec, validateIntervalSec } from '@shared/interval'
import {
  ADMIN_COOKIE_NAME,
  buildCookieHeader,
  createSessionToken,
  getEffectivePagePassword,
  getPageCookieName,
  isAdminAuthenticated,
  isAdminConfigured,
  isPageAuthenticated,
  timingSafeEqual,
  verifyPasswordCandidate,
} from './auth'
import { executeMonitorCheck, getWorkerLocation } from './checker'
import {
  clearMonitorHeartbeats,
  deleteMaintenance,
  deleteMonitor,
  deleteNotificationChannel,
  deleteStatusPage,
  exportFullBackup,
  getActiveMaintenanceMonitorIds,
  getAdminMonitorDetail,
  getDefaultStatusPage,
  getGlobalSettings,
  getMonitorById,
  getMonitorByPushToken,
  getMonitorOverviewBundle,
  getStatusPageBySlug,
  importFullBackup,
  listMaintenances,
  listMonitors,
  listNotificationChannels,
  listStatusPages,
  reorderMonitors,
  saveGlobalSettings,
  toggleMonitorActive,
  toggleMonitorPinned,
  updateWebDavBackupStatus,
  upsertMaintenance,
  upsertMonitor,
  upsertNotificationChannel,
  upsertStatusPage,
  type UpsertMonitorInput,
} from './db/queries'
import { ensureSchema } from './db/schema'
import { listCustomSecretKeys, type Env } from './env'
import {
  deleteWebDavBackup,
  downloadWebDavBackup,
  listWebDavBackups,
  sanitizeFilenamePrefix,
  testWebDavConnection,
  uploadBackupToWebDav,
} from './webdav'
import { buildNotificationVars, sendChannelNotification } from './notifier'
import { applyMonitorOutcome, runDueChecks } from './scheduler'

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-UptimEdge-UI',
}

function json(data: unknown, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers)
  if (!headers.has('content-type')) {
    headers.set('content-type', 'application/json; charset=utf-8')
  }
  return new Response(JSON.stringify(data), { ...init, headers })
}

async function readJson<T>(request: Request): Promise<T | null> {
  try {
    return (await request.json()) as T
  } catch {
    return null
  }
}

async function computeEtag(body: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(body))
  return (
    '"' +
    Array.from(new Uint8Array(digest).slice(0, 12))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('') +
    '"'
  )
}

// ---------------------------------------------------------------------------
// Public Push Heartbeat Receiver: GET/POST /api/push/:token
// ---------------------------------------------------------------------------

async function handlePushHeartbeat(
  request: Request,
  url: URL,
  token: string,
  env: Env
): Promise<Response> {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS })
  }
  const db = await ensureSchema(env)
  const monitor = await getMonitorByPushToken(db, token)
  if (!monitor) {
    return json({ ok: false, error: 'Push monitor not found' }, { status: 404, headers: CORS_HEADERS })
  }
  if (!monitor.active) {
    return json({ ok: true, paused: true }, { headers: CORS_HEADERS })
  }

  let statusParam = url.searchParams.get('status')
  let msgParam = url.searchParams.get('msg')
  let pingParam = url.searchParams.get('ping')

  if (request.method === 'POST') {
    const body = await readJson<{ status?: string; msg?: string; ping?: number | string }>(request)
    if (body) {
      if (body.status !== undefined) statusParam = String(body.status)
      if (body.msg !== undefined) msgParam = String(body.msg)
      if (body.ping !== undefined) pingParam = String(body.ping)
    }
  }

  const isDown = (statusParam || 'up').toLowerCase() === 'down'
  const ping = Math.max(0, Math.round(Number(pingParam) || 0))
  const msg = msgParam?.trim() || (isDown ? 'Push reported DOWN' : 'OK')
  const nowSec = Math.floor(Date.now() / 1000)

  const [settings, maintenanceSet] = await Promise.all([
    getGlobalSettings(db),
    getActiveMaintenanceMonitorIds(db, nowSec),
  ])

  const outcome = await applyMonitorOutcome({
    db,
    env,
    monitor,
    up: !isDown,
    ping,
    msg,
    location: 'PUSH',
    inMaintenance: maintenanceSet.has(monitor.id),
    nowSec,
    timezone: settings.timezone,
  })

  return json(
    {
      ok: true,
      monitorId: monitor.id,
      status: outcome.finalStatus,
      checkedAt: nowSec,
    },
    { headers: CORS_HEADERS }
  )
}

// ---------------------------------------------------------------------------
// Public Site & Landing Info API: GET /api/site
// ---------------------------------------------------------------------------

async function handlePublicSiteInfo(request: Request, env: Env): Promise<Response> {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS })
  }
  const db = await ensureSchema(env)
  const [settings, allPages, defaultPage] = await Promise.all([
    getGlobalSettings(db),
    listStatusPages(db),
    getDefaultStatusPage(db),
  ])

  const publicStatusPages = allPages
    .filter((sp) => sp.published && !getEffectivePagePassword(sp.password, env))
    .map((sp) => ({
      slug: sp.slug,
      title: sp.title,
      description: sp.description,
      isDefault: sp.isDefault,
    }))

  const defaultStatusPageSlug =
    defaultPage && defaultPage.published && !getEffectivePagePassword(defaultPage.password, env)
      ? defaultPage.slug
      : (publicStatusPages[0]?.slug ?? null)

  const payload: PublicSiteInfoResponse = {
    homePageMode: settings.homePageMode,
    defaultStatusPageSlug,
    publicStatusPages,
  }

  return json(payload, {
    headers: {
      ...CORS_HEADERS,
      'Cache-Control': 'no-cache',
    },
  })
}

// ---------------------------------------------------------------------------
// Public Status Page API: GET /api/status or GET /api/status/:slug
// ---------------------------------------------------------------------------

async function handlePublicStatusPage(
  request: Request,
  slugParam: string | null,
  env: Env
): Promise<Response> {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS })
  }

  const db = await ensureSchema(env)
  const page = slugParam ? await getStatusPageBySlug(db, slugParam) : await getDefaultStatusPage(db)

  if (!page || (!page.published && !(await isAdminAuthenticated(request, env)))) {
    return json({ error: 'Status page not found' }, { status: 404, headers: CORS_HEADERS })
  }

  const effectivePassword = getEffectivePagePassword(page.password, env)
  const authed = await isPageAuthenticated(request, page.slug, page.password, env)
  if (!authed) {
    const headers: Record<string, string> = {
      ...CORS_HEADERS,
      'Cache-Control': 'no-store',
    }
    if (request.headers.get('x-uptimedge-ui') !== '1') {
      headers['WWW-Authenticate'] = 'Basic realm="UptimEdge"'
    }
    return json(
      {
        error: 'Authentication required',
        authRequired: true,
        slug: page.slug,
        title: page.title,
        adminConfigured: isAdminConfigured(env),
      },
      {
        status: 401,
        headers,
      }
    )
  }

  const [allMonitors, maintenances, settings] = await Promise.all([
    listMonitors(db),
    listMaintenances(db, page.slug),
    getGlobalSettings(db),
  ])

  // Determine which monitors belong to this status page
  let selectedMonitors: MonitorRecord[]
  if (page.groups.length > 0) {
    const allowedIds = new Set<string>()
    for (const g of page.groups) {
      for (const id of g.monitorIds) allowedIds.add(id)
    }
    selectedMonitors = allMonitors.filter((m) => m.active && allowedIds.has(m.id))
  } else {
    selectedMonitors = allMonitors.filter((m) => m.active)
  }

  const { publicMap } = await getMonitorOverviewBundle(db, selectedMonitors, 60)
  const publicMonitors: PublicMonitorInfo[] = selectedMonitors
    .map((m) => publicMap.get(m.id))
    .filter((m): m is PublicMonitorInfo => Boolean(m))

  let up = 0
  let down = 0
  let pending = 0
  let maintenance = 0
  let lastCheckedAt = 0

  for (const m of publicMonitors) {
    if (m.lastCheckedAt > lastCheckedAt) lastCheckedAt = m.lastCheckedAt
    if (m.currentStatus === STATUS.UP) up++
    else if (m.currentStatus === STATUS.DOWN) down++
    else if (m.currentStatus === STATUS.MAINTENANCE) maintenance++
    else pending++
  }

  const { password: _hidden, ...safePage } = page
  const payload: PublicStatusPageResponse = {
    page: { ...safePage, hasPassword: Boolean(effectivePassword) },
    monitors: publicMonitors,
    maintenances,
    groupOrder: settings.groupOrder,
    pinnedGroups: settings.pinnedGroups,
    summary: {
      total: publicMonitors.length,
      up,
      down,
      pending,
      maintenance,
      lastCheckedAt,
    },
    adminConfigured: isAdminConfigured(env),
  }

  const bodyStr = JSON.stringify(payload)
  const etag = await computeEtag(bodyStr)
  if (request.headers.get('if-none-match') === etag) {
    return new Response(null, {
      status: 304,
      headers: { ...CORS_HEADERS, ETag: etag, 'Cache-Control': 'no-cache' },
    })
  }

  return new Response(bodyStr, {
    status: 200,
    headers: {
      ...CORS_HEADERS,
      'Content-Type': 'application/json; charset=utf-8',
      ETag: etag,
      'Cache-Control': 'no-cache',
    },
  })
}

async function handleUnlockStatusPage(
  request: Request,
  slug: string,
  env: Env
): Promise<Response> {
  const db = await ensureSchema(env)
  const page = slug ? await getStatusPageBySlug(db, slug) : await getDefaultStatusPage(db)
  if (!page) {
    return json({ error: 'Status page not found' }, { status: 404 })
  }
  const effectivePassword = getEffectivePagePassword(page.password, env)
  if (!effectivePassword) {
    return json({ ok: true })
  }
  const body = await readJson<{ password?: string }>(request)
  if (!verifyPasswordCandidate(body?.password ?? '', effectivePassword)) {
    return json({ error: 'Invalid password' }, { status: 401 })
  }
  const token = await createSessionToken(effectivePassword, `page:${page.slug}`)
  return json(
    { ok: true },
    {
      headers: {
        'Set-Cookie': buildCookieHeader(getPageCookieName(page.slug), token, request),
        'Cache-Control': 'no-store',
      },
    }
  )
}

// ---------------------------------------------------------------------------
// Shields.io Badge API: GET /api/badge?id=<monitorId>&type=status|uptime24h|uptime30d|ping
// ---------------------------------------------------------------------------

async function handleBadge(request: Request, url: URL, env: Env): Promise<Response> {
  const headers = {
    ...CORS_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store, max-age=0, must-revalidate',
  }

  const errBadge = (label: string, message: string, status = 200) =>
    json({ schemaVersion: 1, label, message, color: 'lightgrey', isError: true }, { status, headers })

  const monitorId = url.searchParams.get('id')
  const badgeType = url.searchParams.get('type') || 'status'
  const label = url.searchParams.get('label') ?? monitorId ?? 'UptimEdge'

  if (!monitorId) return errBadge(label, 'missing-id', 400)

  const db = await ensureSchema(env)
  const defaultPage = await getDefaultStatusPage(db)
  if (defaultPage && !defaultPage.badgeAuthExempt) {
    const authed = await isPageAuthenticated(request, defaultPage.slug, defaultPage.password, env)
    if (!authed) return errBadge(label, 'unauthorized', 401)
  }

  const detail = await getAdminMonitorDetail(db, monitorId)
  if (!detail) return errBadge(label, 'not-found', 404)

  if (badgeType === 'uptime24h' || badgeType === 'uptime30d' || badgeType === 'uptime90d') {
    const val =
      badgeType === 'uptime24h'
        ? detail.uptime24h
        : badgeType === 'uptime30d'
          ? detail.uptime30d
          : detail.uptime90d
    if (val === null) return errBadge(label, 'N/A')
    const color = val >= 99.5 ? 'brightgreen' : val >= 95 ? 'yellow' : 'red'
    return json({ schemaVersion: 1, label, message: `${val}%`, color }, { headers })
  }

  if (badgeType === 'ping') {
    const ping = detail.latestPing
    if (ping === null) return errBadge(label, 'N/A')
    const color = ping <= 200 ? 'brightgreen' : ping <= 600 ? 'yellow' : 'orange'
    return json({ schemaVersion: 1, label, message: `${ping}ms`, color }, { headers })
  }

  const upMsg = url.searchParams.get('up') ?? 'UP'
  const downMsg = url.searchParams.get('down') ?? 'DOWN'
  const colorUp = url.searchParams.get('colorUp') ?? 'brightgreen'
  const colorDown = url.searchParams.get('colorDown') ?? 'red'

  const st = detail.monitor.currentStatus
  if (st === STATUS.MAINTENANCE) {
    return json({ schemaVersion: 1, label, message: 'MAINTENANCE', color: 'blue' }, { headers })
  }
  if (st === STATUS.PENDING) {
    return json({ schemaVersion: 1, label, message: 'PENDING', color: 'yellow' }, { headers })
  }
  const isUp = st === STATUS.UP
  return json(
    {
      schemaVersion: 1,
      label,
      message: isUp ? upMsg : downMsg,
      color: isUp ? colorUp : colorDown,
    },
    { headers }
  )
}

// ---------------------------------------------------------------------------
// Admin API: /api/admin/*
// ---------------------------------------------------------------------------

async function handleAdminRoutes(request: Request, url: URL, env: Env): Promise<Response> {
  const path = url.pathname

  if (path === '/api/admin/status' && request.method === 'GET') {
    const configured = isAdminConfigured(env)
    const authenticated = configured ? await isAdminAuthenticated(request, env) : false
    return json(
      {
        configured,
        authenticated,
        secretKeys: authenticated ? listCustomSecretKeys(env) : [],
      },
      { headers: { 'Cache-Control': 'no-store' } }
    )
  }

  if (path === '/api/admin/login' && request.method === 'POST') {
    if (!isAdminConfigured(env)) {
      return json(
        { error: 'Admin console is not configured.' },
        { status: 503 }
      )
    }
    const body = await readJson<{ password?: string }>(request)
    const input = body?.password ?? ''
    if (!input || !timingSafeEqual(input, env.ADMIN_PASSWORD!.trim())) {
      return json({ error: 'Invalid password' }, { status: 401 })
    }
    const token = await createSessionToken(env.ADMIN_PASSWORD!.trim(), 'admin')
    return json(
      { ok: true },
      {
        headers: {
          'Set-Cookie': buildCookieHeader(ADMIN_COOKIE_NAME, token, request),
          'Cache-Control': 'no-store',
        },
      }
    )
  }

  if (path === '/api/admin/logout' && request.method === 'POST') {
    return json(
      { ok: true },
      {
        headers: {
          'Set-Cookie': buildCookieHeader(ADMIN_COOKIE_NAME, '', request, 0),
          'Cache-Control': 'no-store',
        },
      }
    )
  }

  if (!(await isAdminAuthenticated(request, env))) {
    return json({ error: 'Unauthorized' }, { status: 401 })
  }

  const db = await ensureSchema(env)

  // Dashboard full bootstrap
  if (path === '/api/admin/dashboard' && request.method === 'GET') {
    const [monitors, notificationChannels, statusPages, maintenances, settings] = await Promise.all([
      listMonitors(db),
      listNotificationChannels(db),
      listStatusPages(db),
      listMaintenances(db),
      getGlobalSettings(db),
    ])
    const { adminItems } = await getMonitorOverviewBundle(db, monitors, 30)
    return json(
      {
        monitors: adminItems,
        notificationChannels,
        statusPages,
        maintenances,
        settings,
        secretKeys: listCustomSecretKeys(env),
        globalSitePasswordSet: Boolean(env.SITE_PASSWORD?.trim()),
      },
      { headers: { 'Cache-Control': 'no-store' } }
    )
  }

  // Run all active checks immediately
  if (path === '/api/admin/run-checks' && request.method === 'POST') {
    const summary = await runDueChecks(env, { forceAll: true })
    return json({ ok: true, summary })
  }

  // Dry-run test single monitor payload without saving
  if (path === '/api/admin/monitors/test' && request.method === 'POST') {
    const body = await readJson<Partial<MonitorRecord>>(request)
    if (!body?.type) {
      return json({ error: 'Monitor payload is required' }, { status: 400 })
    }
    if (body.type === 'push') {
      return json({
        ok: true,
        result: {
          monitorId: body.id || 'test',
          up: true,
          ping: 0,
          msg: 'Push monitors receive external HTTP calls at /api/push/<token>',
          location: 'PUSH',
        },
      })
    }
    if (!body.target?.trim()) {
      return json({ error: 'Target is required' }, { status: 400 })
    }
    const loc = await getWorkerLocation()
    const now = Math.floor(Date.now() / 1000)
    const tempMonitor: MonitorRecord = {
      id: body.id || 'test',
      name: body.name || 'Test',
      type: body.type,
      active: true,
      groupName: '',
      sortOrder: 0,
      pinned: false,
      intervalSec: clampIntervalSec(body.intervalSec),
      timeoutMs: body.timeoutMs || 10000,
      maxRetries: 0,
      retryCount: 0,
      currentStatus: STATUS.PENDING,
      lastCheckedAt: 0,
      lastStatusChangeAt: 0,
      target: body.target.trim(),
      pushToken: null,
      config: body.config ?? {},
      notificationChannelIds: [],
      createdAt: now,
      updatedAt: now,
    }
    const result = await executeMonitorCheck(tempMonitor, loc, env)
    return json({ ok: true, result })
  }

  // Create monitor
  if (path === '/api/admin/monitors' && request.method === 'POST') {
    const body = await readJson<UpsertMonitorInput>(request)
    if (!body?.name?.trim()) {
      return json({ error: 'Monitor name is required' }, { status: 400 })
    }
    let validatedIntervalSec: number | undefined
    if (body.intervalSec !== undefined) {
      const check = validateIntervalSec(body.intervalSec)
      if (!check.ok) {
        return json({ error: check.error }, { status: 400 })
      }
      validatedIntervalSec = check.value
    }
    const created = await upsertMonitor(db, { ...body, intervalSec: validatedIntervalSec })
    return json({ ok: true, monitor: created }, { status: 201 })
  }

  // Batch reorder monitors
  if (path === '/api/admin/monitors/reorder' && request.method === 'POST') {
    const body = await readJson<{
      items?: Array<{ id?: unknown; sortOrder?: unknown; pinned?: unknown }>
    }>(request)
    if (!body || !Array.isArray(body.items) || body.items.length === 0) {
      return json({ error: 'items array is required' }, { status: 400 })
    }
    const normalized: Array<{ id: string; sortOrder: number; pinned?: boolean }> = []
    for (const it of body.items) {
      if (typeof it?.id !== 'string' || !it.id.trim()) {
        return json({ error: 'Each reorder item must include a valid monitor id' }, { status: 400 })
      }
      const orderNum = Number(it.sortOrder)
      if (!Number.isFinite(orderNum)) {
        return json({ error: 'Each reorder item must include a numeric sortOrder' }, { status: 400 })
      }
      normalized.push({
        id: it.id.trim(),
        sortOrder: orderNum,
        ...(it.pinned !== undefined ? { pinned: Boolean(it.pinned) } : {}),
      })
    }
    await reorderMonitors(db, normalized)
    return json({ ok: true })
  }

  // Monitor-specific routes: /api/admin/monitors/:id[/action]
  const monMatch = /^\/api\/admin\/monitors\/([^/]+)(?:\/([^/]+))?$/.exec(path)
  if (monMatch) {
    const id = decodeURIComponent(monMatch[1])
    const action = monMatch[2]

    if (!action && request.method === 'GET') {
      const detail = await getAdminMonitorDetail(db, id)
      if (!detail) return json({ error: 'Monitor not found' }, { status: 404 })
      return json(detail, { headers: { 'Cache-Control': 'no-store' } })
    }

    if (!action && request.method === 'PUT') {
      const body = await readJson<UpsertMonitorInput>(request)
      if (!body?.name?.trim()) {
        return json({ error: 'Monitor name is required' }, { status: 400 })
      }
      let validatedIntervalSec: number | undefined
      if (body.intervalSec !== undefined) {
        const check = validateIntervalSec(body.intervalSec)
        if (!check.ok) {
          return json({ error: check.error }, { status: 400 })
        }
        validatedIntervalSec = check.value
      }
      const updated = await upsertMonitor(db, { ...body, intervalSec: validatedIntervalSec }, id)
      return json({ ok: true, monitor: updated })
    }

    if (!action && request.method === 'DELETE') {
      await deleteMonitor(db, id)
      return json({ ok: true })
    }

    if (action === 'toggle' && request.method === 'POST') {
      const body = await readJson<{ active?: boolean }>(request)
      const current = await getMonitorById(db, id)
      if (!current) return json({ error: 'Monitor not found' }, { status: 404 })
      const nextActive = body?.active !== undefined ? Boolean(body.active) : !current.active
      const updated = await toggleMonitorActive(db, id, nextActive)
      return json({ ok: true, monitor: updated })
    }

    if (action === 'pin' && request.method === 'POST') {
      const body = await readJson<{ pinned?: boolean }>(request)
      const current = await getMonitorById(db, id)
      if (!current) return json({ error: 'Monitor not found' }, { status: 404 })
      const nextPinned = body?.pinned !== undefined ? Boolean(body.pinned) : !current.pinned
      const updated = await toggleMonitorPinned(db, id, nextPinned)
      return json({ ok: true, monitor: updated })
    }

    if (action === 'check' && request.method === 'POST') {
      const summary = await runDueChecks(env, { monitorIds: [id], forceAll: true })
      return json({ ok: true, summary })
    }

    if (action === 'clone' && request.method === 'POST') {
      const existing = await getMonitorById(db, id)
      if (!existing) return json({ error: 'Monitor not found' }, { status: 404 })
      const cloned = await upsertMonitor(db, {
        name: `${existing.name} (Copy)`,
        type: existing.type,
        active: false,
        groupName: existing.groupName,
        sortOrder: existing.sortOrder + 1,
        pinned: false,
        intervalSec: existing.intervalSec,
        timeoutMs: existing.timeoutMs,
        maxRetries: existing.maxRetries,
        target: existing.target,
        config: existing.config,
        notificationChannelIds: existing.notificationChannelIds,
      })
      return json({ ok: true, monitor: cloned }, { status: 201 })
    }

    if (action === 'clear' && request.method === 'POST') {
      await clearMonitorHeartbeats(db, id)
      return json({ ok: true })
    }
  }

  // Notification channels
  if (path === '/api/admin/notifications/test' && request.method === 'POST') {
    const body = await readJson<{ channel?: NotificationChannel }>(request)
    if (!body?.channel?.type) {
      return json({ error: 'Notification channel payload required' }, { status: 400 })
    }
    const settings = await getGlobalSettings(db)
    const nowSec = Math.floor(Date.now() / 1000)
    const vars = buildNotificationVars({
      monitor: { id: 'test-monitor', name: 'UptimEdge Test Monitor', target: 'https://example.com' },
      isUp: false,
      reason: 'This is a test alert triggered from UptimEdge Admin Console.',
      ping: 42,
      location: 'EDGE',
      timeSec: nowSec,
      timezone: settings.timezone,
    })
    const result = await sendChannelNotification(body.channel, vars, env)
    return json({ ok: result.ok, result }, { status: result.ok ? 200 : 502 })
  }

  if (path === '/api/admin/notifications' && request.method === 'POST') {
    const body = await readJson<NotificationChannel>(request)
    if (!body?.name?.trim() || !body?.type) {
      return json({ error: 'Channel name and type are required' }, { status: 400 })
    }
    const saved = await upsertNotificationChannel(db, body)
    return json({ ok: true, channel: saved }, { status: 201 })
  }

  const chMatch = /^\/api\/admin\/notifications\/([^/]+)$/.exec(path)
  if (chMatch) {
    const id = decodeURIComponent(chMatch[1])
    if (request.method === 'PUT') {
      const body = await readJson<NotificationChannel>(request)
      if (!body?.name?.trim() || !body?.type) {
        return json({ error: 'Channel name and type are required' }, { status: 400 })
      }
      const saved = await upsertNotificationChannel(db, body, id)
      return json({ ok: true, channel: saved })
    }
    if (request.method === 'DELETE') {
      await deleteNotificationChannel(db, id)
      return json({ ok: true })
    }
  }

  // Status Pages
  if (path === '/api/admin/status-pages' && request.method === 'POST') {
    const body = await readJson<Partial<StatusPageRecord> & { slug?: string; title?: string }>(request)
    if (!body?.slug?.trim() || !body?.title?.trim()) {
      return json({ error: 'Status page slug and title are required' }, { status: 400 })
    }
    const saved = await upsertStatusPage(db, { ...body, slug: body.slug, title: body.title })
    return json({ ok: true, statusPage: saved }, { status: 201 })
  }

  const spMatch = /^\/api\/admin\/status-pages\/([^/]+)$/.exec(path)
  if (spMatch) {
    const slug = decodeURIComponent(spMatch[1])
    if (request.method === 'PUT') {
      const body = await readJson<Partial<StatusPageRecord> & { title?: string }>(request)
      if (!body?.title?.trim()) {
        return json({ error: 'Title is required' }, { status: 400 })
      }
      const saved = await upsertStatusPage(db, { ...body, slug, title: body.title })
      return json({ ok: true, statusPage: saved })
    }
    if (request.method === 'DELETE') {
      const allPages = await listStatusPages(db)
      if (allPages.length <= 1) {
        return json({ error: 'Cannot delete the last remaining status page' }, { status: 400 })
      }
      await deleteStatusPage(db, slug)
      return json({ ok: true })
    }
  }

  // Maintenances
  if (path === '/api/admin/maintenances' && request.method === 'POST') {
    const body = await readJson<Partial<MaintenanceRecord>>(request)
    if (!body?.title?.trim() || !body?.body?.trim() || !body?.startAt) {
      return json({ error: 'Title, description, and start time are required' }, { status: 400 })
    }
    const saved = await upsertMaintenance(db, {
      title: body.title,
      body: body.body,
      statusPageSlug: body.statusPageSlug,
      monitorIds: body.monitorIds,
      startAt: body.startAt,
      endAt: body.endAt ?? null,
      color: body.color,
    })
    return json({ ok: true, maintenance: saved }, { status: 201 })
  }

  const mntMatch = /^\/api\/admin\/maintenances\/([^/]+)$/.exec(path)
  if (mntMatch) {
    const id = decodeURIComponent(mntMatch[1])
    if (request.method === 'PUT') {
      const body = await readJson<Partial<MaintenanceRecord>>(request)
      if (!body?.title?.trim() || !body?.body?.trim() || !body?.startAt) {
        return json({ error: 'Title, description, and start time are required' }, { status: 400 })
      }
      const saved = await upsertMaintenance(
        db,
        {
          title: body.title,
          body: body.body,
          statusPageSlug: body.statusPageSlug,
          monitorIds: body.monitorIds,
          startAt: body.startAt,
          endAt: body.endAt ?? null,
          color: body.color,
        },
        id
      )
      return json({ ok: true, maintenance: saved })
    }
    if (request.method === 'DELETE') {
      await deleteMaintenance(db, id)
      return json({ ok: true })
    }
  }

  // Group ordering & pinning
  if (path === '/api/admin/groups/order' && request.method === 'PUT') {
    const body = await readJson<{ groupOrder?: unknown; pinnedGroups?: unknown }>(request)
    if (
      !body ||
      !Array.isArray(body.groupOrder) ||
      !body.groupOrder.every((x) => typeof x === 'string') ||
      !Array.isArray(body.pinnedGroups) ||
      !body.pinnedGroups.every((x) => typeof x === 'string')
    ) {
      return json(
        { error: 'groupOrder and pinnedGroups must be string arrays' },
        { status: 400 }
      )
    }
    const saved = await saveGlobalSettings(db, {
      groupOrder: body.groupOrder,
      pinnedGroups: body.pinnedGroups,
    })
    return json({ ok: true, groupOrder: saved.groupOrder, pinnedGroups: saved.pinnedGroups })
  }

  // Settings & Backup
  if (path === '/api/admin/settings' && request.method === 'PUT') {
    const body = await readJson<Partial<GlobalSettings>>(request)
    if (!body) return json({ error: 'Invalid settings payload' }, { status: 400 })
    const saved = await saveGlobalSettings(db, body)
    return json({ ok: true, settings: saved })
  }

  if (path === '/api/admin/backup' && request.method === 'GET') {
    const backup = await exportFullBackup(db)
    return json(backup, { headers: { 'Cache-Control': 'no-store' } })
  }

  if (path === '/api/admin/backup/import' && request.method === 'POST') {
    const body = await readJson<Partial<FullBackupPayload>>(request)
    if (!body) return json({ error: 'Invalid backup JSON' }, { status: 400 })
    await importFullBackup(db, body)
    return json({ ok: true })
  }

  // WebDAV cloud backup routes
  const mergeWebDavDraft = (
    saved: WebDavBackupConfig,
    draft?: Partial<WebDavBackupConfig>
  ): WebDavBackupConfig => {
    if (!draft || typeof draft !== 'object') return saved
    const intervalRaw =
      draft.autoBackupIntervalHours !== undefined
        ? Number(draft.autoBackupIntervalHours)
        : saved.autoBackupIntervalHours
    const autoBackupIntervalHours = Number.isFinite(intervalRaw)
      ? Math.max(0, Math.min(720, Math.round(intervalRaw)))
      : saved.autoBackupIntervalHours
    const maxRaw = draft.maxBackups !== undefined ? Number(draft.maxBackups) : saved.maxBackups
    const maxBackups = Number.isFinite(maxRaw)
      ? Math.max(0, Math.min(100, Math.round(maxRaw)))
      : saved.maxBackups

    return {
      enabled: autoBackupIntervalHours > 0,
      url: typeof draft.url === 'string' ? draft.url.trim() : saved.url,
      username: typeof draft.username === 'string' ? draft.username.trim() : saved.username,
      password: typeof draft.password === 'string' ? draft.password : saved.password,
      filenamePrefix:
        typeof draft.filenamePrefix === 'string' && draft.filenamePrefix.trim()
          ? sanitizeFilenamePrefix(draft.filenamePrefix)
          : saved.filenamePrefix,
      autoBackupIntervalHours,
      maxBackups,
      lastBackupAt: saved.lastBackupAt,
      lastBackupStatus: saved.lastBackupStatus,
      lastBackupMessage: saved.lastBackupMessage,
    }
  }

  if (path === '/api/admin/backup/webdav/config' && request.method === 'PUT') {
    const body = await readJson<{ webdav?: Partial<WebDavBackupConfig> }>(request)
    if (!body?.webdav || typeof body.webdav !== 'object') {
      return json({ error: 'webdav config payload is required' }, { status: 400 })
    }
    const saved = await saveGlobalSettings(db, { webdav: body.webdav })
    return json({ ok: true, webdav: saved.webdav })
  }

  if (path === '/api/admin/backup/webdav/test' && request.method === 'POST') {
    const body = await readJson<{ webdav?: Partial<WebDavBackupConfig> }>(request)
    const current = await getGlobalSettings(db)
    const cfg = mergeWebDavDraft(current.webdav, body?.webdav)
    if (!cfg.url.trim()) {
      return json({ error: 'WebDAV URL is required' }, { status: 400 })
    }
    try {
      const result = await testWebDavConnection(cfg, env)
      return json(result)
    } catch (err: unknown) {
      return json({
        ok: false,
        status: 0,
        message: err instanceof Error ? err.message : String(err),
      })
    }
  }

  if (path === '/api/admin/backup/webdav/push' && request.method === 'POST') {
    const body = await readJson<{ webdav?: Partial<WebDavBackupConfig>; save?: boolean }>(request)
    let current = await getGlobalSettings(db)
    if (body?.save && body.webdav) {
      current = await saveGlobalSettings(db, { webdav: body.webdav })
    }
    const cfg = mergeWebDavDraft(current.webdav, body?.webdav)
    if (!cfg.url.trim()) {
      return json({ error: 'WebDAV URL is required' }, { status: 400 })
    }
    const nowSec = Math.floor(Date.now() / 1000)
    try {
      const backup = await exportFullBackup(db)
      const res = await uploadBackupToWebDav(cfg, backup, env)
      const webdav = await updateWebDavBackupStatus(db, {
        lastBackupAt: nowSec,
        lastBackupStatus: 'ok',
        lastBackupMessage: res.filename,
      })
      return json({ ok: true, ...res, webdav })
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      const webdav = await updateWebDavBackupStatus(db, {
        lastBackupAt: current.webdav.lastBackupAt,
        lastBackupStatus: 'error',
        lastBackupMessage: msg,
      })
      return json({ error: msg, webdav }, { status: 502 })
    }
  }

  if (path === '/api/admin/backup/webdav/list' && request.method === 'POST') {
    const body = await readJson<{ webdav?: Partial<WebDavBackupConfig> }>(request)
    const current = await getGlobalSettings(db)
    const cfg = mergeWebDavDraft(current.webdav, body?.webdav)
    if (!cfg.url.trim()) {
      return json({ error: 'WebDAV URL is required' }, { status: 400 })
    }
    try {
      const files = await listWebDavBackups(cfg, env)
      return json({ ok: true, files })
    } catch (err: unknown) {
      return json({ error: err instanceof Error ? err.message : String(err) }, { status: 502 })
    }
  }

  if (path === '/api/admin/backup/webdav/restore' && request.method === 'POST') {
    const body = await readJson<{ webdav?: Partial<WebDavBackupConfig>; filename?: string }>(
      request
    )
    if (!body?.filename?.trim()) {
      return json({ error: 'Backup filename is required' }, { status: 400 })
    }
    const current = await getGlobalSettings(db)
    const cfg = mergeWebDavDraft(current.webdav, body.webdav)
    if (!cfg.url.trim()) {
      return json({ error: 'WebDAV URL is required' }, { status: 400 })
    }
    try {
      const payload = await downloadWebDavBackup(cfg, body.filename, env)
      await importFullBackup(db, payload)
      return json({ ok: true })
    } catch (err: unknown) {
      return json({ error: err instanceof Error ? err.message : String(err) }, { status: 502 })
    }
  }

  if (path === '/api/admin/backup/webdav/delete' && request.method === 'POST') {
    const body = await readJson<{ webdav?: Partial<WebDavBackupConfig>; filename?: string }>(
      request
    )
    if (!body?.filename?.trim()) {
      return json({ error: 'Backup filename is required' }, { status: 400 })
    }
    const current = await getGlobalSettings(db)
    const cfg = mergeWebDavDraft(current.webdav, body.webdav)
    if (!cfg.url.trim()) {
      return json({ error: 'WebDAV URL is required' }, { status: 400 })
    }
    try {
      await deleteWebDavBackup(cfg, body.filename, env)
      return json({ ok: true })
    } catch (err: unknown) {
      return json({ error: err instanceof Error ? err.message : String(err) }, { status: 502 })
    }
  }

  if (path === '/api/admin/clear-all-heartbeats' && request.method === 'POST') {
    await clearMonitorHeartbeats(db)
    return json({ ok: true })
  }

  return json({ error: 'Admin API route not found' }, { status: 404 })
}

// ---------------------------------------------------------------------------
// Top-level API Router
// ---------------------------------------------------------------------------

export async function handleApiRequest(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url)
  const path = url.pathname

  try {
    // Passive push heartbeat: /api/push/:token
    const pushMatch = /^\/api\/push\/([^/]+)$/.exec(path)
    if (pushMatch) {
      return await handlePushHeartbeat(request, url, decodeURIComponent(pushMatch[1]), env)
    }

    // Public site & landing info: /api/site
    if (path === '/api/site') {
      return await handlePublicSiteInfo(request, env)
    }

    // Public default status page: /api/status
    if (path === '/api/status') {
      return await handlePublicStatusPage(request, null, env)
    }

    // Unlock specific status page: POST /api/status/:slug/unlock
    const unlockMatch = /^\/api\/status\/([^/]+)\/unlock$/.exec(path)
    if (unlockMatch && request.method === 'POST') {
      return await handleUnlockStatusPage(request, decodeURIComponent(unlockMatch[1]), env)
    }

    // Public named status page: /api/status/:slug
    const statusMatch = /^\/api\/status\/([^/]+)$/.exec(path)
    if (statusMatch) {
      return await handlePublicStatusPage(request, decodeURIComponent(statusMatch[1]), env)
    }

    // Shields.io Badge endpoint
    if (path === '/api/badge') {
      return await handleBadge(request, url, env)
    }

    // Admin API
    if (path.startsWith('/api/admin/')) {
      return await handleAdminRoutes(request, url, env)
    }

    return json({ error: 'API route not found' }, { status: 404 })
  } catch (err) {
    console.error('Unhandled API error:', err)
    return json(
      { error: err instanceof Error ? err.message : 'Internal Server Error' },
      { status: 500 }
    )
  }
}
