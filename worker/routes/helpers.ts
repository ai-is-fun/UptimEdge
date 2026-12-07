import type { Context } from 'hono'
import { HTTPException } from 'hono/http-exception'
import type { ZodType } from 'zod'
import { safeDecodeURIComponent } from '../auth'
import type { Env } from '../env'

export type AppHonoEnv = {
  Bindings: Env
  Variables: {
    db: D1Database
  }
}

export const PUBLIC_CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-UptimEdge-UI',
}

export function decodeRouteParam(raw: string): string {
  const decoded = safeDecodeURIComponent(raw)
  if (decoded === null) {
    throw new HTTPException(400, { message: 'Invalid URL encoding in path parameter' })
  }
  return decoded
}

export async function readOptionalJson<T = Record<string, unknown>>(
  c: Context<AppHonoEnv>
): Promise<T | null> {
  const rawText = await c.req.text()
  if (!rawText.trim()) return null
  try {
    return JSON.parse(rawText) as T
  } catch {
    return null
  }
}

export async function parseJsonBody<T>(
  c: Context<AppHonoEnv>,
  schema: ZodType<T>,
  invalidMsg = 'Invalid JSON request body'
): Promise<T> {
  let raw: unknown
  try {
    raw = await c.req.json()
  } catch {
    throw new HTTPException(400, { message: invalidMsg })
  }
  const parsed = schema.safeParse(raw)
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]
    throw new HTTPException(400, {
      message: firstIssue?.message || invalidMsg,
    })
  }
  return parsed.data
}

export async function computeEtag(body: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(body))
  return (
    '"' +
    Array.from(new Uint8Array(digest).slice(0, 12))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('') +
    '"'
  )
}
