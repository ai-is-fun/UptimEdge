<script setup lang="ts">
import { computed, h, onMounted, onUnmounted, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import {
  Activity,
  Bell,
  CalendarClock,
  Check,
  ChevronDown,
  Copy,
  Download,
  ExternalLink,
  KeyRound,
  LayoutGrid,
  Lock,
  LogOut,
  Menu,
  Moon,
  Monitor as MonitorIcon,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Search,
  Settings,
  ShieldAlert,
  Sun,
  Trash2,
  Upload,
  Pencil,
  CopyPlus,
  RotateCcw,
} from '@lucide/vue'
import { getUptimeColor } from '@shared/color'
import {
  STATUS,
  type AdminMonitorDetailResponse,
  type AdminMonitorOverviewItem,
  type GlobalSettings,
  type MaintenanceRecord,
  type MonitorRecord,
  type NotificationChannel,
  type StatusPageRecord,
} from '@shared/types'
import { useTheme } from '@/composables/useTheme'
import {
  NAlert,
  NButton,
  NCard,
  NDataTable,
  NDrawer,
  NDrawerContent,
  NEmpty,
  NInput,
  NInputNumber,
  NLayout,
  NLayoutContent,
  NLayoutHeader,
  NLayoutSider,
  NMenu,
  NSpin,
  NStatistic,
  NTag,
  type DataTableColumns,
  type MenuOption,
} from 'naive-ui'
import { useAdminFeedback } from '@/composables/useAdminFeedback'
import LanguageSwitcher from '@/components/LanguageSwitcher.vue'
import { formatDateTime, formatDuration } from '@/utils/time'
import { codeToCountry } from '@/utils/iata'
import StatusBadge from '@/components/StatusBadge.vue'
import HeartbeatBar from '@/components/HeartbeatBar.vue'
import DailyUptimeBar from '@/components/DailyUptimeBar.vue'
import LatencyChart from '@/components/LatencyChart.vue'
import MonitorFormModal from '@/components/admin/MonitorFormModal.vue'
import NotificationFormModal from '@/components/admin/NotificationFormModal.vue'
import StatusPageFormModal from '@/components/admin/StatusPageFormModal.vue'
import MaintenanceFormModal from '@/components/admin/MaintenanceFormModal.vue'

const { t, locale } = useI18n()
const route = useRoute()
const router = useRouter()
const { themeMode, cycleTheme } = useTheme()
const toast = useAdminFeedback()

// Responsive breakpoints (never use Tailwind display utilities directly on Naive UI components)
const viewportWidth = ref(typeof window !== 'undefined' ? window.innerWidth : 1280)
const isSmUp = computed(() => viewportWidth.value >= 640)
const isMdUp = computed(() => viewportWidth.value >= 768)
const isDesktop = computed(() => viewportWidth.value >= 1024)
const mobileNavOpen = ref(false)
watch(isDesktop, (desktop) => {
  if (desktop) mobileNavOpen.value = false
})

function onWindowResize() {
  viewportWidth.value = window.innerWidth
}

// Auth state
const checkingAuth = ref(true)
const adminConfigured = ref(false)
const authenticated = ref(false)
const loginPassword = ref('')
const loginError = ref('')
const loggingIn = ref(false)

// Dashboard data
type AdminTab = 'monitors' | 'status-pages' | 'notifications' | 'maintenances' | 'settings'
const ADMIN_TABS: AdminTab[] = ['monitors', 'status-pages', 'notifications', 'maintenances', 'settings']
function tabFromQuery(): AdminTab {
  const q = route.query.tab
  if (q === 'statusPages') return 'status-pages'
  return ADMIN_TABS.includes(q as AdminTab) ? (q as AdminTab) : 'monitors'
}
const activeTab = ref<AdminTab>(tabFromQuery())
watch(activeTab, (tab) => {
  if (route.query.tab !== tab) router.replace({ query: { ...route.query, tab } })
})
watch(
  () => route.query.tab,
  () => {
    const next = tabFromQuery()
    if (next !== activeTab.value) activeTab.value = next
  }
)
const loadingDashboard = ref(false)
const monitors = ref<AdminMonitorOverviewItem[]>([])
const notificationChannels = ref<NotificationChannel[]>([])
const statusPages = ref<StatusPageRecord[]>([])
const maintenances = ref<MaintenanceRecord[]>([])
const settings = ref<GlobalSettings>({
  timezone: 'UTC',
  heartbeatRetentionDays: 14,
  defaultStatusPageSlug: 'default',
})
const secretKeys = ref<string[]>([])
const globalSitePasswordSet = ref(false)

// Split-pane monitor selection & filters
const searchQuery = ref('')
const statusFilter = ref<'all' | 'up' | 'down' | 'paused'>('all')
const selectedMonitorId = ref<string | null>(null)
const selectedDetail = ref<AdminMonitorDetailResponse | null>(null)
const loadingDetail = ref(false)
const runningAllChecks = ref(false)
const checkingSingle = ref(false)

// Modals
const monitorModalOpen = ref(false)
const editingMonitor = ref<MonitorRecord | null>(null)

const channelModalOpen = ref(false)
const editingChannel = ref<NotificationChannel | null>(null)

const pageModalOpen = ref(false)
const editingPage = ref<StatusPageRecord | null>(null)

const maintModalOpen = ref(false)
const editingMaint = ref<MaintenanceRecord | null>(null)

// Settings form
const savingSettings = ref(false)
const importFileInput = ref<HTMLInputElement | null>(null)

let refreshTimer: ReturnType<typeof setInterval> | null = null
let syncingDashboard = false
let detailRequestSeq = 0

async function checkAuthStatus() {
  checkingAuth.value = true
  try {
    const resp = await fetch('/api/admin/status', { credentials: 'same-origin' })
    const data = (await resp.json()) as {
      configured?: boolean
      authenticated?: boolean
      secretKeys?: string[]
    }
    adminConfigured.value = Boolean(data.configured)
    if (data.authenticated) {
      authenticated.value = await loadDashboard()
    } else {
      authenticated.value = false
    }
  } finally {
    checkingAuth.value = false
  }
}

async function handleLogin() {
  if (!loginPassword.value) return
  loggingIn.value = true
  loginError.value = ''
  try {
    const resp = await fetch('/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ password: loginPassword.value }),
    })
    if (!resp.ok) {
      const data = (await resp.json().catch(() => ({}))) as { error?: string }
      if (resp.status === 401) loginError.value = t('auth.invalidPassword')
      else if (resp.status === 503) loginError.value = t('admin.loginNotConfigured')
      else loginError.value = data.error || t('admin.toast.operationFailed')
      return
    }
    loginPassword.value = ''
    const loaded = await loadDashboard()
    if (loaded) {
      authenticated.value = true
    }
  } finally {
    loggingIn.value = false
  }
}

async function handleLogout() {
  await fetch('/api/admin/logout', { method: 'POST', credentials: 'same-origin' })
  authenticated.value = false
  selectedMonitorId.value = null
  selectedDetail.value = null
}

