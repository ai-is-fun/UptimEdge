import { Hono } from 'hono'
import {
  clearMonitorHeartbeats,
  getGlobalSettings,
  getMonitorOverviewBundle,
  listMaintenances,
  listMonitors,
  listNotificationChannels,
  listStatusPages,
} from '../../db/repositories'
import { listCustomSecretKeys } from '../../env'
import { runDueChecks } from '../../services/scheduler'
import type { AppHonoEnv } from '../helpers'

export const adminDashboardRoutes = new Hono<AppHonoEnv>()

adminDashboardRoutes.get('/dashboard', async (c) => {
  const db = c.get('db')
  const [monitors, notificationChannels, statusPages, maintenances, settings] = await Promise.all([
    listMonitors(db),
    listNotificationChannels(db),
    listStatusPages(db),
    listMaintenances(db),
    getGlobalSettings(db),
  ])
  const { adminItems } = await getMonitorOverviewBundle(db, monitors, 30)
  return c.json(
    {
      monitors: adminItems,
      notificationChannels,
      statusPages,
      maintenances,
      settings,
      secretKeys: listCustomSecretKeys(c.env),
      globalSitePasswordSet: Boolean(c.env.SITE_PASSWORD?.trim()),
    },
    200,
    { 'Cache-Control': 'no-store' }
  )
})

adminDashboardRoutes.post('/run-checks', async (c) => {
  const summary = await runDueChecks(c.env, { forceAll: true })
  return c.json({ ok: true, summary })
})

adminDashboardRoutes.post('/clear-all-heartbeats', async (c) => {
  const db = c.get('db')
  await clearMonitorHeartbeats(db)
  return c.json({ ok: true })
})
