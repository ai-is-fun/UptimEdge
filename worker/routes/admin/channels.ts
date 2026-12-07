import { Hono } from 'hono'
import { testNotificationChannelSchema, upsertNotificationChannelSchema } from '@shared/schemas'
import {
  deleteNotificationChannel,
  getGlobalSettings,
  getNotificationChannelById,
  upsertNotificationChannel,
} from '../../db/repositories'
import { buildNotificationVars, sendChannelNotification } from '../../services/notifier'
import { decodeRouteParam, parseJsonBody, type AppHonoEnv } from '../helpers'

export const adminChannelsRoutes = new Hono<AppHonoEnv>()

adminChannelsRoutes.post('/test', async (c) => {
  const db = c.get('db')
  const body = await parseJsonBody(
    c,
    testNotificationChannelSchema,
    'Notification channel payload required'
  )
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
  const result = await sendChannelNotification(body.channel, vars, c.env)
  return c.json({ ok: result.ok, result }, result.ok ? 200 : 502)
})

adminChannelsRoutes.post('/', async (c) => {
  const db = c.get('db')
  const body = await parseJsonBody(c, upsertNotificationChannelSchema)
  const saved = await upsertNotificationChannel(db, body)
  return c.json({ ok: true, channel: saved }, 201)
})

adminChannelsRoutes.put('/:id', async (c) => {
  const db = c.get('db')
  const id = decodeRouteParam(c.req.param('id'))
  const existing = await getNotificationChannelById(db, id)
  if (!existing) return c.json({ error: 'Notification channel not found' }, 404)
  const body = await parseJsonBody(c, upsertNotificationChannelSchema)
  const saved = await upsertNotificationChannel(db, body, id)
  return c.json({ ok: true, channel: saved })
})

adminChannelsRoutes.delete('/:id', async (c) => {
  const db = c.get('db')
  const id = decodeRouteParam(c.req.param('id'))
  await deleteNotificationChannel(db, id)
  return c.json({ ok: true })
})