async function loadDashboard(silent = false): Promise<boolean> {
  syncingDashboard = true
  if (!silent) loadingDashboard.value = true
  try {
    const resp = await fetch('/api/admin/dashboard', { credentials: 'same-origin' })
    if (resp.status === 401) {
      authenticated.value = false
      return false
    }
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`)
    const data = (await resp.json()) as {
      monitors: AdminMonitorOverviewItem[]
      notificationChannels: NotificationChannel[]
      statusPages: StatusPageRecord[]
      maintenances: MaintenanceRecord[]
      settings: GlobalSettings
      secretKeys: string[]
      globalSitePasswordSet: boolean
    }
    monitors.value = data.monitors
    notificationChannels.value = data.notificationChannels
    statusPages.value = data.statusPages
    maintenances.value = data.maintenances
    settings.value = data.settings
    secretKeys.value = data.secretKeys
    globalSitePasswordSet.value = data.globalSitePasswordSet

    if (!selectedMonitorId.value && data.monitors.length > 0) {
      selectedMonitorId.value = data.monitors[0].id
    } else if (
      selectedMonitorId.value &&
      !data.monitors.some((m) => m.id === selectedMonitorId.value)
    ) {
      selectedMonitorId.value = data.monitors[0]?.id ?? null
    }

    if (selectedMonitorId.value) {
      await loadMonitorDetail(selectedMonitorId.value, silent)
    } else {
      selectedDetail.value = null
    }
    return true
  } catch (e: unknown) {
    if (!silent) toast.error(e instanceof Error ? e.message : t('admin.toast.loadFailed'))
    return true
  } finally {
    syncingDashboard = false
    loadingDashboard.value = false
  }
}

async function loadMonitorDetail(id: string, silent = false) {
  const seq = ++detailRequestSeq
  if (!silent) loadingDetail.value = true
  try {
    const resp = await fetch(`/api/admin/monitors/${encodeURIComponent(id)}`, {
      credentials: 'same-origin',
    })
    if (!resp.ok) return
    const detail = (await resp.json()) as AdminMonitorDetailResponse
    if (seq === detailRequestSeq) {
      selectedDetail.value = detail
    }
  } finally {
    if (seq === detailRequestSeq) {
      loadingDetail.value = false
    }
  }
}

watch(selectedMonitorId, (id) => {
  if (syncingDashboard) return
  if (!id) {
    selectedDetail.value = null
  } else {
    const mon = monitors.value.find((m) => m.id === id)
    if (mon) ensureMonitorGroupExpanded(mon)
    if (authenticated.value) {
      loadMonitorDetail(id)
    }
  }
})

onMounted(() => {
  window.addEventListener('resize', onWindowResize)
  checkAuthStatus()
  refreshTimer = setInterval(() => {
    if (authenticated.value && document.visibilityState === 'visible' && activeTab.value === 'monitors') {
      loadDashboard(true)
    }
  }, 30_000)
})

onUnmounted(() => {
  window.removeEventListener('resize', onWindowResize)
  if (refreshTimer) clearInterval(refreshTimer)
})

// Computed stats & filtered sidebar list
const summaryCounts = computed(() => {
  let up = 0
  let down = 0
  let pending = 0
  let paused = 0
  for (const m of monitors.value) {
    if (!m.active) paused++
    else if (m.currentStatus === STATUS.UP) up++
    else if (m.currentStatus === STATUS.DOWN) down++
    else pending++
  }
  return { total: monitors.value.length, up, down, pending, paused }
})

const filteredMonitors = computed(() => {
  const q = searchQuery.value.trim().toLowerCase()
  return monitors.value.filter((m) => {
    if (statusFilter.value === 'up' && (!m.active || m.currentStatus !== STATUS.UP)) return false
    if (statusFilter.value === 'down' && (!m.active || m.currentStatus !== STATUS.DOWN)) return false
    if (statusFilter.value === 'paused' && m.active) return false
    if (q) {
      const hay = `${m.name} ${m.target} ${m.groupName} ${m.type}`.toLowerCase()
      if (!hay.includes(q)) return false
    }
    return true
  })
})

const existingGroups = computed(() => {
  const set = new Set<string>()
  for (const m of monitors.value) {
    const name = m.groupName.trim()
    if (name) set.add(name)
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b))
})

const collapsedGroups = ref<string[]>([])

function groupKeyForMonitor(mon: Pick<MonitorRecord, 'groupName'>): string {
  const name = mon.groupName.trim()
  return name ? `group:${name}` : '__ungrouped__'
}

function toggleGroup(key: string) {
  if (collapsedGroups.value.includes(key)) {
    collapsedGroups.value = collapsedGroups.value.filter((k) => k !== key)
  } else {
    collapsedGroups.value = [...collapsedGroups.value, key]
  }
}

function isGroupExpanded(key: string): boolean {
  if (searchQuery.value.trim().length > 0) return true
  return !collapsedGroups.value.includes(key)
}

function ensureMonitorGroupExpanded(mon: Pick<MonitorRecord, 'groupName'>) {
  const key = groupKeyForMonitor(mon)
  if (collapsedGroups.value.includes(key)) {
    collapsedGroups.value = collapsedGroups.value.filter((k) => k !== key)
  }
}

const groupedMonitors = computed(() => {
  const named = new Map<string, AdminMonitorOverviewItem[]>()
  const ungrouped: AdminMonitorOverviewItem[] = []

  for (const m of filteredMonitors.value) {
    const name = m.groupName.trim()
    if (!name) {
      ungrouped.push(m)
      continue
    }
    const list = named.get(name)
    if (list) list.push(m)
    else named.set(name, [m])
  }

  const countDown = (items: AdminMonitorOverviewItem[]) =>
    items.filter((m) => m.active && m.currentStatus === STATUS.DOWN).length

  const groups: Array<{
    key: string
    label: string
    isUngrouped: boolean
    items: AdminMonitorOverviewItem[]
    downCount: number
  }> = []

  for (const [name, items] of named.entries()) {
    groups.push({
      key: `group:${name}`,
      label: name,
      isUngrouped: false,
      items,
      downCount: countDown(items),
    })
  }

  if (ungrouped.length > 0) {
    groups.push({
      key: '__ungrouped__',
      label: t('admin.monitors.ungrouped'),
      isUngrouped: true,
      items: ungrouped,
      downCount: countDown(ungrouped),
    })
  }

  return groups
})

const selectedPushUrl = computed(() => {
  const mon = selectedDetail.value?.monitor
  if (!mon || mon.type !== 'push' || !mon.pushToken) return ''
  return `${window.location.origin}/api/push/${mon.pushToken}?status=up&msg=OK&ping=`
})

const monitorNameMap = computed(() => {
  const out: Record<string, string> = {}
  for (const m of monitors.value) out[m.id] = m.name
  return out
})

// Actions
async function runAllChecksNow() {
  runningAllChecks.value = true
  try {
    const resp = await fetch('/api/admin/run-checks', {
      method: 'POST',
      credentials: 'same-origin',
    })
    const data = (await resp.json()) as {
      ok?: boolean
      summary?: { checkedCount: number; upCount: number; downCount: number; pendingCount: number }
      error?: string
    }
    if (!resp.ok) throw new Error(data.error || `HTTP ${resp.status}`)
    const s = data.summary
    toast.success(
      s
        ? t('admin.toast.checksSummary', {
            checked: s.checkedCount,
            up: s.upCount,
            down: s.downCount,
            pending: s.pendingCount,
          })
        : t('admin.toast.checksCompleted')
    )
    await loadDashboard(true)
  } catch (e: unknown) {
    toast.error(e instanceof Error ? e.message : t('admin.toast.checkRunFailed'))
  } finally {
    runningAllChecks.value = false
  }
}

async function checkSingleMonitor(id: string) {
  checkingSingle.value = true
  try {
    const resp = await fetch(`/api/admin/monitors/${encodeURIComponent(id)}/check`, {
      method: 'POST',
      credentials: 'same-origin',
    })
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`)
    toast.success(t('admin.toast.monitorCheckFinished'))
    await loadDashboard(true)
  } catch (e: unknown) {
    toast.error(e instanceof Error ? e.message : t('admin.toast.checkFailed'))
  } finally {
    checkingSingle.value = false
  }
}

