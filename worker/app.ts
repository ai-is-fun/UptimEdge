import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { adminRoutes } from './routes/admin'
import { requireDb } from './routes/admin/middleware'
import { badgeRoutes } from './routes/badge'
import type { AppHonoEnv } from './routes/helpers'
import { publicRoutes } from './routes/public'
import { pushRoutes } from './routes/push'

export function createApp(): Hono<AppHonoEnv> {
  const app = new Hono<AppHonoEnv>().basePath('/api')

  app.onError((err, c) => {
    if (err instanceof HTTPException) {
      return c.json({ error: err.message }, err.status)
    }
    if (err instanceof URIError || err instanceof SyntaxError) {
      return c.json({ error: err.message }, 400)
    }
    console.error('Unhandled API error:', err)
    return c.json({ error: err instanceof Error ? err.message : 'Internal Server Error' }, 500)
  })

  app.notFound((c) => c.json({ error: 'API route not found' }, 404))

  // Public endpoints (DB initialized per request)
  app.use('/push/*', requireDb)
  app.use('/site', requireDb)
  app.use('/status', requireDb)
  app.use('/status/*', requireDb)
  app.use('/incidents', requireDb)
  app.use('/incidents/*', requireDb)
  app.use('/badge', requireDb)

  app.route('/push', pushRoutes)
  app.route('/badge', badgeRoutes)
  app.route('/admin', adminRoutes)
  app.route('/', publicRoutes)

  return app
}

export const app = createApp()
