import { Hono } from 'hono'
import { createStatusPageSchema, updateStatusPageSchema } from '@shared/schemas'
import {
  deleteStatusPage,
  getStatusPageBySlug,
  listStatusPages,
  upsertStatusPage,
} from '../../db/repositories'
import { decodeRouteParam, parseJsonBody, type AppHonoEnv } from '../helpers'

export const adminStatusPagesRoutes = new Hono<AppHonoEnv>()

adminStatusPagesRoutes.post('/', async (c) => {
  const db = c.get('db')
  const body = await parseJsonBody(c, createStatusPageSchema)
  const existing = await getStatusPageBySlug(db, body.slug)
  if (existing) {
    return c.json({ error: 'Status page slug already exists' }, 409)
  }
  const saved = await upsertStatusPage(db, body)
  return c.json({ ok: true, statusPage: saved }, 201)
})

adminStatusPagesRoutes.put('/:slug', async (c) => {
  const db = c.get('db')
  const slug = decodeRouteParam(c.req.param('slug'))
  const existing = await getStatusPageBySlug(db, slug)
  if (!existing) {
    return c.json({ error: 'Status page not found' }, 404)
  }
  const body = await parseJsonBody(c, updateStatusPageSchema)
  const saved = await upsertStatusPage(db, { ...body, slug })
  return c.json({ ok: true, statusPage: saved })
})

adminStatusPagesRoutes.delete('/:slug', async (c) => {
  const db = c.get('db')
  const slug = decodeRouteParam(c.req.param('slug'))
  const existing = await getStatusPageBySlug(db, slug)
  if (!existing) {
    return c.json({ error: 'Status page not found' }, 404)
  }
  const allPages = await listStatusPages(db)
  if (allPages.length <= 1) {
    return c.json({ error: 'Cannot delete the last remaining status page' }, 400)
  }
  await deleteStatusPage(db, slug)
  return c.json({ ok: true })
})
