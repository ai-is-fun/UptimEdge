import { Hono } from 'hono'
import { upsertMaintenanceSchema } from '@shared/schemas'
import { deleteMaintenance, getMaintenanceById, upsertMaintenance } from '../../db/repositories'
import { decodeRouteParam, parseJsonBody, type AppHonoEnv } from '../helpers'

export const adminMaintenancesRoutes = new Hono<AppHonoEnv>()

adminMaintenancesRoutes.post('/', async (c) => {
  const db = c.get('db')
  const body = await parseJsonBody(c, upsertMaintenanceSchema)
  const saved = await upsertMaintenance(db, body)
  return c.json({ ok: true, maintenance: saved }, 201)
})

adminMaintenancesRoutes.put('/:id', async (c) => {
  const db = c.get('db')
  const id = decodeRouteParam(c.req.param('id'))
  const existing = await getMaintenanceById(db, id)
  if (!existing) {
    return c.json({ error: 'Maintenance record not found' }, 404)
  }
  const body = await parseJsonBody(c, upsertMaintenanceSchema)
  const saved = await upsertMaintenance(db, body, id)
  return c.json({ ok: true, maintenance: saved })
})

adminMaintenancesRoutes.delete('/:id', async (c) => {
  const db = c.get('db')
  const id = decodeRouteParam(c.req.param('id'))
  await deleteMaintenance(db, id)
  return c.json({ ok: true })
})