async function togglePauseMonitor(mon: MonitorRecord) {
  const resp = await fetch(`/api/admin/monitors/${encodeURIComponent(mon.id)}/toggle`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify({ active: !mon.active }),
  })
  if (resp.ok) {
    toast.success(t(mon.active ? 'admin.toast.pausedMonitor' : 'admin.toast.resumedMonitor', { name: mon.name }))
    await loadDashboard(true)
  }
}

async function cloneMonitor(id: string) {
  const resp = await fetch(`/api/admin/monitors/${encodeURIComponent(id)}/clone`, {
    method: 'POST',
    credentials: 'same-origin',
  })
  const data = (await resp.json()) as { monitor?: MonitorRecord }
  if (resp.ok && data.monitor) {
    toast.success(t('admin.toast.clonedMonitor', { name: data.monitor.name }))
    selectedMonitorId.value = data.monitor.id
    await loadDashboard(true)
  }
}

async function clearSingleMonitorHistory(mon: MonitorRecord) {
  if (!(await toast.confirm({ title: t('admin.confirm.clearMonitorHistoryTitle'), content: t('admin.confirm.clearMonitorHistory', { name: mon.name }), positiveText: t('admin.clearHistory') }))) return
  const resp = await fetch(`/api/admin/monitors/${encodeURIComponent(mon.id)}/clear`, {
    method: 'POST',
    credentials: 'same-origin',
  })
  if (resp.ok) {
    toast.success(t('admin.toast.historyCleared'))
    await loadDashboard(true)
  }
}

async function removeMonitor(mon: MonitorRecord) {
  if (!(await toast.confirm({ title: t('admin.confirm.deleteMonitorTitle'), content: t('admin.confirm.deleteMonitor', { name: mon.name }), positiveText: t('admin.delete') }))) return
  const resp = await fetch(`/api/admin/monitors/${encodeURIComponent(mon.id)}`, {
    method: 'DELETE',
    credentials: 'same-origin',
  })
  if (resp.ok) {
    toast.success(t('admin.toast.deletedMonitor', { name: mon.name }))
    if (selectedMonitorId.value === mon.id) selectedMonitorId.value = null
    await loadDashboard(true)
  }
}

function openCreateMonitor() {
  editingMonitor.value = null
  monitorModalOpen.value = true
}

function openEditMonitor(mon: MonitorRecord) {
  editingMonitor.value = mon
  monitorModalOpen.value = true
}

async function onMonitorSaved(mon: MonitorRecord) {
  monitorModalOpen.value = false
  ensureMonitorGroupExpanded(mon)
  selectedMonitorId.value = mon.id
  toast.success(t('admin.toast.savedMonitor', { name: mon.name }))
  await loadDashboard(true)
}

// Notification channels
function openCreateChannel() {
  editingChannel.value = null
  channelModalOpen.value = true
}

function openEditChannel(ch: NotificationChannel) {
  editingChannel.value = ch
  channelModalOpen.value = true
}

async function onChannelSaved(ch: NotificationChannel) {
  channelModalOpen.value = false
  toast.success(t('admin.toast.savedChannel', { name: ch.name }))
  await loadDashboard(true)
}

async function removeChannel(ch: NotificationChannel) {
  if (!(await toast.confirm({ title: t('admin.confirm.deleteChannelTitle'), content: t('admin.confirm.deleteChannel', { name: ch.name }), positiveText: t('admin.delete') }))) return
  const resp = await fetch(`/api/admin/notifications/${encodeURIComponent(ch.id)}`, {
    method: 'DELETE',
    credentials: 'same-origin',
  })
  if (resp.ok) {
    toast.success(t('admin.toast.deletedChannel'))
    await loadDashboard(true)
  }
}

// Status pages
function openCreatePage() {
  editingPage.value = null
  pageModalOpen.value = true
}

function openEditPage(page: StatusPageRecord) {
  editingPage.value = page
  pageModalOpen.value = true
}

async function onPageSaved(page: StatusPageRecord) {
  pageModalOpen.value = false
  toast.success(t('admin.toast.savedPage', { slug: page.slug }))
  await loadDashboard(true)
}

async function removePage(page: StatusPageRecord) {
  if (!(await toast.confirm({ title: t('admin.confirm.deletePageTitle'), content: t('admin.confirm.deletePage', { slug: page.slug }), positiveText: t('admin.delete') }))) return
  const resp = await fetch(`/api/admin/status-pages/${encodeURIComponent(page.slug)}`, {
    method: 'DELETE',
    credentials: 'same-origin',
  })
  const data = (await resp.json().catch(() => ({}))) as { error?: string }
  if (!resp.ok) {
    toast.error(data.error || t('admin.toast.deletePageFailed'))
    return
  }
  toast.success(t('admin.toast.deletedPage'))
  await loadDashboard(true)
}

// Maintenances
function openCreateMaint() {
  editingMaint.value = null
  maintModalOpen.value = true
}

function openEditMaint(m: MaintenanceRecord) {
  editingMaint.value = m
  maintModalOpen.value = true
}

async function onMaintSaved() {
  maintModalOpen.value = false
  toast.success(t('admin.toast.savedMaintenance'))
  await loadDashboard(true)
}

async function removeMaint(m: MaintenanceRecord) {
  if (!(await toast.confirm({ title: t('admin.confirm.deleteMaintenanceTitle'), content: t('admin.confirm.deleteMaintenance', { title: m.title }), positiveText: t('admin.delete') }))) return
  const resp = await fetch(`/api/admin/maintenances/${encodeURIComponent(m.id)}`, {
    method: 'DELETE',
    credentials: 'same-origin',
  })
  if (resp.ok) {
    toast.success(t('admin.toast.deletedMaintenance'))
    await loadDashboard(true)
  }
}

// Settings & Backup
async function saveSettings() {
  savingSettings.value = true
  try {
    const resp = await fetch('/api/admin/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify(settings.value),
    })
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`)
    toast.success(t('admin.toast.settingsSaved'))
  } catch (e: unknown) {
    toast.error(e instanceof Error ? e.message : t('admin.toast.saveFailed'))
  } finally {
    savingSettings.value = false
  }
}

async function exportBackup() {
  const resp = await fetch('/api/admin/backup', { credentials: 'same-origin' })
  if (!resp.ok) {
    toast.error(t('admin.toast.exportFailed'))
    return
  }
  const text = await resp.text()
  const blob = new Blob([text], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `uptimedge-backup-${new Date().toISOString().slice(0, 10)}.json`
  a.click()
  URL.revokeObjectURL(url)
  toast.success(t('admin.toast.exportSuccess'))
}

async function handleImportFile(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0]
  if (!file) return
  try {
    const text = await file.text()
    const parsed = JSON.parse(text)
    const resp = await fetch('/api/admin/backup/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify(parsed),
    })
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`)
    toast.success(t('admin.toast.importSuccess'))
    await loadDashboard()
  } catch (err: unknown) {
    toast.error(t('admin.toast.importFailed', { reason: err instanceof Error ? err.message : String(err) }))
  } finally {
    if (importFileInput.value) importFileInput.value.value = ''
  }
}

async function clearAllHeartbeats() {
  if (!(await toast.confirm({ title: t('admin.confirm.clearAllHistoryTitle'), content: t('admin.confirm.clearAllHistory'), positiveText: t('admin.clearHistory') }))) return
  const resp = await fetch('/api/admin/clear-all-heartbeats', {
    method: 'POST',
    credentials: 'same-origin',
  })
  if (resp.ok) {
    toast.success(t('admin.toast.allHistoryCleared'))
    await loadDashboard(true)
  }
}

async function copyText(str: string) {
  await navigator.clipboard.writeText(str)
  toast.success(t('admin.copied'))
}

