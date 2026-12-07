import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { STATUS, type MonitorRecord, type StatusPageRecord } from '@shared/types'
import { getEffectivePagePassword, isAdminAuthenticated, isPageAuthenticated } from '../auth'
import { getMonitorBadgeMetric, getMonitorById, listStatusPages } from '../db/repositories'
import type { AppHonoEnv } from './helpers'

export const badgeRoutes = new Hono<AppHonoEnv>()

badgeRoutes.use(
  '/*',
  cors({
    origin: '*',
    allowMethods: ['GET', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization', 'X-UptimEdge-UI'],
  })
)

const BADGE_HEADERS = {
  'Cache-Control': 'no-store, max-age=0, must-revalidate',
}

function pageContainsMonitor(page: StatusPageRecord, monitor: MonitorRecord): boolean {
  if (!monitor.active) return false
  if (page.groups.length === 0) return true
  return page.groups.some((g) => g.monitorIds.includes(monitor.id))
}

badgeRoutes.get('/', async (c) => {
  const errBadge = (label: string, message: string, status: 200 | 400 | 401 | 404 = 200) =>
    c.json(
      { schemaVersion: 1, label, message, color: 'lightgrey', isError: true },
      status,
      BADGE_HEADERS
    )

  const monitorId = c.req.query('id')?.trim()
  const badgeType = c.req.query('type') || 'status'
  const pageSlug = c.req.query('page')?.trim()
  const label = c.req.query('label') ?? monitorId ?? 'UptimEdge'

  if (!monitorId) {
    return errBadge(label, 'missing-id', 400)
  }

  const db = c.get('db')
  const monitor = await getMonitorById(db, monitorId)
  if (!monitor) {
    return errBadge(label, 'not-found', 404)
  }

  const isAdmin = await isAdminAuthenticated(c.req.raw, c.env)
  if (!isAdmin) {
    const allPages = await listStatusPages(db)

    if (pageSlug) {
      const targetPage = allPages.find((sp) => sp.slug === pageSlug)
      if (!targetPage || !targetPage.published || !pageContainsMonitor(targetPage, monitor)) {
        return errBadge(label, 'not-found', 404)
      }
      const effectivePassword = getEffectivePagePassword(targetPage.password, c.env)
      const allowed =
        !effectivePassword ||
        targetPage.badgeAuthExempt ||
        (await isPageAuthenticated(c.req.raw, targetPage.slug, targetPage.password, c.env))
      if (!allowed) {
        return errBadge(label, 'unauthorized', 401)
      }
    } else {
      const candidatePages = allPages.filter(
        (sp) => sp.published && pageContainsMonitor(sp, monitor)
      )
      if (candidatePages.length === 0) {
        return errBadge(label, 'not-found', 404)
      }

      let allowed = false
      for (const sp of candidatePages) {
        const effectivePassword = getEffectivePagePassword(sp.password, c.env)
        if (!effectivePassword || sp.badgeAuthExempt) {
          allowed = true
          break
        }
        if (await isPageAuthenticated(c.req.raw, sp.slug, sp.password, c.env)) {
          allowed = true
          break
        }
      }

      if (!allowed) {
        return errBadge(label, 'unauthorized', 401)
      }
    }
  }

  const metric = await getMonitorBadgeMetric(db, monitor, badgeType)

  if (metric.kind === 'uptime') {
    if (metric.value === null) return errBadge(label, 'N/A')
    const color = metric.value >= 99.5 ? 'brightgreen' : metric.value >= 95 ? 'yellow' : 'red'
    return c.json(
      { schemaVersion: 1, label, message: `${metric.value}%`, color },
      200,
      BADGE_HEADERS
    )
  }

  if (metric.kind === 'ping') {
    if (metric.ping === null) return errBadge(label, 'N/A')
    const color = metric.ping <= 200 ? 'brightgreen' : metric.ping <= 600 ? 'yellow' : 'orange'
    return c.json(
      { schemaVersion: 1, label, message: `${metric.ping}ms`, color },
      200,
      BADGE_HEADERS
    )
  }

  const upMsg = c.req.query('up') ?? 'UP'
  const downMsg = c.req.query('down') ?? 'DOWN'
  const colorUp = c.req.query('colorUp') ?? 'brightgreen'
  const colorDown = c.req.query('colorDown') ?? 'red'

  const st = metric.status
  if (st === STATUS.MAINTENANCE) {
    return c.json(
      { schemaVersion: 1, label, message: 'MAINTENANCE', color: 'blue' },
      200,
      BADGE_HEADERS
    )
  }
  if (st === STATUS.PENDING) {
    return c.json(
      { schemaVersion: 1, label, message: 'PENDING', color: 'yellow' },
      200,
      BADGE_HEADERS
    )
  }
  const isUp = st === STATUS.UP
  return c.json(
    {
      schemaVersion: 1,
      label,
      message: isUp ? upMsg : downMsg,
      color: isUp ? colorUp : colorDown,
    },
    200,
    BADGE_HEADERS
  )
})
