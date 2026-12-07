import { Hono, type Context } from 'hono'
import { cors } from 'hono/cors'
import { unlockStatusPageSchema } from '@shared/schemas'
import {
  STATUS,
  type MonitorRecord,
  type PublicIncidentsResponse,
  type PublicMonitorInfo,
  type PublicSiteInfoResponse,
  type PublicStatusPageResponse,
  type StatusPageRecord,
} from '@shared/types'
import {
  buildCookieHeader,
  createSessionToken,
  getEffectivePagePassword,
  getPageCookieName,
  isAdminAuthenticated,
  isAdminConfigured,
  isPageAuthenticated,
  verifyPasswordCandidate,
} from '../auth'
import {
  getDefaultStatusPage,
  getGlobalSettings,
  getMonitorOverviewBundle,
  getStatusPageBySlug,
  listMaintenances,
  listMonitors,
  listStatusPages,
} from '../db/repositories'
import { computeEtag, decodeRouteParam, parseJsonBody, type AppHonoEnv } from './helpers'

export const publicRoutes = new Hono<AppHonoEnv>()

publicRoutes.use(
  '/*',
  cors({
    origin: '*',
    allowMethods: ['GET', 'POST', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization', 'X-UptimEdge-UI'],
  })
)

function filterPageMonitors(page: StatusPageRecord, allMonitors: MonitorRecord[]): MonitorRecord[] {
  if (page.groups.length > 0) {
    const allowedIds = new Set<string>()
    for (const g of page.groups) {
      for (const id of g.monitorIds) allowedIds.add(id)
    }
    return allMonitors.filter((m) => m.active && allowedIds.has(m.id))
  }
  return allMonitors.filter((m) => m.active)
}

async function resolveAccessibleStatusPage(
  c: Context<AppHonoEnv>,
  slugParam: string | null
): Promise<
  | { ok: true; page: StatusPageRecord; effectivePassword: string }
  | { ok: false; response: Response }
> {
  const db = c.get('db')
  const page = slugParam ? await getStatusPageBySlug(db, slugParam) : await getDefaultStatusPage(db)

  if (!page || (!page.published && !(await isAdminAuthenticated(c.req.raw, c.env)))) {
    return { ok: false, response: c.json({ error: 'Status page not found' }, 404) }
  }

  const effectivePassword = getEffectivePagePassword(page.password, c.env)
  const authed = await isPageAuthenticated(c.req.raw, page.slug, page.password, c.env)
  if (!authed) {
    const headers: Record<string, string> = {
      'Cache-Control': 'no-store',
    }
    if (c.req.header('x-uptimedge-ui') !== '1') {
      headers['WWW-Authenticate'] = 'Basic realm="UptimEdge"'
    }
    return {
      ok: false,
      response: c.json(
        {
          error: 'Authentication required',
          authRequired: true,
          slug: page.slug,
          title: page.title,
          adminConfigured: isAdminConfigured(c.env),
        },
        401,
        headers
      ),
    }
  }

  return { ok: true, page, effectivePassword }
}

async function handleStatusPage(c: Context<AppHonoEnv>, slugParam: string | null) {
  const resolved = await resolveAccessibleStatusPage(c, slugParam)
  if (!resolved.ok) return resolved.response

  const db = c.get('db')
  const { page, effectivePassword } = resolved

  const [allMonitors, maintenances, settings] = await Promise.all([
    listMonitors(db),
    listMaintenances(db, page.slug),
    getGlobalSettings(db),
  ])

  const selectedMonitors = filterPageMonitors(page, allMonitors)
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
    adminConfigured: isAdminConfigured(c.env),
  }

  const bodyStr = JSON.stringify(payload)
  const etag = await computeEtag(bodyStr)
  if (c.req.header('if-none-match') === etag) {
    return c.body(null, 304, { ETag: etag, 'Cache-Control': 'no-cache' })
  }

  return c.body(bodyStr, 200, {
    'Content-Type': 'application/json; charset=utf-8',
    ETag: etag,
    'Cache-Control': 'no-cache',
  })
}

async function handleIncidentsPage(c: Context<AppHonoEnv>, slugParam: string | null) {
  const resolved = await resolveAccessibleStatusPage(c, slugParam)
  if (!resolved.ok) return resolved.response

  const db = c.get('db')
  const { page, effectivePassword } = resolved

  const [allMonitors, maintenances] = await Promise.all([
    listMonitors(db),
    listMaintenances(db, page.slug),
  ])

  const selectedMonitors = filterPageMonitors(page, allMonitors)
  const { password: _hidden, ...safePage } = page
  const payload: PublicIncidentsResponse = {
    page: { ...safePage, hasPassword: Boolean(effectivePassword) },
    monitors: selectedMonitors.map((m) => ({ id: m.id, name: m.name })),
    maintenances,
  }

  return c.json(payload, 200, { 'Cache-Control': 'no-cache' })
}

publicRoutes.get('/site', async (c) => {
  const db = c.get('db')
  const [settings, allPages, defaultPage] = await Promise.all([
    getGlobalSettings(db),
    listStatusPages(db),
    getDefaultStatusPage(db),
  ])

  const publicStatusPages = allPages
    .filter((sp) => sp.published && !getEffectivePagePassword(sp.password, c.env))
    .map((sp) => ({
      slug: sp.slug,
      title: sp.title,
      description: sp.description,
      isDefault: sp.isDefault,
    }))

  const defaultStatusPageSlug =
    defaultPage && defaultPage.published && !getEffectivePagePassword(defaultPage.password, c.env)
      ? defaultPage.slug
      : (publicStatusPages[0]?.slug ?? null)

  const payload: PublicSiteInfoResponse = {
    homePageMode: settings.homePageMode,
    defaultStatusPageSlug,
    publicStatusPages,
  }

  return c.json(payload, 200, { 'Cache-Control': 'no-cache' })
})

publicRoutes.get('/status', (c) => handleStatusPage(c, null))

publicRoutes.post('/status/:slug/unlock', async (c) => {
  const db = c.get('db')
  const slug = decodeRouteParam(c.req.param('slug'))
  const page = slug ? await getStatusPageBySlug(db, slug) : await getDefaultStatusPage(db)

  if (!page || (!page.published && !(await isAdminAuthenticated(c.req.raw, c.env)))) {
    return c.json({ error: 'Status page not found' }, 404)
  }

  const effectivePassword = getEffectivePagePassword(page.password, c.env)
  if (!effectivePassword) {
    return c.json({ ok: true })
  }

  const body = await parseJsonBody(c, unlockStatusPageSchema)
  if (!verifyPasswordCandidate(body.password, effectivePassword)) {
    return c.json({ error: 'Invalid password' }, 401)
  }

  const token = await createSessionToken(effectivePassword, `page:${page.slug}`)
  return c.json({ ok: true }, 200, {
    'Set-Cookie': buildCookieHeader(getPageCookieName(page.slug), token, c.req.raw),
    'Cache-Control': 'no-store',
  })
})

publicRoutes.get('/status/:slug', (c) => handleStatusPage(c, decodeRouteParam(c.req.param('slug'))))

publicRoutes.get('/incidents', (c) => handleIncidentsPage(c, null))

publicRoutes.get('/incidents/:slug', (c) =>
  handleIncidentsPage(c, decodeRouteParam(c.req.param('slug')))
)
