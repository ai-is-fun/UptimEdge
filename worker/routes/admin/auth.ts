import { Hono } from 'hono'
import { z } from 'zod'
import {
  ADMIN_COOKIE_NAME,
  buildCookieHeader,
  createSessionToken,
  isAdminAuthenticated,
  isAdminConfigured,
  timingSafeEqual,
} from '../../auth'
import { listCustomSecretKeys } from '../../env'
import { readOptionalJson, type AppHonoEnv } from '../helpers'

export const adminAuthRoutes = new Hono<AppHonoEnv>()

const loginSchema = z.object({
  password: z.string().default(''),
})

adminAuthRoutes.get('/status', async (c) => {
  const configured = isAdminConfigured(c.env)
  const authenticated = configured ? await isAdminAuthenticated(c.req.raw, c.env) : false
  return c.json(
    {
      configured,
      authenticated,
      secretKeys: authenticated ? listCustomSecretKeys(c.env) : [],
    },
    200,
    { 'Cache-Control': 'no-store' }
  )
})

adminAuthRoutes.post('/login', async (c) => {
  if (!isAdminConfigured(c.env)) {
    return c.json({ error: 'Admin console is not configured.' }, 503)
  }
  const raw = await readOptionalJson(c)
  const parsed = loginSchema.safeParse(raw ?? {})
  const input = parsed.success ? parsed.data.password : ''
  const expected = c.env.ADMIN_PASSWORD!.trim()
  if (!input || !timingSafeEqual(input, expected)) {
    return c.json({ error: 'Invalid password' }, 401)
  }
  const token = await createSessionToken(expected, 'admin')
  return c.json({ ok: true }, 200, {
    'Set-Cookie': buildCookieHeader(ADMIN_COOKIE_NAME, token, c.req.raw),
    'Cache-Control': 'no-store',
  })
})

adminAuthRoutes.post('/logout', (c) => {
  return c.json({ ok: true }, 200, {
    'Set-Cookie': buildCookieHeader(ADMIN_COOKIE_NAME, '', c.req.raw, 0),
    'Cache-Control': 'no-store',
  })
})
