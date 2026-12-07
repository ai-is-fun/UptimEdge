import { Hono } from 'hono'
import { cors } from 'hono/cors'
import {
  getActiveMaintenanceMonitorIds,
  getGlobalSettings,
  getMonitorByPushToken,
} from '../db/repositories'
import { applyMonitorOutcome } from '../services/scheduler'
import { decodeRouteParam, readOptionalJson, type AppHonoEnv } from './helpers'

export const pushRoutes = new Hono<AppHonoEnv>()

pushRoutes.use(
  '/*',
  cors({
    origin: '*',
    allowMethods: ['GET', 'POST', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization', 'X-UptimEdge-UI'],
  })
)

pushRoutes.on(['GET', 'POST'], '/:token', async (c) => {
  const db = c.get('db')
  const token = decodeRouteParam(c.req.param('token'))
  const monitor = await getMonitorByPushToken(db, token)
  if (!monitor) {
    return c.json({ ok: false, error: 'Push monitor not found' }, 404)
  }
  if (!monitor.active) {
    return c.json({ ok: true, paused: true })
  }

  let statusParam = c.req.query('status')
  let msgParam = c.req.query('msg')
  let pingParam = c.req.query('ping')

  if (c.req.method === 'POST') {
    const body = await readOptionalJson<{ status?: string; msg?: string; ping?: number | string }>(
      c
    )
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
    env: c.env,
    monitor,
    up: !isDown,
    ping,
    msg,
    location: 'PUSH',
    inMaintenance: maintenanceSet.has(monitor.id),
    nowSec,
    timezone: settings.timezone,
    updateLastPushAt: true,
  })

  return c.json({
    ok: true,
    monitorId: monitor.id,
    status: outcome.finalStatus,
    checkedAt: nowSec,
  })
})
