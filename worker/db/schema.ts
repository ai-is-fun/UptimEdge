import { index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core'

export const schemaMigrations = sqliteTable('schema_migrations', {
  id: text('id').primaryKey(),
  appliedAt: integer('applied_at').notNull(),
})

export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
})

export const monitors = sqliteTable('monitors', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  type: text('type').notNull().default('http'),
  active: integer('active').notNull().default(1),
  groupName: text('group_name').notNull().default(''),
  sortOrder: integer('sort_order').notNull().default(0),
  pinned: integer('pinned').notNull().default(0),
  intervalSec: integer('interval_sec').notNull().default(3600),
  retryIntervalSec: integer('retry_interval_sec'),
  timeoutMs: integer('timeout_ms').notNull().default(10000),
  maxRetries: integer('max_retries').notNull().default(1),
  retryCount: integer('retry_count').notNull().default(0),
  currentStatus: integer('current_status').notNull().default(2),
  lastCheckedAt: integer('last_checked_at').notNull().default(0),
  lastStatusChangeAt: integer('last_status_change_at').notNull().default(0),
  lastPushAt: integer('last_push_at').notNull().default(0),
  target: text('target').notNull().default(''),
  pushToken: text('push_token').unique(),
  configJson: text('config_json').notNull().default('{}'),
  notificationDisabled: integer('notification_disabled').notNull().default(0),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
})

export const heartbeats = sqliteTable(
  'heartbeats',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    monitorId: text('monitor_id').notNull(),
    status: integer('status').notNull(),
    ping: integer('ping').notNull().default(0),
    msg: text('msg').notNull().default(''),
    location: text('location').notNull().default(''),
    important: integer('important').notNull().default(0),
    duration: integer('duration').notNull().default(0),
    checkedAt: integer('checked_at').notNull(),
  },
  (table) => [
    index('idx_heartbeats_monitor_time').on(table.monitorId, table.checkedAt),
    index('idx_heartbeats_important').on(table.monitorId, table.important, table.checkedAt),
    index('idx_heartbeats_time').on(table.checkedAt),
    index('idx_heartbeats_time_status').on(table.checkedAt, table.status),
  ]
)

export const dailyStats = sqliteTable(
  'daily_stats',
  {
    monitorId: text('monitor_id').notNull(),
    day: text('day').notNull(),
    totalChecks: integer('total_checks').notNull().default(0),
    upChecks: integer('up_checks').notNull().default(0),
    downChecks: integer('down_checks').notNull().default(0),
    pingSum: integer('ping_sum').notNull().default(0),
    pingCount: integer('ping_count').notNull().default(0),
    pingMin: integer('ping_min').notNull().default(0),
    pingMax: integer('ping_max').notNull().default(0),
  },
  (table) => [
    primaryKey({ columns: [table.monitorId, table.day] }),
    index('idx_daily_stats_day').on(table.day),
  ]
)

export const notificationChannels = sqliteTable('notification_channels', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  type: text('type').notNull(),
  active: integer('active').notNull().default(1),
  isDefault: integer('is_default').notNull().default(0),
  configJson: text('config_json').notNull().default('{}'),
  createdAt: integer('created_at').notNull(),
})

export const monitorNotifications = sqliteTable(
  'monitor_notifications',
  {
    monitorId: text('monitor_id').notNull(),
    channelId: text('channel_id').notNull(),
  },
  (table) => [primaryKey({ columns: [table.monitorId, table.channelId] })]
)

export const statusPages = sqliteTable('status_pages', {
  slug: text('slug').primaryKey(),
  title: text('title').notNull(),
  description: text('description').notNull().default(''),
  logoUrl: text('logo_url').notNull().default(''),
  faviconUrl: text('favicon_url').notNull().default(''),
  customFooter: text('custom_footer').notNull().default(''),
  published: integer('published').notNull().default(1),
  isDefault: integer('is_default').notNull().default(0),
  password: text('password').notNull().default(''),
  badgeAuthExempt: integer('badge_auth_exempt').notNull().default(1),
  showPoweredBy: integer('show_powered_by').notNull().default(1),
  linksJson: text('links_json').notNull().default('[]'),
  groupsJson: text('groups_json').notNull().default('[]'),
  updatedAt: integer('updated_at').notNull(),
})

export const maintenances = sqliteTable('maintenances', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  body: text('body').notNull(),
  statusPageSlug: text('status_page_slug').notNull().default(''),
  monitorIdsJson: text('monitor_ids_json').notNull().default('[]'),
  startAt: integer('start_at').notNull(),
  endAt: integer('end_at'),
  color: text('color').notNull().default('amber'),
  createdAt: integer('created_at').notNull(),
})

export type MonitorDbRow = typeof monitors.$inferSelect
export type HeartbeatDbRow = typeof heartbeats.$inferSelect
export type DailyStatDbRow = typeof dailyStats.$inferSelect
export type ChannelDbRow = typeof notificationChannels.$inferSelect
export type StatusPageDbRow = typeof statusPages.$inferSelect
export type MaintenanceDbRow = typeof maintenances.$inferSelect
