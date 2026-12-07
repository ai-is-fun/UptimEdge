import { createMiddleware } from 'hono/factory'
import { isAdminAuthenticated } from '../../auth'
import { ensureSchema } from '../../db/migrations'
import type { AppHonoEnv } from '../helpers'

export const requireDb = createMiddleware<AppHonoEnv>(async (c, next) => {
  const db = await ensureSchema(c.env)
  c.set('db', db)
  await next()
})

export const requireAdmin = createMiddleware<AppHonoEnv>(async (c, next) => {
  if (!(await isAdminAuthenticated(c.req.raw, c.env))) {
    return c.json({ error: 'Unauthorized' }, 401)
  }
  const db = await ensureSchema(c.env)
  c.set('db', db)
  await next()
})
