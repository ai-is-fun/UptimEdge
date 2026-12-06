import { getD1, type Env } from '../env'

let schemaReady = false

const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS monitors (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    type TEXT NOT NULL DEFAULT 'http',
    active INTEGER NOT NULL DEFAULT 1,
    group_name TEXT NOT NULL DEFAULT '',
    sort_order INTEGER NOT NULL DEFAULT 0,
    pinned INTEGER NOT NULL DEFAULT 0,
    interval_sec INTEGER NOT NULL DEFAULT 3600,
    timeout_ms INTEGER NOT NULL DEFAULT 10000,
    max_retries INTEGER NOT NULL DEFAULT 1,
    retry_count INTEGER NOT NULL DEFAULT 0,
    current_status INTEGER NOT NULL DEFAULT 2,
    last_checked_at INTEGER NOT NULL DEFAULT 0,
    last_status_change_at INTEGER NOT NULL DEFAULT 0,
    target TEXT NOT NULL DEFAULT '',
    push_token TEXT UNIQUE,
    config_json TEXT NOT NULL DEFAULT '{}',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS heartbeats (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    monitor_id TEXT NOT NULL,
    status INTEGER NOT NULL,
    ping INTEGER NOT NULL DEFAULT 0,
    msg TEXT NOT NULL DEFAULT '',
    location TEXT NOT NULL DEFAULT '',
    important INTEGER NOT NULL DEFAULT 0,
    duration INTEGER NOT NULL DEFAULT 0,
    checked_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_heartbeats_monitor_time ON heartbeats(monitor_id, checked_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_heartbeats_important ON heartbeats(monitor_id, important, checked_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_heartbeats_time ON heartbeats(checked_at)`,
  `CREATE TABLE IF NOT EXISTS daily_stats (
    monitor_id TEXT NOT NULL,
    day TEXT NOT NULL,
    total_checks INTEGER NOT NULL DEFAULT 0,
    up_checks INTEGER NOT NULL DEFAULT 0,
    down_checks INTEGER NOT NULL DEFAULT 0,
    ping_sum INTEGER NOT NULL DEFAULT 0,
    ping_count INTEGER NOT NULL DEFAULT 0,
    ping_min INTEGER NOT NULL DEFAULT 0,
    ping_max INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (monitor_id, day)
  )`,
  `CREATE TABLE IF NOT EXISTS notification_channels (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    type TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 1,
    is_default INTEGER NOT NULL DEFAULT 0,
    config_json TEXT NOT NULL DEFAULT '{}',
    created_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS monitor_notifications (
    monitor_id TEXT NOT NULL,
    channel_id TEXT NOT NULL,
    PRIMARY KEY (monitor_id, channel_id)
  )`,
  `CREATE TABLE IF NOT EXISTS status_pages (
    slug TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    logo_url TEXT NOT NULL DEFAULT '',
    favicon_url TEXT NOT NULL DEFAULT '',
    custom_footer TEXT NOT NULL DEFAULT '',
    published INTEGER NOT NULL DEFAULT 1,
    is_default INTEGER NOT NULL DEFAULT 0,
    password TEXT NOT NULL DEFAULT '',
    badge_auth_exempt INTEGER NOT NULL DEFAULT 1,
    show_powered_by INTEGER NOT NULL DEFAULT 1,
    links_json TEXT NOT NULL DEFAULT '[]',
    groups_json TEXT NOT NULL DEFAULT '[]',
    updated_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS maintenances (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    status_page_slug TEXT NOT NULL DEFAULT '',
    monitor_ids_json TEXT NOT NULL DEFAULT '[]',
    start_at INTEGER NOT NULL,
    end_at INTEGER,
    color TEXT NOT NULL DEFAULT 'amber',
    created_at INTEGER NOT NULL
  )`,
]

export async function ensureSchema(env: Env): Promise<D1Database> {
  const db = getD1(env)
  if (schemaReady) return db

  await db.batch(SCHEMA_STATEMENTS.map((sql) => db.prepare(sql)))

  const monitorCols = await db.prepare('PRAGMA table_info(monitors)').all<{ name: string }>()
  if (!monitorCols.results.some((c) => c.name === 'pinned')) {
    await db.prepare('ALTER TABLE monitors ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0').run()
  }

  // Ensure a default status page exists on fresh deployments
  const existingPage = await db
    .prepare('SELECT slug FROM status_pages LIMIT 1')
    .first<{ slug: string }>()

  if (!existingPage) {
    const now = Math.floor(Date.now() / 1000)
    await db
      .prepare(
        `INSERT OR IGNORE INTO status_pages
         (slug, title, description, published, is_default, updated_at)
         VALUES ('default', 'UptimEdge Status', 'Real-time service health and uptime metrics.', 1, 1, ?)`
      )
      .bind(now)
      .run()
  }

  schemaReady = true
  return db
}
