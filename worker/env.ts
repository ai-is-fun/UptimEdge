import type { RemoteChecker } from './index'

export interface Env {
  DB?: D1Database
  UPTIMEDGE_DB?: D1Database
  UPTIMEFLARE_D1?: D1Database
  REMOTE_CHECKER_DO?: DurableObjectNamespace<RemoteChecker>
  ASSETS?: Fetcher
  ADMIN_PASSWORD?: string
  SITE_PASSWORD?: string
  [key: string]: unknown
}

const RESERVED_ENV_KEYS = new Set([
  'DB',
  'UPTIMEDGE_DB',
  'UPTIMEFLARE_D1',
  'REMOTE_CHECKER_DO',
  'ASSETS',
  'ADMIN_PASSWORD',
  'SITE_PASSWORD',
])

export function getD1(env: Env): D1Database {
  const db = env.DB ?? env.UPTIMEDGE_DB ?? env.UPTIMEFLARE_D1
  if (!db) {
    throw new Error(
      'Cloudflare D1 binding not found. Bind a D1 database as DB in wrangler.toml or Cloudflare Dashboard.'
    )
  }
  return db
}

export function listCustomSecretKeys(env: Env): string[] {
  return Object.keys(env)
    .filter((key) => !RESERVED_ENV_KEYS.has(key) && typeof env[key] === 'string')
    .sort()
}

export function resolveSecretString(input: string, env: Env): string {
  return input.replace(/\$\{([A-Z0-9_]+)\}/g, (match, name: string) => {
    if (RESERVED_ENV_KEYS.has(name)) return match
    const val = env[name]
    return typeof val === 'string' ? val : match
  })
}

export function resolveSecretValue<T>(value: T, env: Env): T {
  if (typeof value === 'string') {
    return resolveSecretString(value, env) as unknown as T
  }
  if (Array.isArray(value)) {
    return value.map((item) => resolveSecretValue(item, env)) as unknown as T
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = resolveSecretValue(v, env)
    }
    return out as T
  }
  return value
}
