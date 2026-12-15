import { getD1, type Env } from '../env'

type Migration = {
  id: string
  up: (d1: D1Database) => Promise<void>
}

const BASELINE_STATEMENTS = [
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
    retry_interval_sec INTEGER,
    timeout_ms INTEGER NOT NULL DEFAULT 10000,
    max_retries INTEGER NOT NULL DEFAULT 1,
    retry_count INTEGER NOT NULL DEFAULT 0,
    current_status INTEGER NOT NULL DEFAULT 2,
    last_checked_at INTEGER NOT NULL DEFAULT 0,
    last_status_change_at INTEGER NOT NULL DEFAULT 0,
    last_push_at INTEGER NOT NULL DEFAULT 0,
    target TEXT NOT NULL DEFAULT '',
    push_token TEXT UNIQUE,
    config_json TEXT NOT NULL DEFAULT '{}',
    notification_disabled INTEGER NOT NULL DEFAULT 0,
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

async function getTableColumns(d1: D1Database, tableName: string): Promise<Set<string>> {
  const { results } = await d1.prepare(`PRAGMA table_info(${tableName})`).all<{ name: string }>()
  return new Set(results.map((r) => r.name))
}

const MIGRATIONS: Migration[] = [
  {
    id: '001_baseline',
    async up(d1) {
      await d1.batch(BASELINE_STATEMENTS.map((sql) => d1.prepare(sql)))

      const monitorCols = await getTableColumns(d1, 'monitors')
      if (!monitorCols.has('pinned')) {
        await d1.prepare('ALTER TABLE monitors ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0').run()
      }

      const existingPage = await d1
        .prepare('SELECT slug FROM status_pages LIMIT 1')
        .first<{ slug: string }>()

      if (!existingPage) {
        const now = Math.floor(Date.now() / 1000)
        await d1
          .prepare(
            `INSERT OR IGNORE INTO status_pages
             (slug, title, description, published, is_default, updated_at)
             VALUES ('default', 'UptimEdge Status', 'Real-time service health and uptime metrics.', 1, 1, ?)`
          )
          .bind(now)
          .run()
      }
    },
  },
  {
    id: '002_perf_indexes_and_scheduler',
    async up(d1) {
      await d1.batch([
        d1.prepare('CREATE INDEX IF NOT EXISTS idx_daily_stats_day ON daily_stats(day)'),
        d1.prepare(
          'CREATE INDEX IF NOT EXISTS idx_heartbeats_time_status ON heartbeats(checked_at, status)'
        ),
      ])

      const monitorCols = await getTableColumns(d1, 'monitors')
      if (!monitorCols.has('last_push_at')) {
        await d1
          .prepare('ALTER TABLE monitors ADD COLUMN last_push_at INTEGER NOT NULL DEFAULT 0')
          .run()
      }
      if (!monitorCols.has('retry_interval_sec')) {
        await d1.prepare('ALTER TABLE monitors ADD COLUMN retry_interval_sec INTEGER').run()
      }

      // Backfill last_push_at for existing push monitors upgrading from v1
      await d1
        .prepare(
          `UPDATE monitors
           SET last_push_at = last_checked_at
           WHERE type = 'push' AND last_push_at = 0 AND last_checked_at > 0`
        )
        .run()
    },
  },
  {
    id: '003_global_default_notifications',
    async up(d1) {
      const monitorCols = await getTableColumns(d1, 'monitors')
      if (!monitorCols.has('notification_disabled')) {
        await d1
          .prepare(
            'ALTER TABLE monitors ADD COLUMN notification_disabled INTEGER NOT NULL DEFAULT 0'
          )
          .run()
      }

      const existingSetting = await d1
        .prepare("SELECT value FROM settings WHERE key = 'defaultNotificationChannelIds'")
        .first<{ value: string }>()

      if (!existingSetting) {
        const defaultChannels = await d1
          .prepare(
            'SELECT id FROM notification_channels WHERE is_default = 1 ORDER BY created_at ASC'
          )
          .all<{ id: string }>()
        const ids = defaultChannels.results.map((r) => r.id)
        await d1
          .prepare(
            "INSERT OR IGNORE INTO settings (key, value) VALUES ('defaultNotificationChannelIds', ?)"
          )
          .bind(JSON.stringify(ids))
          .run()
      }
    },
  },
]

const readyDatabases = new WeakSet<D1Database>()
const initLocks = new WeakMap<D1Database, Promise<void>>()

async function runMigrations(d1: D1Database): Promise<void> {
  await d1
    .prepare(
      `CREATE TABLE IF NOT EXISTS schema_migrations (
        id TEXT PRIMARY KEY,
        applied_at INTEGER NOT NULL
      )`
    )
    .run()

  const appliedRes = await d1.prepare('SELECT id FROM schema_migrations').all<{ id: string }>()
  const applied = new Set(appliedRes.results.map((r) => r.id))

  for (const migration of MIGRATIONS) {
    if (applied.has(migration.id)) continue
    await migration.up(d1)
    const now = Math.floor(Date.now() / 1000)
    await d1
      .prepare('INSERT OR IGNORE INTO schema_migrations (id, applied_at) VALUES (?, ?)')
      .bind(migration.id, now)
      .run()
  }
}

export async function ensureSchemaForDb(d1: D1Database): Promise<void> {
  if (readyDatabases.has(d1)) return

  let pending = initLocks.get(d1)
  if (!pending) {
    pending = runMigrations(d1)
      .then(() => {
        readyDatabases.add(d1)
      })
      .finally(() => {
        initLocks.delete(d1)
      })
    initLocks.set(d1, pending)
  }

  await pending
}

export async function ensureSchema(env: Env): Promise<D1Database> {
  const d1 = getD1(env)
  await ensureSchemaForDb(d1)
  return d1
}
