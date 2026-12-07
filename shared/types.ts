export type MonitorType = 'http' | 'tcp' | 'dns' | 'push'

// Status codes matching Uptime Kuma semantics
export const STATUS = {
  DOWN: 0,
  UP: 1,
  PENDING: 2,
  MAINTENANCE: 3,
} as const

export type MonitorStatusCode = (typeof STATUS)[keyof typeof STATUS]

export type MonitorConfigExtra = {
  // HTTP options
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'HEAD' | 'OPTIONS'
  expectedCodes?: number[]
  headers?: Record<string, string>
  body?: string
  keyword?: string
  forbiddenKeyword?: string
  jsonPath?: string
  jsonExpected?: string
  followRedirects?: boolean

  // DNS options
  dnsRecordType?: 'A' | 'AAAA' | 'CNAME' | 'MX' | 'TXT' | 'NS'
  dnsExpected?: string
  dohUrl?: string

  // Geo check proxy (HTTP/TCP)
  checkProxy?: string
  checkProxyFallback?: boolean

  // Display options
  description?: string
  url?: string // Clickable link on public status page
  hideLatencyChart?: boolean
}

export type MonitorRecord = {
  id: string
  name: string
  type: MonitorType
  active: boolean
  groupName: string
  sortOrder: number
  pinned: boolean
  intervalSec: number
  timeoutMs: number
  maxRetries: number
  retryCount: number
  currentStatus: MonitorStatusCode
  lastCheckedAt: number
  lastStatusChangeAt: number
  lastPushAt: number
  retryIntervalSec: number | null
  target: string
  pushToken: string | null
  config: MonitorConfigExtra
  notificationChannelIds: string[]
  createdAt: number
  updatedAt: number
}

export type PublicMonitorInfo = {
  id: string
  name: string
  type: MonitorType
  groupName: string
  pinned?: boolean
  intervalSec: number
  currentStatus: MonitorStatusCode
  lastCheckedAt: number
  description?: string
  url?: string
  hideLatencyChart?: boolean
  uptime24h: number | null
  uptime30d: number | null
  uptime90d: number | null
  avgPing24h: number | null
  latestPing: number | null
  latestLocation: string
  heartbeats: HeartbeatRecord[]
  dailyStats: DailyStatRecord[]
}

export type HeartbeatRecord = {
  id: number
  monitorId: string
  status: MonitorStatusCode
  ping: number
  msg: string
  location: string
  important: boolean
  duration: number
  checkedAt: number
}

export type DailyStatRecord = {
  monitorId: string
  day: string // YYYY-MM-DD (UTC)
  totalChecks: number
  upChecks: number
  downChecks: number
  pingSum: number
  pingCount: number
  pingMin: number
  pingMax: number
}

export type NotificationChannelType =
  'telegram' | 'discord' | 'feishu' | 'dingtalk' | 'wecom' | 'slack' | 'bark' | 'webhook'

export type NotificationChannelConfig = {
  // Telegram
  botToken?: string
  chatId?: string
  // Discord / Feishu / DingTalk / WeCom / Slack
  webhookUrl?: string
  // Bark
  serverUrl?: string
  deviceKey?: string
  // Custom Webhook
  url?: string
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH'
  payloadType?: 'json' | 'x-www-form-urlencoded' | 'param'
  headers?: Record<string, string>
  payload?: Record<string, unknown>
  timeoutMs?: number
}

export type NotificationChannel = {
  id: string
  name: string
  type: NotificationChannelType
  active: boolean
  isDefault: boolean
  config: NotificationChannelConfig
  createdAt: number
}

export type StatusPageLink = {
  label: string
  url: string
  highlight?: boolean
}

export type StatusPageGroup = {
  name: string
  monitorIds: string[]
}

export type StatusPageRecord = {
  slug: string
  title: string
  description: string
  logoUrl: string
  faviconUrl: string
  customFooter: string
  published: boolean
  isDefault: boolean
  password: string
  badgeAuthExempt: boolean
  showPoweredBy: boolean
  links: StatusPageLink[]
  groups: StatusPageGroup[]
  updatedAt: number
}

export type MaintenanceRecord = {
  id: string
  title: string
  body: string
  statusPageSlug: string
  monitorIds: string[]
  startAt: number
  endAt: number | null
  color: 'amber' | 'blue' | 'red' | 'emerald' | 'slate'
  createdAt: number
}

export type WebDavBackupConfig = {
  enabled: boolean
  url: string
  username: string
  password: string
  filenamePrefix: string
  autoBackupIntervalHours: number
  maxBackups: number
  lastBackupAt: number
  lastBackupAttemptAt: number
  lastBackupStatus: '' | 'ok' | 'error'
  lastBackupMessage: string
}

export type WebDavBackupFile = {
  name: string
  size: number
  lastModified: string
}

export type HomePageMode = 'landing' | 'status'

export type GlobalSettings = {
  timezone: string
  heartbeatRetentionDays: number
  defaultStatusPageSlug: string
  homePageMode: HomePageMode
  groupOrder: string[]
  pinnedGroups: string[]
  webdav: WebDavBackupConfig
}

export type PublicSiteInfoResponse = {
  homePageMode: HomePageMode
  defaultStatusPageSlug: string | null
  publicStatusPages: Array<{
    slug: string
    title: string
    description: string
    isDefault: boolean
  }>
}

export type PublicStatusPageResponse = {
  page: Omit<StatusPageRecord, 'password'> & { hasPassword: boolean }
  monitors: PublicMonitorInfo[]
  maintenances: MaintenanceRecord[]
  groupOrder?: string[]
  pinnedGroups?: string[]
  summary: {
    total: number
    up: number
    down: number
    pending: number
    maintenance: number
    lastCheckedAt: number
  }
  adminConfigured: boolean
}

export type PublicIncidentsResponse = {
  page: Omit<StatusPageRecord, 'password'> & { hasPassword: boolean }
  monitors: Array<{ id: string; name: string }>
  maintenances: MaintenanceRecord[]
}

export type AdminMonitorOverviewItem = MonitorRecord & {
  uptime24h: number | null
  uptime30d: number | null
  uptime90d: number | null
  avgPing24h: number | null
  latestPing: number | null
  latestLocation: string
  recentHeartbeats: HeartbeatRecord[]
}

export type AdminMonitorDetailResponse = {
  monitor: MonitorRecord
  uptime24h: number | null
  uptime7d: number | null
  uptime30d: number | null
  uptime90d: number | null
  avgPing24h: number | null
  latestPing: number | null
  latestLocation: string
  heartbeats: HeartbeatRecord[]
  importantEvents: HeartbeatRecord[]
  dailyStats: DailyStatRecord[]
}

export type CheckExecutionResult = {
  monitorId: string
  up: boolean
  ping: number
  msg: string
  location: string
}

export type FullBackupPayload = {
  schemaVersion: 1
  exportedAt: string
  redacted?: boolean
  settings: GlobalSettings
  monitors: MonitorRecord[]
  notificationChannels: NotificationChannel[]
  statusPages: StatusPageRecord[]
  maintenances: MaintenanceRecord[]
}
