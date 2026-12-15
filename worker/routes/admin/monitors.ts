import { Hono } from 'hono'
import { clampIntervalSec } from '@shared/interval'
import {
  reorderMonitorsSchema,
  testMonitorSchema,
  toggleActiveSchema,
  togglePinnedSchema,
  upsertMonitorSchema,
} from '@shared/schemas'
import { STATUS, type MonitorRecord } from '@shared/types'
import {
  clearMonitorHeartbeats,
  deleteMonitor,
  getAdminMonitorDetail,
  getMonitorById,
  reorderMonitors,
  toggleMonitorActive,
  toggleMonitorPinned,
  upsertMonitor,
} from '../../db/repositories'
import { executeMonitorCheck, getWorkerLocation } from '../../services/checker'
import { runDueChecks } from '../../services/scheduler'
import { decodeRouteParam, parseJsonBody, readOptionalJson, type AppHonoEnv } from '../helpers'

export const adminMonitorsRoutes = new Hono<AppHonoEnv>()

adminMonitorsRoutes.post('/test', async (c) => {
  const body = await parseJsonBody(c, testMonitorSchema, 'Monitor payload is required')
  if (body.type === 'push') {
    return c.json({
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
    retryIntervalSec: null,
    timeoutMs: body.timeoutMs || 10000,
    maxRetries: 0,
    retryCount: 0,
    currentStatus: STATUS.PENDING,
    lastCheckedAt: 0,
    lastStatusChangeAt: 0,
    lastPushAt: 0,
    target: body.target!.trim(),
    pushToken: null,
    config: body.config ?? {},
    notificationChannelIds: [],
    notificationDisabled: false,
    createdAt: now,
    updatedAt: now,
  }
  const result = await executeMonitorCheck(tempMonitor, loc, c.env)
  return c.json({ ok: true, result })
})

adminMonitorsRoutes.post('/reorder', async (c) => {
  const db = c.get('db')
  const body = await parseJsonBody(c, reorderMonitorsSchema)
  await reorderMonitors(db, body.items)
  return c.json({ ok: true })
})

adminMonitorsRoutes.post('/', async (c) => {
  const db = c.get('db')
  const body = await parseJsonBody(c, upsertMonitorSchema)
  const created = await upsertMonitor(db, body)
  return c.json({ ok: true, monitor: created }, 201)
})

adminMonitorsRoutes.get('/:id', async (c) => {
  const db = c.get('db')
  const id = decodeRouteParam(c.req.param('id'))
  const detail = await getAdminMonitorDetail(db, id)
  if (!detail) return c.json({ error: 'Monitor not found' }, 404)
  return c.json(detail, 200, { 'Cache-Control': 'no-store' })
})

adminMonitorsRoutes.put('/:id', async (c) => {
  const db = c.get('db')
  const id = decodeRouteParam(c.req.param('id'))
  const existing = await getMonitorById(db, id)
  if (!existing) return c.json({ error: 'Monitor not found' }, 404)
  const body = await parseJsonBody(c, upsertMonitorSchema)
  const updated = await upsertMonitor(db, body, id)
  return c.json({ ok: true, monitor: updated })
})

adminMonitorsRoutes.delete('/:id', async (c) => {
  const db = c.get('db')
  const id = decodeRouteParam(c.req.param('id'))
  await deleteMonitor(db, id)
  return c.json({ ok: true })
})

adminMonitorsRoutes.post('/:id/toggle', async (c) => {
  const db = c.get('db')
  const id = decodeRouteParam(c.req.param('id'))
  const current = await getMonitorById(db, id)
  if (!current) return c.json({ error: 'Monitor not found' }, 404)
  const raw = await readOptionalJson(c)
  const parsed = toggleActiveSchema.safeParse(raw ?? {})
  const nextActive =
    parsed.success && parsed.data.active !== undefined ? parsed.data.active : !current.active
  const updated = await toggleMonitorActive(db, id, nextActive)
  return c.json({ ok: true, monitor: updated })
})

adminMonitorsRoutes.post('/:id/pin', async (c) => {
  const db = c.get('db')
  const id = decodeRouteParam(c.req.param('id'))
  const current = await getMonitorById(db, id)
  if (!current) return c.json({ error: 'Monitor not found' }, 404)
  const raw = await readOptionalJson(c)
  const parsed = togglePinnedSchema.safeParse(raw ?? {})
  const nextPinned =
    parsed.success && parsed.data.pinned !== undefined ? parsed.data.pinned : !current.pinned
  const updated = await toggleMonitorPinned(db, id, nextPinned)
  return c.json({ ok: true, monitor: updated })
})

adminMonitorsRoutes.post('/:id/check', async (c) => {
  const id = decodeRouteParam(c.req.param('id'))
  const summary = await runDueChecks(c.env, { monitorIds: [id], forceAll: true })
  return c.json({ ok: true, summary })
})

adminMonitorsRoutes.post('/:id/clone', async (c) => {
  const db = c.get('db')
  const id = decodeRouteParam(c.req.param('id'))
  const existing = await getMonitorById(db, id)
  if (!existing) return c.json({ error: 'Monitor not found' }, 404)
  const cloned = await upsertMonitor(db, {
    name: `${existing.name} (Copy)`,
    type: existing.type,
    active: false,
    groupName: existing.groupName,
    sortOrder: existing.sortOrder + 1,
    pinned: false,
    intervalSec: existing.intervalSec,
    retryIntervalSec: existing.retryIntervalSec,
    timeoutMs: existing.timeoutMs,
    maxRetries: existing.maxRetries,
    target: existing.target,
    config: existing.config,
    notificationChannelIds: existing.notificationChannelIds,
    notificationDisabled: existing.notificationDisabled,
  })
  return c.json({ ok: true, monitor: cloned }, 201)
})

adminMonitorsRoutes.post('/:id/clear', async (c) => {
  const db = c.get('db')
  const id = decodeRouteParam(c.req.param('id'))
  await clearMonitorHeartbeats(db, id)
  return c.json({ ok: true })
})