function getBadgeMarkdown(monitorId: string): string {
  const origin = window.location.origin
  const endpoint = encodeURIComponent(`${origin}/api/badge?id=${monitorId}`)
  return `![Status](https://img.shields.io/endpoint?url=${endpoint})`
}

const menuOptions = computed<MenuOption[]>(() => [
  { key: 'monitors', label: t('admin.tabs.monitors'), icon: () => h(Activity, { class: 'h-4 w-4' }) },
  { key: 'status-pages', label: t('admin.tabs.statusPages'), icon: () => h(LayoutGrid, { class: 'h-4 w-4' }) },
  { key: 'notifications', label: t('admin.tabs.notifications'), icon: () => h(Bell, { class: 'h-4 w-4' }) },
  { key: 'maintenances', label: t('admin.tabs.maintenances'), icon: () => h(CalendarClock, { class: 'h-4 w-4' }) },
  { key: 'settings', label: t('admin.tabs.settings'), icon: () => h(Settings, { class: 'h-4 w-4' }) },
])

function onSelectTab(key: string) {
  if (ADMIN_TABS.includes(key as AdminTab)) {
    activeTab.value = key as AdminTab
  }
}

function onSelectMobileTab(key: string) {
  onSelectTab(key)
  mobileNavOpen.value = false
}

const fmtInterval = (sec: number) => formatDuration(sec, locale.value)
const pct = (v: number | null) => (v !== null ? `${v}%` : '—')

const eventColumns = computed<DataTableColumns<AdminMonitorDetailResponse['importantEvents'][number]>>(() => [
  {
    title: t('admin.monitors.eventsStatus'),
    key: 'status',
    width: 110,
    render: (ev) => h(StatusBadge, { status: ev.status, size: 'sm' }),
  },
  {
    title: t('admin.monitors.eventsTime'),
    key: 'checkedAt',
    width: 190,
    render: (ev) => formatDateTime(ev.checkedAt, locale.value),
  },
  { title: t('admin.monitors.eventsLocation'), key: 'location', width: 110, render: (ev) => ev.location || '—' },
  { title: t('admin.monitors.eventsMessage'), key: 'msg', ellipsis: { tooltip: true } },
])

const themeTooltip = computed(() =>
  t('nav.themeTooltip', {
    mode:
      themeMode.value === 'light'
        ? t('nav.themeLight')
        : themeMode.value === 'dark'
          ? t('nav.themeDark')
          : t('nav.themeAuto'),
  })
)

function listBadgeLabel(mon: AdminMonitorOverviewItem): string {
  if (!mon.active) return t('admin.monitors.statusPaused')
  if (mon.uptime24h !== null) return `${mon.uptime24h}%`
  if (mon.currentStatus === STATUS.UP) return t('admin.monitors.statusUp')
  if (mon.currentStatus === STATUS.DOWN) return t('admin.monitors.statusDown')
  return '...'
}

function listBadgeColor(mon: AdminMonitorOverviewItem): string {
  if (!mon.active) return '#64748b'
  if (mon.currentStatus === STATUS.DOWN) return '#ef4444'
  if (mon.currentStatus === STATUS.MAINTENANCE) return '#3b82f6'
  if (mon.currentStatus === STATUS.PENDING) return '#f59e0b'
  return getUptimeColor(mon.uptime24h ?? 100, true)
}

function maintStatus(m: MaintenanceRecord): 'active' | 'upcoming' | 'ended' {
  const now = Math.floor(Date.now() / 1000)
  if (m.startAt > now) return 'upcoming'
  if (m.endAt !== null && m.endAt < now) return 'ended'
  return 'active'
}
</script>

<template>
  <div class="relative h-screen w-full" style="height: 100dvh">
  <NLayout position="absolute">
    <!-- Top Console Navigation -->
    <NLayoutHeader
      bordered
      style="height: 56px; position: relative; z-index: 30; padding: 0"
    >
      <div class="flex h-full w-full items-center justify-between gap-2 px-2.5 sm:px-4">
        <div class="flex min-w-0 items-center gap-1.5 sm:gap-2">
          <button
            v-if="authenticated && !isDesktop"
            type="button"
            class="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-slate-600 transition hover:bg-slate-900/5 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white"
            :aria-label="t('admin.header.toggleMenu')"
            :title="t('admin.header.toggleMenu')"
            @click="mobileNavOpen = true"
          >
            <Menu class="h-4 w-4" />
          </button>

          <RouterLink to="/" class="flex min-w-0 shrink-0 items-center gap-2 whitespace-nowrap">
            <div class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-600 text-white">
              <svg viewBox="0 0 24 24" class="h-5 w-5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
                <path d="M2 13h4l2.5-7 4 12 3-7.5L17.5 13H22" />
              </svg>
            </div>
            <span v-if="isSmUp" class="whitespace-nowrap font-bold tracking-tight text-slate-900 dark:text-slate-100">
              Uptim<span class="text-emerald-600 dark:text-emerald-400">Edge</span>
            </span>
          </RouterLink>

          <NTag v-if="isMdUp" size="small" round :bordered="false" type="success" style="flex-shrink: 0">
            {{ t('admin.console') }}
          </NTag>
        </div>

        <div class="flex shrink-0 items-center gap-1 sm:gap-1.5">
          <NButton
            v-if="authenticated && isMdUp"
            size="small"
            secondary
            style="flex-shrink: 0"
            :loading="runningAllChecks"
            @click="runAllChecksNow"
          >
            <template #icon><RefreshCw class="h-3.5 w-3.5" /></template>
            <span class="whitespace-nowrap">{{ runningAllChecks ? t('admin.checking') : t('admin.checkAllNow') }}</span>
          </NButton>

          <RouterLink
            v-if="isSmUp"
            to="/"
            class="inline-flex shrink-0 items-center justify-center rounded-lg p-2 text-slate-600 transition hover:bg-slate-900/5 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white"
            :title="t('admin.header.publicStatusPage')"
            :aria-label="t('admin.header.publicStatusPage')"
          >
            <ExternalLink class="h-4 w-4" />
          </RouterLink>

          <LanguageSwitcher />

          <button
            type="button"
            class="shrink-0 cursor-pointer rounded-lg p-2 text-slate-600 transition hover:bg-slate-900/5 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white"
            :title="themeTooltip"
            :aria-label="themeTooltip"
            @click="cycleTheme"
          >
            <Sun v-if="themeMode === 'light'" class="h-4 w-4" />
            <Moon v-else-if="themeMode === 'dark'" class="h-4 w-4" />
            <MonitorIcon v-else class="h-4 w-4" />
          </button>

          <button
            v-if="authenticated"
            type="button"
            class="shrink-0 cursor-pointer rounded-lg p-2 text-slate-600 transition hover:bg-red-500/10 hover:text-red-600 dark:text-slate-300 dark:hover:text-red-400"
            :title="t('admin.signOut')"
            :aria-label="t('admin.signOut')"
            @click="handleLogout"
          >
            <LogOut class="h-4 w-4" />
          </button>
        </div>
      </div>
    </NLayoutHeader>

    <!-- Loading Auth / Onboarding / Login -->
    <NLayoutContent
      v-if="checkingAuth || !adminConfigured || !authenticated"
      position="absolute"
      style="top: 56px; bottom: 0"
      content-style="display: flex; flex-direction: column; min-height: 100%;"
    >
      <div v-if="checkingAuth" class="flex flex-1 items-center justify-center">
        <NSpin size="large" />
      </div>

      <!-- Onboarding: ADMIN_PASSWORD not configured -->
      <div v-else-if="!adminConfigured" class="mx-auto my-auto w-full max-w-lg px-4 py-12">
        <NCard class="w-full" :bordered="true" content-style="padding: 1.75rem">
          <div class="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-amber-500/12 text-amber-600 dark:text-amber-400">
            <ShieldAlert class="h-6 w-6" />
          </div>
          <h1 class="text-center text-lg font-bold">{{ t('admin.notConfiguredTitle') }}</h1>
          <p class="mt-2 text-center text-sm leading-relaxed text-slate-500 dark:text-slate-400">
            {{ t('admin.notConfiguredDesc') }}
          </p>
          <div class="mt-5 rounded-xl bg-slate-50 p-4 font-mono text-xs text-slate-700 dark:bg-white/[0.04] dark:text-slate-300">
            <div>{{ t('admin.onboarding.step1') }}</div>
            <div class="mt-1">→ {{ t('admin.onboarding.step2') }}</div>
            <div class="mt-1">→ {{ t('admin.onboarding.step3') }}</div>
            <div class="mt-1 text-emerald-600 dark:text-emerald-400">→ {{ t('admin.onboarding.step4') }}</div>
          </div>
          <NButton type="primary" block class="mt-5" @click="checkAuthStatus">
            <template #icon><RefreshCw class="h-4 w-4" /></template>
            {{ t('admin.onboarding.checkAgain') }}
          </NButton>
        </NCard>
      </div>

      <!-- Login Screen -->
      <div v-else class="mx-auto my-auto w-full max-w-md px-4 py-12">
        <NCard class="w-full" :bordered="true" content-style="padding: 1.75rem">
          <div class="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
            <Lock class="h-5 w-5" />
          </div>
          <h1 class="text-center text-lg font-bold">{{ t('admin.loginTitle') }}</h1>
          <p class="mt-1.5 text-center text-sm text-slate-500 dark:text-slate-400">{{ t('admin.loginDesc') }}</p>

          <form class="mt-6 space-y-3" @submit.prevent="handleLogin">
            <NInput
              v-model:value="loginPassword"
              type="password"
              show-password-on="click"
              autocomplete="current-password"
              :placeholder="t('admin.passwordPlaceholder')"
              :status="loginError ? 'error' : undefined"
            />
            <NAlert v-if="loginError" type="error" :show-icon="false">{{ loginError }}</NAlert>
            <NButton type="primary" attr-type="submit" block :loading="loggingIn" :disabled="!loginPassword">
              <template #icon><KeyRound class="h-4 w-4" /></template>
              {{ t('admin.signIn') }}
            </NButton>
          </form>
        </NCard>
      </div>
    </NLayoutContent>

    <!-- Authenticated Console Shell -->
    <NLayout
      v-else
      :has-sider="isDesktop"
      position="absolute"
      style="top: 56px; bottom: 0"
    >
      <NLayoutSider v-if="isDesktop" bordered :width="220" :native-scrollbar="false">
        <div class="py-2">
          <NMenu :value="activeTab" :options="menuOptions" @update:value="onSelectTab" />
        </div>
      </NLayoutSider>

      <NLayoutContent>
        <main class="mx-auto w-full min-w-0 max-w-6xl px-3 py-4 sm:px-5 sm:py-5">
          <!-- TAB 1: MONITORS -->
          <div v-if="activeTab === 'monitors'">
            <div v-if="!isDesktop" class="mb-3 flex items-center justify-between">
              <h2 class="text-base font-bold">{{ t('admin.tabs.monitors') }}</h2>
            </div>
            <div class="grid gap-5 lg:grid-cols-12">
            <div class="flex min-w-0 flex-col gap-3 lg:col-span-4">
              <NCard size="small" :bordered="true">
                <div class="flex items-center justify-between gap-2">
                  <NButton type="primary" class="flex-1" @click="openCreateMonitor">
                    <template #icon><Plus class="h-4 w-4" /></template>
                    {{ t('admin.newMonitor') }}
                  </NButton>
                  <NButton
                    v-if="!isMdUp"
                    secondary
                    :loading="runningAllChecks"
                    :aria-label="t('admin.checkAllNow')"
                    @click="runAllChecksNow"
                  >
                    <RefreshCw class="h-4 w-4" />
                  </NButton>
                </div>

                <div class="tabular-nums mt-3 grid grid-cols-4 gap-1.5 text-center text-xs">
                  <button
                    v-for="f in ([
                      { id: 'all', n: summaryCounts.total, label: t('admin.all'), on: 'bg-slate-900 text-white dark:bg-white dark:text-slate-900', off: 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-white/[0.06] dark:text-slate-300' },
                      { id: 'up', n: summaryCounts.up, label: t('admin.monitors.statusUp'), on: 'bg-emerald-600 text-white', off: 'bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-400' },
                      { id: 'down', n: summaryCounts.down, label: t('admin.monitors.statusDown'), on: 'bg-red-600 text-white', off: 'bg-red-500/10 text-red-700 hover:bg-red-500/20 dark:text-red-400' },
                      { id: 'paused', n: summaryCounts.paused, label: t('admin.monitors.statusPaused'), on: 'bg-slate-700 text-white', off: 'bg-slate-500/10 text-slate-600 hover:bg-slate-500/20 dark:text-slate-400' },
                    ] as const)"
                    :key="f.id"
                    type="button"
                    class="cursor-pointer rounded-lg py-1.5 transition"
                    :class="statusFilter === f.id ? f.on : f.off"
                    :data-filter="f.id"
                    @click="statusFilter = f.id"
                  >
                    <div class="font-bold">{{ f.n }}</div>
                    <div class="truncate px-0.5 text-[10px] opacity-85">{{ f.label }}</div>
                  </button>
                </div>

                <NInput v-model:value="searchQuery" clearable class="mt-3" :placeholder="t('admin.searchMonitors')">
                  <template #prefix><Search class="h-4 w-4 text-slate-400" /></template>
                </NInput>
              </NCard>

              <NCard size="small" :bordered="true" content-style="padding: 0">
                <div class="max-h-[68vh] overflow-y-auto">
                  <div v-if="loadingDashboard && monitors.length === 0" class="p-6 text-center">
                    <NSpin size="small" />
                    <div class="mt-2 text-xs text-slate-400">{{ t('admin.monitors.loading') }}</div>
                  </div>
                  <NEmpty v-else-if="filteredMonitors.length === 0" :description="monitors.length === 0 ? t('admin.monitors.emptyTitle') : t('admin.monitors.noMatch')" class="py-8" />

                  <div
                    v-for="group in groupedMonitors"
                    v-else
                    :key="group.key"
                    class="border-b border-slate-200/70 last:border-b-0 dark:border-white/10"
                  >
                    <button
                      type="button"
                      class="sticky top-0 z-10 flex w-full cursor-pointer items-center justify-between gap-2 bg-slate-50/95 px-3.5 py-2 text-left backdrop-blur-sm transition hover:bg-slate-100/90 dark:bg-[#151d2e]/95 dark:hover:bg-white/[0.06]"
                      @click="toggleGroup(group.key)"
                    >
                      <div class="flex min-w-0 items-center gap-1.5">
                        <ChevronDown
                          class="h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform duration-150"
                          :class="{ '-rotate-90': !isGroupExpanded(group.key) }"
                        />
                        <span class="truncate text-xs font-semibold text-slate-700 dark:text-slate-200">
                          {{ group.label }}
                        </span>
                      </div>
                      <div class="flex shrink-0 items-center gap-1.5">
                        <span
                          v-if="group.downCount > 0"
                          class="tabular-nums text-[11px] font-semibold text-red-600 dark:text-red-400"
                        >
                          {{ group.downCount }} {{ t('admin.monitors.statusDown') }}
                        </span>
                        <span class="tabular-nums rounded-full bg-slate-200/75 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-white/10 dark:text-slate-300">
                          {{ group.items.length }}
                        </span>
                      </div>
                    </button>

                    <div
                      v-show="isGroupExpanded(group.key)"
                      class="divide-y divide-slate-200/70 border-t border-slate-200/70 dark:divide-white/10 dark:border-white/10"
                    >
                      <button
                        v-for="mon in group.items"
                        :key="mon.id"
                        type="button"
                        class="flex w-full cursor-pointer flex-col gap-2 px-4 py-3 text-left transition"
                        :class="selectedMonitorId === mon.id ? 'bg-emerald-500/[0.08] dark:bg-emerald-500/[0.12]' : 'hover:bg-slate-50 dark:hover:bg-white/[0.03]'"
                        @click="selectedMonitorId = mon.id"
                      >
                        <div class="flex items-center justify-between gap-2">
                          <div class="flex min-w-0 items-center gap-2">
                            <span
                              class="tabular-nums inline-flex shrink-0 items-center justify-center rounded-md px-1.5 py-0.5 text-[11px] font-bold text-white"
                              :style="{ backgroundColor: listBadgeColor(mon) }"
                            >
                              {{ listBadgeLabel(mon) }}
                            </span>
                            <span class="truncate text-sm font-semibold">{{ mon.name }}</span>
                          </div>
                          <NTag size="tiny" :bordered="false" class="shrink-0 font-mono uppercase">{{ mon.type }}</NTag>
                        </div>
                        <div class="flex items-center gap-2.5">
                          <div class="min-w-0 flex-1">
                            <HeartbeatBar :heartbeats="mon.recentHeartbeats" :slots="24" compact />
                          </div>
                          <span class="tabular-nums shrink-0 text-[11px] text-slate-400">
                            {{ mon.latestPing ? `${mon.latestPing}ms` : '—' }}
                          </span>
                        </div>
                      </button>
                    </div>
                  </div>
                </div>
              </NCard>
            </div>

            <!-- Right Detail Pane -->
            <section class="min-w-0 lg:col-span-8">
              <NCard v-if="!selectedDetail && !loadingDetail" :bordered="true" class="min-h-[420px]" content-style="display:flex;align-items:center;justify-content:center">
                <NEmpty :description="t('admin.selectMonitorPrompt')">
                  <template #icon><Activity class="h-10 w-10" /></template>
                  <template #extra>
                    <NButton type="primary" @click="openCreateMonitor">
                      <template #icon><Plus class="h-4 w-4" /></template>
                      {{ t('admin.newMonitor') }}
                    </NButton>
                  </template>
                </NEmpty>
              </NCard>

              <div v-else-if="loadingDetail && !selectedDetail" class="flex h-96 items-center justify-center"><NSpin size="large" /></div>

              <div v-else-if="selectedDetail" class="space-y-4">
                <NCard :bordered="true">
                  <div class="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
                    <div class="min-w-0">
                      <div class="flex flex-wrap items-center gap-2.5">
                        <h2 class="truncate text-xl font-bold">{{ selectedDetail.monitor.name }}</h2>
                        <StatusBadge :status="selectedDetail.monitor.currentStatus" :active="selectedDetail.monitor.active" />
                        <NTag size="small" :bordered="false" class="font-mono uppercase">{{ selectedDetail.monitor.type }}</NTag>
                      </div>
                      <div class="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                        <span v-if="selectedDetail.monitor.target" class="break-all font-mono">{{ selectedDetail.monitor.target }}</span>
                        <span>{{ t('admin.monitors.intervalLabel', { interval: fmtInterval(selectedDetail.monitor.intervalSec) }) }}</span>
                        <span>{{ t('admin.monitors.retriesLabel', { count: selectedDetail.monitor.maxRetries }) }}</span>
                        <span v-if="selectedDetail.monitor.groupName">{{ t('admin.monitors.groupLabel', { group: selectedDetail.monitor.groupName }) }}</span>
                      </div>
                    </div>

                    <div class="flex flex-wrap items-center gap-1.5">
                      <NButton v-if="selectedDetail.monitor.type !== 'push'" type="primary" size="small" :loading="checkingSingle" @click="checkSingleMonitor(selectedDetail.monitor.id)">
                        <template #icon><Play class="h-3.5 w-3.5" /></template>
                        {{ t('admin.checkNow') }}
                      </NButton>
                      <NButton size="small" secondary @click="togglePauseMonitor(selectedDetail.monitor)">
                        <template #icon>
                          <Pause v-if="selectedDetail.monitor.active" class="h-3.5 w-3.5" />
                          <Play v-else class="h-3.5 w-3.5" />
                        </template>
                        {{ selectedDetail.monitor.active ? t('admin.pause') : t('admin.resume') }}
                      </NButton>
                      <NButton size="small" secondary @click="openEditMonitor(selectedDetail.monitor)">
                        <template #icon><Pencil class="h-3.5 w-3.5" /></template>
                        {{ t('admin.edit') }}
                      </NButton>
                      <NButton size="small" secondary @click="cloneMonitor(selectedDetail.monitor.id)">
                        <template #icon><CopyPlus class="h-3.5 w-3.5" /></template>
                        {{ t('admin.clone') }}
                      </NButton>
                      <NButton size="small" secondary @click="clearSingleMonitorHistory(selectedDetail.monitor)">
                        <template #icon><RotateCcw class="h-3.5 w-3.5" /></template>
                        {{ t('admin.clearHistory') }}
                      </NButton>
                      <NButton size="small" secondary type="error" @click="removeMonitor(selectedDetail.monitor)">
                        <template #icon><Trash2 class="h-3.5 w-3.5" /></template>
                        {{ t('admin.delete') }}
                      </NButton>
                    </div>
                  </div>

                  <div v-if="selectedDetail.monitor.type === 'push' && selectedPushUrl" class="mt-4 rounded-xl bg-slate-50 p-3.5 dark:bg-white/[0.04]">
                    <div class="text-xs font-medium text-slate-600 dark:text-slate-300">{{ t('admin.pushUrlHint') }}</div>
                    <div class="mt-2 flex items-center gap-2">
                      <NInput :value="selectedPushUrl" readonly size="small" />
                      <NButton size="small" secondary :aria-label="t('common.copy')" @click="copyText(selectedPushUrl)">
                        <Copy class="h-3.5 w-3.5" />
                      </NButton>
                    </div>
                  </div>

                  <div class="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/70 pt-3 text-xs text-slate-500 dark:border-white/10 dark:text-slate-400">
                    <span>ID: <code class="break-all font-mono">{{ selectedDetail.monitor.id }}</code></span>
                    <NButton text type="primary" size="tiny" @click="copyText(getBadgeMarkdown(selectedDetail.monitor.id))">
                      <Copy class="mr-1 h-3 w-3" />
                      {{ t('admin.monitors.copyBadge') }}
                    </NButton>
                  </div>
                </NCard>

                <!-- KPI cards -->
                <div class="tabular-nums grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <NCard size="small" :bordered="true">
                    <NStatistic :label="t('status.currentPing')" :value="selectedDetail.latestPing !== null ? `${selectedDetail.latestPing} ms` : '—'" />
                    <div v-if="selectedDetail.latestLocation" class="mt-0.5 truncate text-[11px] text-slate-400">{{ codeToCountry(selectedDetail.latestLocation) }}</div>
                  </NCard>
                  <NCard size="small" :bordered="true">
                    <NStatistic :label="t('status.avgPing')" :value="selectedDetail.avgPing24h !== null ? `${selectedDetail.avgPing24h} ms` : '—'" />
                    <div class="mt-0.5 text-[11px] text-slate-400">{{ t('admin.monitors.last24h') }}</div>
                  </NCard>
                  <NCard size="small" :bordered="true">
                    <NStatistic :label="t('admin.monitors.uptime24h')">
                      <span :style="{ color: getUptimeColor(selectedDetail.uptime24h, true) }">{{ pct(selectedDetail.uptime24h) }}</span>
                    </NStatistic>
                    <div class="mt-0.5 text-[11px] text-slate-400">{{ t('admin.monitors.uptime7d', { value: pct(selectedDetail.uptime7d) }) }}</div>
                  </NCard>
                  <NCard size="small" :bordered="true">
                    <NStatistic :label="t('admin.monitors.uptime30d90d')">
                      <span :style="{ color: getUptimeColor(selectedDetail.uptime30d, true) }">{{ pct(selectedDetail.uptime30d) }}</span>
                    </NStatistic>
                    <div class="mt-0.5 text-[11px] text-slate-400">{{ t('admin.monitors.uptime90d', { value: pct(selectedDetail.uptime90d) }) }}</div>
                  </NCard>
                </div>

                <NCard size="small" :bordered="true">
                  <div class="mb-3 flex items-center justify-between gap-2 text-xs">
                    <span class="font-semibold">{{ t('admin.monitors.recentHeartbeatsLast', { count: 60 }) }}</span>
                    <span class="tabular-nums text-slate-400">{{ t('admin.monitors.everyInterval', { interval: fmtInterval(selectedDetail.monitor.intervalSec) }) }}</span>
                  </div>
                  <HeartbeatBar :heartbeats="selectedDetail.heartbeats" :slots="60" />
                </NCard>

                <NCard size="small" :bordered="true">
                  <div class="space-y-5">
                    <div>
                      <div class="mb-2 text-xs font-semibold">{{ t('status.responseTimes') }}</div>
                      <div v-if="!selectedDetail.heartbeats.some((h) => h.ping > 0)" class="py-8 text-center text-xs text-slate-400">{{ t('status.noHeartbeats') }}</div>
                      <LatencyChart v-else :heartbeats="selectedDetail.heartbeats" height-class="h-44" />
                    </div>
                    <div class="border-t border-slate-200/70 pt-4 dark:border-white/10">
                      <div class="mb-2 text-xs font-semibold">{{ t('status.dailyUptime90d') }}</div>
                      <DailyUptimeBar :daily-stats="selectedDetail.dailyStats" :days="90" />
                    </div>
                  </div>
                </NCard>

                <NCard size="small" :bordered="true" :title="t('admin.recentEvents')" content-style="padding: 0">
                  <NEmpty v-if="selectedDetail.importantEvents.length === 0" :description="t('admin.noEvents')" class="py-6" />
                  <NDataTable
                    v-else
                    size="small"
                    :columns="eventColumns"
                    :data="selectedDetail.importantEvents"
                    :row-key="(row: { id: number | string }) => row.id"
                    :scroll-x="640"
                    :bordered="false"
                  />
                </NCard>
              </div>
            </section>
            </div>
          </div>

          <!-- TAB 2: STATUS PAGES -->
          <div v-else-if="activeTab === 'status-pages'" class="space-y-4">
            <div class="flex flex-wrap items-center justify-between gap-3">
              <div class="min-w-0">
                <h2 class="text-lg font-bold">{{ t('admin.tabs.statusPages') }}</h2>
                <p class="text-xs text-slate-500 dark:text-slate-400">{{ t('admin.statusPages.subtitle') }}</p>
              </div>
              <NButton type="primary" @click="openCreatePage">
                <template #icon><Plus class="h-4 w-4" /></template>
                {{ t('admin.statusPages.newPage') }}
              </NButton>
            </div>

            <NCard v-if="statusPages.length === 0" :bordered="true"><NEmpty :description="t('admin.statusPages.empty')" /></NCard>
            <div v-else class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <NCard v-for="sp in statusPages" :key="sp.slug" size="small" :bordered="true">
                <div class="flex items-start justify-between gap-2">
                  <h3 class="min-w-0 break-words font-bold">{{ sp.title }}</h3>
                  <div class="flex shrink-0 flex-wrap items-center justify-end gap-1">
                    <NTag v-if="sp.isDefault" size="small" round type="success" :bordered="false">{{ t('admin.statusPages.defaultBadge') }}</NTag>
                    <NTag v-if="sp.password" size="small" round type="warning" :bordered="false">{{ t('admin.statusPages.lockedBadge') }}</NTag>
                    <NTag v-if="!sp.published" size="small" round :bordered="false">{{ t('admin.statusPages.draftBadge') }}</NTag>
                  </div>
                </div>
                <div class="mt-1 font-mono text-xs text-slate-500">/status/{{ sp.slug }}</div>
                <p v-if="sp.description" class="mt-2 line-clamp-2 text-xs text-slate-500 dark:text-slate-400">{{ sp.description }}</p>
                <div class="mt-3 text-xs text-slate-400">
                  {{ sp.groups.length > 0 ? t('admin.statusPages.customGroupsCount', { count: sp.groups.length }, sp.groups.length) : t('admin.statusPages.allActiveMonitors') }}
                </div>
                <template #action>
                  <div class="flex items-center justify-between gap-2">
                    <RouterLink :to="sp.isDefault ? '/' : `/status/${sp.slug}`" class="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 hover:underline dark:text-emerald-400">
                      <span>{{ t('admin.statusPages.openPage') }}</span>
                      <ExternalLink class="h-3 w-3" />
                    </RouterLink>
                    <div class="flex items-center gap-1.5">
                      <NButton size="tiny" secondary @click="openEditPage(sp)">{{ t('admin.edit') }}</NButton>
                      <NButton v-if="statusPages.length > 1" size="tiny" secondary type="error" :aria-label="t('admin.delete')" @click="removePage(sp)">
                        <Trash2 class="h-3.5 w-3.5" />
                      </NButton>
                    </div>
                  </div>
                </template>
              </NCard>
            </div>
          </div>

          <!-- TAB 3: NOTIFICATIONS -->
          <div v-else-if="activeTab === 'notifications'" class="space-y-4">
            <div class="flex flex-wrap items-center justify-between gap-3">
              <div class="min-w-0">
                <h2 class="text-lg font-bold">{{ t('admin.tabs.notifications') }}</h2>
                <p class="text-xs text-slate-500 dark:text-slate-400">{{ t('admin.notifications.subtitle') }}</p>
              </div>
              <NButton type="primary" @click="openCreateChannel">
                <template #icon><Plus class="h-4 w-4" /></template>
                {{ t('admin.notifications.newChannel') }}
              </NButton>
            </div>

            <NCard v-if="notificationChannels.length === 0" :bordered="true">
              <NEmpty :description="t('admin.notifications.empty')">
                <template #icon><Bell class="h-8 w-8" /></template>
                <template #extra>
                  <NButton type="primary" @click="openCreateChannel">
                    <template #icon><Plus class="h-4 w-4" /></template>
                    {{ t('admin.notifications.addFirst') }}
                  </NButton>
                </template>
              </NEmpty>
            </NCard>

            <div v-else class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <NCard v-for="ch in notificationChannels" :key="ch.id" size="small" :bordered="true">
                <div class="flex items-center justify-between gap-2">
                  <h3 class="min-w-0 truncate font-semibold">{{ ch.name }}</h3>
                  <NTag size="small" :bordered="false" class="shrink-0 font-mono uppercase">{{ ch.type }}</NTag>
                </div>
                <div class="mt-2 flex flex-wrap gap-1.5">
                  <NTag size="small" round :type="ch.active ? 'success' : 'default'" :bordered="false">
                    {{ ch.active ? t('common.active') : t('common.disabled') }}
                  </NTag>
                  <NTag v-if="ch.isDefault" size="small" round type="info" :bordered="false">{{ t('admin.notifications.defaultForNew') }}</NTag>
                </div>
                <template #action>
                  <div class="flex items-center justify-end gap-1.5">
                    <NButton size="tiny" secondary @click="openEditChannel(ch)">{{ t('admin.notifications.editAndTest') }}</NButton>
                    <NButton size="tiny" secondary type="error" :aria-label="t('admin.delete')" @click="removeChannel(ch)">
                      <Trash2 class="h-3.5 w-3.5" />
                    </NButton>
                  </div>
                </template>
              </NCard>
            </div>
          </div>

          <!-- TAB 4: MAINTENANCES -->
          <div v-else-if="activeTab === 'maintenances'" class="space-y-4">
            <div class="flex flex-wrap items-center justify-between gap-3">
              <div class="min-w-0">
                <h2 class="text-lg font-bold">{{ t('admin.tabs.maintenances') }}</h2>
                <p class="text-xs text-slate-500 dark:text-slate-400">{{ t('admin.maintenances.subtitle') }}</p>
              </div>
              <NButton type="primary" @click="openCreateMaint">
                <template #icon><Plus class="h-4 w-4" /></template>
                {{ t('admin.maintenances.schedule') }}
              </NButton>
            </div>

            <NCard v-if="maintenances.length === 0" :bordered="true">
              <NEmpty :description="t('admin.maintenances.empty')"><template #icon><CalendarClock class="h-8 w-8" /></template></NEmpty>
            </NCard>

            <div v-else class="space-y-3">
              <NCard v-for="m in maintenances" :key="m.id" size="small" :bordered="true">
                <div class="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                  <div class="min-w-0">
                    <div class="flex flex-wrap items-center gap-2">
                      <h3 class="font-semibold">{{ m.title }}</h3>
                      <NTag size="small" round :bordered="false" :type="maintStatus(m) === 'active' ? 'warning' : maintStatus(m) === 'upcoming' ? 'info' : 'default'">
                        {{ t(maintStatus(m) === 'active' ? 'admin.maintenances.statusActive' : maintStatus(m) === 'upcoming' ? 'admin.maintenances.statusUpcoming' : 'admin.maintenances.statusEnded') }}
                      </NTag>
                    </div>
                    <p class="mt-1 text-xs text-slate-500 dark:text-slate-400">{{ m.body }}</p>
                    <div class="tabular-nums mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-400">
                      <span>{{ t('admin.maintenances.start') }}: {{ formatDateTime(m.startAt, locale) }}</span>
                      <span>{{ t('admin.maintenances.end') }}: {{ m.endAt ? formatDateTime(m.endAt, locale) : t('admin.maintenances.ongoing') }}</span>
                      <span v-if="m.monitorIds.length > 0">{{ t('admin.maintenances.monitors') }}: {{ m.monitorIds.map((id) => monitorNameMap[id] || id).join(', ') }}</span>
                    </div>
                  </div>
                  <div class="flex shrink-0 items-center gap-1.5">
                    <NButton size="tiny" secondary @click="openEditMaint(m)">{{ t('admin.edit') }}</NButton>
                    <NButton size="tiny" secondary type="error" :aria-label="t('admin.delete')" @click="removeMaint(m)">
                      <Trash2 class="h-3.5 w-3.5" />
                    </NButton>
                  </div>
                </div>
              </NCard>
            </div>
          </div>

          <!-- TAB 5: SETTINGS & BACKUP -->
          <div v-else-if="activeTab === 'settings'" class="mx-auto max-w-3xl space-y-5">
            <NCard :title="t('admin.settings.globalTitle')" :bordered="true">
              <div class="grid gap-4 sm:grid-cols-2">
                <div>
                  <label class="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">{{ t('admin.settings.timezoneLabel') }}</label>
                  <NInput v-model:value="settings.timezone" :placeholder="t('admin.settings.timezonePlaceholder')" />
                </div>
                <div>
                  <label class="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">{{ t('admin.settings.retentionLabel') }}</label>
                  <NInputNumber v-model:value="settings.heartbeatRetentionDays" :min="1" :max="90" :precision="0" class="w-full" />
                </div>
              </div>
              <div class="mt-4 flex justify-end">
                <NButton type="primary" :loading="savingSettings" @click="saveSettings">
                  <template #icon><Check class="h-4 w-4" /></template>
                  {{ t('admin.settings.saveSettings') }}
                </NButton>
              </div>
            </NCard>

            <NCard :title="t('admin.settings.secretsTitle')" :bordered="true">
              <p class="text-xs text-slate-500 dark:text-slate-400">{{ t('admin.settings.secretsDesc') }}</p>
              <div class="mt-3 flex flex-wrap gap-2">
                <NTag type="success" :bordered="false">ADMIN_PASSWORD: {{ t('admin.settings.configured') }}</NTag>
                <NTag :type="globalSitePasswordSet ? 'success' : 'default'" :bordered="false">
                  SITE_PASSWORD: {{ globalSitePasswordSet ? t('admin.settings.configured') : t('admin.settings.notSet') }}
                </NTag>
                <NTag v-for="key in secretKeys" :key="key" type="info" :bordered="false" class="font-mono">${{ '{' + key + '}' }}</NTag>
              </div>
            </NCard>

            <NCard :title="t('admin.settings.backupTitle')" :bordered="true">
              <p class="text-xs text-slate-500 dark:text-slate-400">{{ t('admin.settings.backupDesc') }}</p>
              <div class="mt-4 flex flex-wrap gap-2.5">
                <NButton secondary @click="exportBackup">
                  <template #icon><Download class="h-4 w-4" /></template>
                  {{ t('admin.settings.exportJson') }}
                </NButton>
                <NButton secondary @click="importFileInput?.click()">
                  <template #icon><Upload class="h-4 w-4" /></template>
                  {{ t('admin.settings.importJson') }}
                </NButton>
                <input ref="importFileInput" type="file" accept="application/json" class="hidden" @change="handleImportFile" />
                <NButton type="error" secondary class="sm:ml-auto" @click="clearAllHeartbeats">
                  <template #icon><Trash2 class="h-4 w-4" /></template>
                  {{ t('admin.settings.clearAllHeartbeats') }}
                </NButton>
              </div>
            </NCard>
          </div>
        </main>
      </NLayoutContent>
    </NLayout>

    <!-- Mobile / Tablet Navigation Drawer -->
    <NDrawer v-model:show="mobileNavOpen" placement="left" :width="260">
      <NDrawerContent :title="t('admin.header.title')" closable :native-scrollbar="false">
        <NMenu :value="activeTab" :options="menuOptions" @update:value="onSelectMobileTab" />
      </NDrawerContent>
    </NDrawer>

    <!-- Form Modals / Drawers -->
    <MonitorFormModal
      :open="monitorModalOpen"
      :monitor="editingMonitor"
      :channels="notificationChannels"
      :secret-keys="secretKeys"
      :groups="existingGroups"
      @close="monitorModalOpen = false"
      @saved="onMonitorSaved"
    />

    <NotificationFormModal
      :open="channelModalOpen"
      :channel="editingChannel"
      :secret-keys="secretKeys"
      @close="channelModalOpen = false"
      @saved="onChannelSaved"
    />

    <StatusPageFormModal
      :open="pageModalOpen"
      :status-page="editingPage"
      :monitors="monitors"
      @close="pageModalOpen = false"
      @saved="onPageSaved"
    />

    <MaintenanceFormModal
      :open="maintModalOpen"
      :maintenance="editingMaint"
      :monitors="monitors"
      :status-pages="statusPages"
      @close="maintModalOpen = false"
      @saved="onMaintSaved"
    />
  </NLayout>
  </div>
</template>
