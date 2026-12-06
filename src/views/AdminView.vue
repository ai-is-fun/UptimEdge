<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { useI18n } from 'vue-i18n'
import {
  Activity,
  Bell,
  CalendarClock,
  Check,
  Copy,
  Download,
  ExternalLink,
  Globe,
  KeyRound,
  LayoutGrid,
  Lock,
  LogOut,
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
} from 'lucide-vue-next'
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
import { useToast } from '@/composables/useToast'
import { SUPPORTED_LOCALES, setLocale } from '@/i18n'
import { formatDateTime } from '@/utils/time'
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
const { themeMode, cycleTheme } = useTheme()
const toast = useToast()

// Auth state
const checkingAuth = ref(true)
const adminConfigured = ref(false)
const authenticated = ref(false)
const loginPassword = ref('')
const loginError = ref('')
const loggingIn = ref(false)

// Dashboard data
type AdminTab = 'monitors' | 'statusPages' | 'notifications' | 'maintenances' | 'settings'
const activeTab = ref<AdminTab>('monitors')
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
    authenticated.value = Boolean(data.authenticated)
    if (authenticated.value) {
      await loadDashboard()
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
      loginError.value = data.error || 'Invalid password'
      return
    }
    loginPassword.value = ''
    authenticated.value = true
    await loadDashboard()
  } finally {
    loggingIn.value = false
  }
}

async function handleLogout() {
  await fetch('/api/admin/logout', { method: 'POST', credentials: 'same-origin' })
  authenticated.value = false
  selectedDetail.value = null
}

async function loadDashboard(silent = false) {
  if (!silent) loadingDashboard.value = true
  try {
    const resp = await fetch('/api/admin/dashboard', { credentials: 'same-origin' })
    if (resp.status === 401) {
      authenticated.value = false
      return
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
  } catch (e: unknown) {
    if (!silent) toast.error(e instanceof Error ? e.message : 'Failed to load console')
  } finally {
    loadingDashboard.value = false
  }
}

async function loadMonitorDetail(id: string, silent = false) {
  if (!silent) loadingDetail.value = true
  try {
    const resp = await fetch(`/api/admin/monitors/${encodeURIComponent(id)}`, {
      credentials: 'same-origin',
    })
    if (!resp.ok) return
    selectedDetail.value = (await resp.json()) as AdminMonitorDetailResponse
  } finally {
    loadingDetail.value = false
  }
}

watch(selectedMonitorId, (id) => {
  if (id && authenticated.value) {
    loadMonitorDetail(id)
  } else {
    selectedDetail.value = null
  }
})

onMounted(() => {
  checkAuthStatus()
  refreshTimer = setInterval(() => {
    if (authenticated.value && document.visibilityState === 'visible' && activeTab.value === 'monitors') {
      loadDashboard(true)
    }
  }, 30_000)
})

onUnmounted(() => {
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
        ? `Checked ${s.checkedCount}: ${s.upCount} up, ${s.downCount} down, ${s.pendingCount} pending`
        : 'Checks completed'
    )
    await loadDashboard(true)
  } catch (e: unknown) {
    toast.error(e instanceof Error ? e.message : 'Check run failed')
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
    toast.success('Monitor check finished')
    await loadDashboard(true)
  } catch (e: unknown) {
    toast.error(e instanceof Error ? e.message : 'Check failed')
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
    toast.success(mon.active ? `Paused ${mon.name}` : `Resumed ${mon.name}`)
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
    toast.success(`Cloned as "${data.monitor.name}" (paused)`)
    selectedMonitorId.value = data.monitor.id
    await loadDashboard(true)
  }
}

async function clearSingleMonitorHistory(mon: MonitorRecord) {
  if (!window.confirm(`Clear all heartbeat & daily stats history for "${mon.name}"?`)) return
  const resp = await fetch(`/api/admin/monitors/${encodeURIComponent(mon.id)}/clear`, {
    method: 'POST',
    credentials: 'same-origin',
  })
  if (resp.ok) {
    toast.success('Monitor history cleared')
    await loadDashboard(true)
  }
}

async function removeMonitor(mon: MonitorRecord) {
  if (!window.confirm(`Delete monitor "${mon.name}" and all its history?`)) return
  const resp = await fetch(`/api/admin/monitors/${encodeURIComponent(mon.id)}`, {
    method: 'DELETE',
    credentials: 'same-origin',
  })
  if (resp.ok) {
    toast.success(`Deleted ${mon.name}`)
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
  selectedMonitorId.value = mon.id
  toast.success(`Saved monitor "${mon.name}"`)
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
  toast.success(`Saved channel "${ch.name}"`)
  await loadDashboard(true)
}

async function removeChannel(ch: NotificationChannel) {
  if (!window.confirm(`Delete notification channel "${ch.name}"?`)) return
  const resp = await fetch(`/api/admin/notifications/${encodeURIComponent(ch.id)}`, {
    method: 'DELETE',
    credentials: 'same-origin',
  })
  if (resp.ok) {
    toast.success('Channel deleted')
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
  toast.success(`Saved status page "/status/${page.slug}"`)
  await loadDashboard(true)
}

async function removePage(page: StatusPageRecord) {
  if (!window.confirm(`Delete status page "/status/${page.slug}"?`)) return
  const resp = await fetch(`/api/admin/status-pages/${encodeURIComponent(page.slug)}`, {
    method: 'DELETE',
    credentials: 'same-origin',
  })
  const data = (await resp.json().catch(() => ({}))) as { error?: string }
  if (!resp.ok) {
    toast.error(data.error || 'Failed to delete status page')
    return
  }
  toast.success('Status page deleted')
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
  toast.success('Maintenance saved')
  await loadDashboard(true)
}

async function removeMaint(m: MaintenanceRecord) {
  if (!window.confirm(`Delete maintenance "${m.title}"?`)) return
  const resp = await fetch(`/api/admin/maintenances/${encodeURIComponent(m.id)}`, {
    method: 'DELETE',
    credentials: 'same-origin',
  })
  if (resp.ok) {
    toast.success('Maintenance deleted')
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
    toast.success('Settings saved')
  } catch (e: unknown) {
    toast.error(e instanceof Error ? e.message : 'Save failed')
  } finally {
    savingSettings.value = false
  }
}

async function exportBackup() {
  const resp = await fetch('/api/admin/backup', { credentials: 'same-origin' })
  if (!resp.ok) {
    toast.error('Failed to export backup')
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
  toast.success('Backup JSON exported')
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
    toast.success('Backup imported successfully')
    await loadDashboard()
  } catch (err: unknown) {
    toast.error(`Import failed: ${err instanceof Error ? err.message : String(err)}`)
  } finally {
    if (importFileInput.value) importFileInput.value.value = ''
  }
}

async function clearAllHeartbeats() {
  if (!window.confirm('Clear ALL heartbeat and daily uptime history across every monitor?')) return
  const resp = await fetch('/api/admin/clear-all-heartbeats', {
    method: 'POST',
    credentials: 'same-origin',
  })
  if (resp.ok) {
    toast.success('All heartbeat history cleared')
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

function onLocaleChange(e: Event) {
  setLocale((e.target as HTMLSelectElement).value)
}
</script>

<template>
  <div class="flex min-h-screen flex-col">
    <!-- Top Console Navigation -->
    <header
      class="sticky top-0 z-30 border-b border-slate-200/75 bg-white/90 backdrop-blur-md dark:border-white/10 dark:bg-[#0b0f17]/90"
    >
      <div class="mx-auto flex h-15 max-w-7xl items-center justify-between gap-3 px-4">
        <div class="flex items-center gap-4">
          <RouterLink to="/" class="flex items-center gap-2">
            <div class="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-600 text-white">
              <svg viewBox="0 0 24 24" class="h-5 w-5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
                <path d="M2 13h4l2.5-7 4 12 3-7.5L17.5 13H22" />
              </svg>
            </div>
            <span class="font-bold tracking-tight text-slate-900 dark:text-slate-100">
              Uptim<span class="text-emerald-600 dark:text-emerald-400">Edge</span>
            </span>
          </RouterLink>

          <nav v-if="authenticated" class="hidden items-center gap-1 md:flex">
            <button
              v-for="tab in (
                [
                  { id: 'monitors', icon: Activity, label: t('admin.tabs.monitors') },
                  { id: 'statusPages', icon: LayoutGrid, label: t('admin.tabs.statusPages') },
                  { id: 'notifications', icon: Bell, label: t('admin.tabs.notifications') },
                  { id: 'maintenances', icon: CalendarClock, label: t('admin.tabs.maintenances') },
                  { id: 'settings', icon: Settings, label: t('admin.tabs.settings') },
                ] as const
              )"
              :key="tab.id"
              type="button"
              class="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition"
              :class="
                activeTab === tab.id
                  ? 'bg-emerald-600/12 text-emerald-700 dark:text-emerald-400'
                  : 'text-slate-600 hover:bg-slate-900/5 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white'
              "
              @click="activeTab = tab.id"
            >
              <component :is="tab.icon" class="h-4 w-4" />
              <span>{{ tab.label }}</span>
            </button>
          </nav>
        </div>

        <div class="flex items-center gap-1.5">
          <button
            v-if="authenticated"
            type="button"
            class="btn-secondary hidden sm:inline-flex"
            :disabled="runningAllChecks"
            @click="runAllChecksNow"
          >
            <RefreshCw class="h-3.5 w-3.5" :class="{ 'animate-spin': runningAllChecks }" />
            <span>{{ runningAllChecks ? t('admin.checking') : t('admin.checkAllNow') }}</span>
          </button>

          <RouterLink
            to="/"
            class="rounded-lg p-2 text-slate-600 transition hover:bg-slate-900/5 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white"
            title="Public Status Page"
          >
            <ExternalLink class="h-4 w-4" />
          </RouterLink>

          <div class="relative flex items-center">
            <Globe class="pointer-events-none absolute left-2 h-3.5 w-3.5 text-slate-500" />
            <select
              :value="locale"
              aria-label="Language"
              class="cursor-pointer appearance-none rounded-lg bg-transparent py-1.5 pr-2 pl-7 text-xs font-medium text-slate-600 transition hover:bg-slate-900/5 focus:outline-none dark:text-slate-300 dark:hover:bg-white/10"
              @change="onLocaleChange"
            >
              <option
                v-for="l in SUPPORTED_LOCALES"
                :key="l.code"
                :value="l.code"
                class="bg-white text-slate-900 dark:bg-slate-900 dark:text-slate-100"
              >
                {{ l.label }}
              </option>
            </select>
          </div>

          <button
            type="button"
            class="rounded-lg p-2 text-slate-600 transition hover:bg-slate-900/5 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white"
            @click="cycleTheme"
          >
            <Sun v-if="themeMode === 'light'" class="h-4 w-4" />
            <Moon v-else-if="themeMode === 'dark'" class="h-4 w-4" />
            <MonitorIcon v-else class="h-4 w-4" />
          </button>

          <button
            v-if="authenticated"
            type="button"
            class="rounded-lg p-2 text-slate-600 transition hover:bg-red-500/10 hover:text-red-600 dark:text-slate-300 dark:hover:text-red-400"
            :title="t('admin.signOut')"
            @click="handleLogout"
          >
            <LogOut class="h-4 w-4" />
          </button>
        </div>
      </div>

      <!-- Mobile Tabs -->
      <div
        v-if="authenticated"
        class="flex gap-1 overflow-x-auto border-t border-slate-200/70 px-3 py-2 md:hidden dark:border-white/10"
      >
        <button
          v-for="tab in (
            [
              { id: 'monitors', label: t('admin.tabs.monitors') },
              { id: 'statusPages', label: t('admin.tabs.statusPages') },
              { id: 'notifications', label: t('admin.tabs.notifications') },
              { id: 'maintenances', label: t('admin.tabs.maintenances') },
              { id: 'settings', label: t('admin.tabs.settings') },
            ] as const
          )"
          :key="tab.id"
          type="button"
          class="shrink-0 rounded-lg px-3 py-1 text-xs font-medium"
          :class="
            activeTab === tab.id
              ? 'bg-emerald-600 text-white'
              : 'bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-slate-300'
          "
          @click="activeTab = tab.id"
        >
          {{ tab.label }}
        </button>
      </div>
    </header>

    <!-- Loading Auth -->
    <div v-if="checkingAuth" class="flex flex-1 items-center justify-center">
      <RefreshCw class="h-6 w-6 animate-spin text-emerald-600" />
    </div>

    <!-- Onboarding: ADMIN_PASSWORD not configured -->
    <div v-else-if="!adminConfigured" class="mx-auto flex max-w-lg flex-1 items-center px-4 py-12">
      <div class="surface-card w-full rounded-2xl p-7">
        <div
          class="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-amber-500/12 text-amber-600 dark:text-amber-400"
        >
          <ShieldAlert class="h-6 w-6" />
        </div>
        <h1 class="text-center text-lg font-bold text-slate-900 dark:text-slate-100">
          {{ t('admin.notConfiguredTitle') }}
        </h1>
        <p class="mt-2 text-center text-sm leading-relaxed text-slate-500 dark:text-slate-400">
          {{ t('admin.notConfiguredDesc') }}
        </p>

        <div class="mt-5 rounded-xl bg-slate-50 p-4 font-mono text-xs text-slate-700 dark:bg-white/[0.04] dark:text-slate-300">
          <div>Cloudflare Dashboard</div>
          <div class="mt-1">→ Workers &amp; Pages → uptimedge</div>
          <div class="mt-1">→ Settings → Variables and Secrets</div>
          <div class="mt-1 text-emerald-600 dark:text-emerald-400">
            → Add Secret: ADMIN_PASSWORD = &lt;your-strong-password&gt;
          </div>
        </div>

        <button type="button" class="btn-primary mt-5 w-full" @click="checkAuthStatus">
          <RefreshCw class="h-4 w-4" />
          <span>Check Again</span>
        </button>
      </div>
    </div>

    <!-- Login Screen -->
    <div v-else-if="!authenticated" class="mx-auto flex max-w-md flex-1 items-center px-4 py-12">
      <div class="surface-card w-full rounded-2xl p-7">
        <div
          class="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-500/12 text-emerald-600 dark:text-emerald-400"
        >
          <Lock class="h-5 w-5" />
        </div>
        <h1 class="text-center text-lg font-bold text-slate-900 dark:text-slate-100">
          {{ t('admin.loginTitle') }}
        </h1>
        <p class="mt-1.5 text-center text-sm text-slate-500 dark:text-slate-400">
          {{ t('admin.loginDesc') }}
        </p>

        <form class="mt-6 space-y-3" @submit.prevent="handleLogin">
          <input
            v-model="loginPassword"
            type="password"
            autocomplete="current-password"
            class="input-base"
            :placeholder="t('admin.passwordPlaceholder')"
            required
          />
          <p v-if="loginError" class="text-xs font-medium text-red-600 dark:text-red-400">
            {{ loginError }}
          </p>
          <button type="submit" class="btn-primary w-full" :disabled="loggingIn">
            <KeyRound class="h-4 w-4" />
            <span>{{ t('admin.signIn') }}</span>
          </button>
        </form>
      </div>
    </div>

    <!-- Authenticated Console -->
    <main v-else class="mx-auto w-full max-w-7xl flex-1 px-4 py-6">
      <!-- TAB 1: MONITORS (Uptime Kuma Split-Pane Dashboard) -->
      <div v-if="activeTab === 'monitors'" class="grid gap-5 lg:grid-cols-12">
        <!-- Left Sidebar: Monitor List -->
        <aside class="flex flex-col gap-3 lg:col-span-4 xl:col-span-4">
          <div class="surface-card rounded-2xl p-3.5">
            <div class="flex items-center justify-between gap-2">
              <button type="button" class="btn-primary flex-1" @click="openCreateMonitor">
                <Plus class="h-4 w-4" />
                <span>{{ t('admin.newMonitor') }}</span>
              </button>
              <button
                type="button"
                class="btn-secondary sm:hidden"
                :disabled="runningAllChecks"
                @click="runAllChecksNow"
              >
                <RefreshCw class="h-4 w-4" :class="{ 'animate-spin': runningAllChecks }" />
              </button>
            </div>

            <!-- Quick Stats Strip -->
            <div class="tabular-nums mt-3 grid grid-cols-4 gap-1.5 text-center text-xs">
              <button
                type="button"
                class="cursor-pointer rounded-lg py-1.5 transition"
                :class="
                  statusFilter === 'all'
                    ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-white/[0.06] dark:text-slate-300'
                "
                @click="statusFilter = 'all'"
              >
                <div class="font-bold">{{ summaryCounts.total }}</div>
                <div class="text-[10px] opacity-80">{{ t('admin.all') }}</div>
              </button>
              <button
                type="button"
                class="cursor-pointer rounded-lg py-1.5 transition"
                :class="
                  statusFilter === 'up'
                    ? 'bg-emerald-600 text-white'
                    : 'bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-400'
                "
                @click="statusFilter = 'up'"
              >
                <div class="font-bold">{{ summaryCounts.up }}</div>
                <div class="text-[10px] opacity-85">Up</div>
              </button>
              <button
                type="button"
                class="cursor-pointer rounded-lg py-1.5 transition"
                :class="
                  statusFilter === 'down'
                    ? 'bg-red-600 text-white'
                    : 'bg-red-500/10 text-red-700 hover:bg-red-500/20 dark:text-red-400'
                "
                @click="statusFilter = 'down'"
              >
                <div class="font-bold">{{ summaryCounts.down }}</div>
                <div class="text-[10px] opacity-85">Down</div>
              </button>
              <button
                type="button"
                class="cursor-pointer rounded-lg py-1.5 transition"
                :class="
                  statusFilter === 'paused'
                    ? 'bg-slate-700 text-white'
                    : 'bg-slate-500/10 text-slate-600 hover:bg-slate-500/20 dark:text-slate-400'
                "
                @click="statusFilter = 'paused'"
              >
                <div class="font-bold">{{ summaryCounts.paused }}</div>
                <div class="text-[10px] opacity-85">Paused</div>
              </button>
            </div>

            <!-- Search Input -->
            <div class="relative mt-3">
              <Search class="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
              <input
                v-model="searchQuery"
                type="text"
                class="input-base pl-9"
                :placeholder="t('admin.searchMonitors')"
              />
            </div>
          </div>

          <!-- Monitor Cards List -->
          <div class="surface-card max-h-[68vh] divide-y divide-slate-200/70 overflow-y-auto rounded-2xl dark:divide-white/10">
            <div
              v-if="loadingDashboard && monitors.length === 0"
              class="p-6 text-center text-xs text-slate-400"
            >
              Loading monitors...
            </div>

            <div
              v-else-if="filteredMonitors.length === 0"
              class="p-6 text-center text-xs text-slate-400"
            >
              No matching monitors.
            </div>

            <button
              v-for="mon in filteredMonitors"
              :key="mon.id"
              type="button"
              class="flex w-full cursor-pointer flex-col gap-2 px-4 py-3 text-left transition"
              :class="
                selectedMonitorId === mon.id
                  ? 'bg-emerald-500/[0.08] dark:bg-emerald-500/[0.12]'
                  : 'hover:bg-slate-50 dark:hover:bg-white/[0.03]'
              "
              @click="selectedMonitorId = mon.id"
            >
              <div class="flex items-center justify-between gap-2">
                <div class="flex min-w-0 items-center gap-2">
                  <span
                    class="tabular-nums inline-flex shrink-0 items-center justify-center rounded-md px-1.5 py-0.5 text-[11px] font-bold text-white"
                    :style="{
                      backgroundColor: !mon.active
                        ? '#64748b'
                        : mon.currentStatus === STATUS.DOWN
                          ? '#ef4444'
                          : mon.currentStatus === STATUS.MAINTENANCE
                            ? '#3b82f6'
                            : mon.currentStatus === STATUS.PENDING
                              ? '#f59e0b'
                              : getUptimeColor(mon.uptime24h ?? 100, true),
                    }"
                  >
                    {{
                      !mon.active
                        ? 'PAUSED'
                        : mon.uptime24h !== null
                          ? `${mon.uptime24h}%`
                          : mon.currentStatus === STATUS.UP
                            ? 'UP'
                            : mon.currentStatus === STATUS.DOWN
                              ? 'DOWN'
                              : '...'
                    }}
                  </span>
                  <span class="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {{ mon.name }}
                  </span>
                </div>

                <span
                  class="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-slate-500 dark:bg-white/[0.06] dark:text-slate-400"
                >
                  {{ mon.type }}
                </span>
              </div>

              <div class="flex items-center gap-2.5">
                <div class="flex-1">
                  <HeartbeatBar :heartbeats="mon.recentHeartbeats" :slots="24" compact />
                </div>
                <span class="tabular-nums shrink-0 text-[11px] text-slate-400">
                  {{ mon.latestPing ? `${mon.latestPing}ms` : '—' }}
                </span>
              </div>
            </button>
          </div>
        </aside>

        <!-- Right Detail Pane -->
        <section class="lg:col-span-8 xl:col-span-8">
          <div
            v-if="!selectedDetail && !loadingDetail"
            class="surface-card flex min-h-[420px] flex-col items-center justify-center rounded-2xl p-8 text-center"
          >
            <Activity class="h-10 w-10 text-slate-300 dark:text-slate-600" />
            <p class="mt-3 max-w-sm text-sm text-slate-500 dark:text-slate-400">
              {{ t('admin.selectMonitorPrompt') }}
            </p>
            <button type="button" class="btn-primary mt-5" @click="openCreateMonitor">
              <Plus class="h-4 w-4" />
              <span>{{ t('admin.newMonitor') }}</span>
            </button>
          </div>

          <div v-else-if="loadingDetail && !selectedDetail" class="surface-card h-96 animate-pulse rounded-2xl" />

          <div v-else-if="selectedDetail" class="space-y-4">
            <!-- Monitor Detail Header -->
            <div class="surface-card rounded-2xl p-5">
              <div class="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
                <div class="min-w-0">
                  <div class="flex flex-wrap items-center gap-2.5">
                    <h2 class="truncate text-xl font-bold text-slate-900 dark:text-slate-100">
                      {{ selectedDetail.monitor.name }}
                    </h2>
                    <StatusBadge
                      :status="selectedDetail.monitor.currentStatus"
                      :active="selectedDetail.monitor.active"
                    />
                    <span
                      class="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs font-semibold uppercase text-slate-500 dark:bg-white/[0.06] dark:text-slate-400"
                    >
                      {{ selectedDetail.monitor.type }}
                    </span>
                  </div>

                  <div class="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                    <span v-if="selectedDetail.monitor.target" class="font-mono break-all">
                      {{ selectedDetail.monitor.target }}
                    </span>
                    <span>Interval: {{ selectedDetail.monitor.intervalSec }}s</span>
                    <span>Retries: {{ selectedDetail.monitor.maxRetries }}</span>
                    <span v-if="selectedDetail.monitor.groupName">
                      Group: {{ selectedDetail.monitor.groupName }}
                    </span>
                  </div>
                </div>

                <!-- Action Toolbar -->
                <div class="flex flex-wrap items-center gap-1.5">
                  <button
                    v-if="selectedDetail.monitor.type !== 'push'"
                    type="button"
                    class="btn-primary"
                    :disabled="checkingSingle"
                    @click="checkSingleMonitor(selectedDetail.monitor.id)"
                  >
                    <Play class="h-3.5 w-3.5" />
                    <span>{{ t('admin.checkNow') }}</span>
                  </button>
                  <button
                    type="button"
                    class="btn-secondary"
                    @click="togglePauseMonitor(selectedDetail.monitor)"
                  >
                    <Pause v-if="selectedDetail.monitor.active" class="h-3.5 w-3.5" />
                    <Play v-else class="h-3.5 w-3.5" />
                    <span>
                      {{ selectedDetail.monitor.active ? t('admin.pause') : t('admin.resume') }}
                    </span>
                  </button>
                  <button
                    type="button"
                    class="btn-secondary"
                    @click="openEditMonitor(selectedDetail.monitor)"
                  >
                    <Pencil class="h-3.5 w-3.5" />
                    <span>{{ t('admin.edit') }}</span>
                  </button>
                  <button
                    type="button"
                    class="btn-secondary"
                    :title="t('admin.clone')"
                    @click="cloneMonitor(selectedDetail.monitor.id)"
                  >
                    <CopyPlus class="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    class="btn-secondary"
                    :title="t('admin.clearHistory')"
                    @click="clearSingleMonitorHistory(selectedDetail.monitor)"
                  >
                    <RotateCcw class="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    class="btn-danger"
                    :title="t('admin.delete')"
                    @click="removeMonitor(selectedDetail.monitor)"
                  >
                    <Trash2 class="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <!-- Push Heartbeat URL Box -->
              <div
                v-if="selectedDetail.monitor.type === 'push' && selectedPushUrl"
                class="mt-4 rounded-xl bg-slate-50 p-3.5 dark:bg-white/[0.04]"
              >
                <div class="text-xs font-medium text-slate-600 dark:text-slate-300">
                  {{ t('admin.pushUrlHint') }}
                </div>
                <div class="mt-2 flex items-center gap-2">
                  <input :value="selectedPushUrl" readonly class="input-base font-mono text-xs" />
                  <button type="button" class="btn-secondary shrink-0" @click="copyText(selectedPushUrl)">
                    <Copy class="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <!-- Badge quick copy -->
              <div class="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/70 pt-3 text-xs text-slate-500 dark:border-white/10 dark:text-slate-400">
                <span>ID: <code class="font-mono">{{ selectedDetail.monitor.id }}</code></span>
                <button
                  type="button"
                  class="inline-flex cursor-pointer items-center gap-1 font-medium text-emerald-600 hover:underline dark:text-emerald-400"
                  @click="copyText(getBadgeMarkdown(selectedDetail.monitor.id))"
                >
                  <Copy class="h-3 w-3" />
                  <span>Copy Shields.io Badge Markdown</span>
                </button>
              </div>
            </div>

            <!-- 4 KPI Metric Cards -->
            <div class="tabular-nums grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div class="surface-card rounded-2xl p-4">
                <div class="text-xs text-slate-500 dark:text-slate-400">{{ t('status.currentPing') }}</div>
                <div class="mt-1 text-xl font-bold text-slate-900 dark:text-slate-100">
                  {{ selectedDetail.latestPing !== null ? `${selectedDetail.latestPing} ms` : '—' }}
                </div>
                <div v-if="selectedDetail.latestLocation" class="mt-0.5 truncate text-[11px] text-slate-400">
                  {{ codeToCountry(selectedDetail.latestLocation) }}
                </div>
              </div>

              <div class="surface-card rounded-2xl p-4">
                <div class="text-xs text-slate-500 dark:text-slate-400">{{ t('status.avgPing') }}</div>
                <div class="mt-1 text-xl font-bold text-slate-900 dark:text-slate-100">
                  {{ selectedDetail.avgPing24h !== null ? `${selectedDetail.avgPing24h} ms` : '—' }}
                </div>
                <div class="mt-0.5 text-[11px] text-slate-400">Last 24h</div>
              </div>

              <div class="surface-card rounded-2xl p-4">
                <div class="text-xs text-slate-500 dark:text-slate-400">Uptime (24h)</div>
                <div
                  class="mt-1 text-xl font-bold"
                  :style="{ color: getUptimeColor(selectedDetail.uptime24h, true) }"
                >
                  {{ selectedDetail.uptime24h !== null ? `${selectedDetail.uptime24h}%` : '—' }}
                </div>
                <div class="mt-0.5 text-[11px] text-slate-400">
                  7d: {{ selectedDetail.uptime7d !== null ? `${selectedDetail.uptime7d}%` : '—' }}
                </div>
              </div>

              <div class="surface-card rounded-2xl p-4">
                <div class="text-xs text-slate-500 dark:text-slate-400">Uptime (30d / 90d)</div>
                <div
                  class="mt-1 text-xl font-bold"
                  :style="{ color: getUptimeColor(selectedDetail.uptime30d, true) }"
                >
                  {{ selectedDetail.uptime30d !== null ? `${selectedDetail.uptime30d}%` : '—' }}
                </div>
                <div class="mt-0.5 text-[11px] text-slate-400">
                  90d: {{ selectedDetail.uptime90d !== null ? `${selectedDetail.uptime90d}%` : '—' }}
                </div>
              </div>
            </div>

            <!-- Live Heartbeat Strip -->
            <div class="surface-card rounded-2xl p-5">
              <div class="mb-3 flex items-center justify-between text-xs">
                <span class="font-semibold text-slate-700 dark:text-slate-200">
                  {{ t('status.recentHeartbeats') }} (last 60)
                </span>
                <span class="tabular-nums text-slate-400">
                  Every {{ selectedDetail.monitor.intervalSec }}s
                </span>
              </div>
              <HeartbeatBar :heartbeats="selectedDetail.heartbeats" :slots="60" />
            </div>

            <!-- Latency Chart + 90-Day Daily Uptime -->
            <div class="surface-card space-y-5 rounded-2xl p-5">
              <div>
                <div class="mb-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
                  {{ t('status.responseTimes') }}
                </div>
                <div
                  v-if="!selectedDetail.heartbeats.some((h) => h.ping > 0)"
                  class="py-8 text-center text-xs text-slate-400"
                >
                  {{ t('status.noHeartbeats') }}
                </div>
                <LatencyChart v-else :heartbeats="selectedDetail.heartbeats" height-class="h-44" />
              </div>

              <div class="border-t border-slate-200/70 pt-4 dark:border-white/10">
                <div class="mb-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
                  {{ t('status.dailyUptime90d') }}
                </div>
                <DailyUptimeBar :daily-stats="selectedDetail.dailyStats" :days="90" />
              </div>
            </div>

            <!-- Recent Important Status Events -->
            <div class="surface-card overflow-hidden rounded-2xl">
              <div class="border-b border-slate-200/70 px-5 py-3.5 text-xs font-semibold text-slate-700 dark:border-white/10 dark:text-slate-200">
                {{ t('admin.recentEvents') }}
              </div>
              <div
                v-if="selectedDetail.importantEvents.length === 0"
                class="p-6 text-center text-xs text-slate-400"
              >
                {{ t('admin.noEvents') }}
              </div>
              <div v-else class="overflow-x-auto">
                <table class="w-full text-left text-xs">
                  <thead class="bg-slate-50/70 text-slate-500 dark:bg-white/[0.03] dark:text-slate-400">
                    <tr>
                      <th class="px-4 py-2.5 font-medium">Status</th>
                      <th class="px-4 py-2.5 font-medium">Time</th>
                      <th class="px-4 py-2.5 font-medium">Location</th>
                      <th class="px-4 py-2.5 font-medium">Message</th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-slate-200/60 dark:divide-white/10">
                    <tr v-for="ev in selectedDetail.importantEvents" :key="ev.id">
                      <td class="px-4 py-2.5">
                        <StatusBadge :status="ev.status" size="sm" />
                      </td>
                      <td class="tabular-nums whitespace-nowrap px-4 py-2.5 text-slate-600 dark:text-slate-300">
                        {{ formatDateTime(ev.checkedAt) }}
                      </td>
                      <td class="whitespace-nowrap px-4 py-2.5 text-slate-500 dark:text-slate-400">
                        {{ ev.location || '—' }}
                      </td>
                      <td class="px-4 py-2.5 font-mono text-slate-700 dark:text-slate-200">
                        {{ ev.msg }}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </section>
      </div>

      <!-- TAB 2: MULTI STATUS PAGES -->
      <div v-else-if="activeTab === 'statusPages'" class="space-y-4">
        <div class="flex items-center justify-between">
          <div>
            <h2 class="text-lg font-bold text-slate-900 dark:text-slate-100">
              {{ t('admin.tabs.statusPages') }}
            </h2>
            <p class="text-xs text-slate-500 dark:text-slate-400">
              Publish multiple independent status pages with custom groups, links, and optional passwords.
            </p>
          </div>
          <button type="button" class="btn-primary" @click="openCreatePage">
            <Plus class="h-4 w-4" />
            <span>New Status Page</span>
          </button>
        </div>

        <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div
            v-for="sp in statusPages"
            :key="sp.slug"
            class="surface-card flex flex-col justify-between rounded-2xl p-5"
          >
            <div>
              <div class="flex items-start justify-between gap-2">
                <h3 class="font-bold text-slate-900 dark:text-slate-100">{{ sp.title }}</h3>
                <div class="flex items-center gap-1">
                  <span
                    v-if="sp.isDefault"
                    class="rounded-full bg-emerald-500/12 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400"
                  >
                    Default `/`
                  </span>
                  <span
                    v-if="sp.password"
                    class="rounded-full bg-amber-500/12 px-2 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-400"
                  >
                    Locked
                  </span>
                </div>
              </div>
              <div class="mt-1 font-mono text-xs text-slate-500">/status/{{ sp.slug }}</div>
              <p v-if="sp.description" class="mt-2 line-clamp-2 text-xs text-slate-500 dark:text-slate-400">
                {{ sp.description }}
              </p>
              <div class="mt-3 text-xs text-slate-400">
                {{ sp.groups.length > 0 ? `${sp.groups.length} custom group(s)` : 'All active monitors' }}
              </div>
            </div>

            <div class="mt-4 flex items-center justify-between border-t border-slate-200/70 pt-3 dark:border-white/10">
              <RouterLink
                :to="sp.isDefault ? '/' : `/status/${sp.slug}`"
                class="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 hover:underline dark:text-emerald-400"
              >
                <span>Open Page</span>
                <ExternalLink class="h-3 w-3" />
              </RouterLink>
              <div class="flex items-center gap-1.5">
                <button type="button" class="btn-secondary !px-2.5 !py-1 text-xs" @click="openEditPage(sp)">
                  Edit
                </button>
                <button
                  v-if="statusPages.length > 1"
                  type="button"
                  class="btn-danger !px-2.5 !py-1 text-xs"
                  @click="removePage(sp)"
                >
                  <Trash2 class="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- TAB 3: NOTIFICATION CHANNELS -->
      <div v-else-if="activeTab === 'notifications'" class="space-y-4">
        <div class="flex items-center justify-between">
          <div>
            <h2 class="text-lg font-bold text-slate-900 dark:text-slate-100">
              {{ t('admin.tabs.notifications') }}
            </h2>
            <p class="text-xs text-slate-500 dark:text-slate-400">
              Configure reusable channels and bind them individually to monitors.
            </p>
          </div>
          <button type="button" class="btn-primary" @click="openCreateChannel">
            <Plus class="h-4 w-4" />
            <span>New Channel</span>
          </button>
        </div>

        <div v-if="notificationChannels.length === 0" class="surface-card rounded-2xl p-10 text-center">
          <Bell class="mx-auto h-8 w-8 text-slate-300 dark:text-slate-600" />
          <p class="mt-2 text-sm text-slate-500">No notification channels yet.</p>
          <button type="button" class="btn-primary mt-4" @click="openCreateChannel">
            <Plus class="h-4 w-4" />
            <span>Add First Channel</span>
          </button>
        </div>

        <div v-else class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <div
            v-for="ch in notificationChannels"
            :key="ch.id"
            class="surface-card flex flex-col justify-between rounded-2xl p-4"
          >
            <div>
              <div class="flex items-center justify-between gap-2">
                <h3 class="font-semibold text-slate-900 dark:text-slate-100">{{ ch.name }}</h3>
                <span
                  class="rounded bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold uppercase text-slate-600 dark:bg-white/[0.08] dark:text-slate-300"
                >
                  {{ ch.type }}
                </span>
              </div>
              <div class="mt-2 flex flex-wrap gap-1.5 text-[11px]">
                <span
                  class="rounded-full px-2 py-0.5 font-medium"
                  :class="
                    ch.active
                      ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400'
                      : 'bg-slate-500/12 text-slate-500'
                  "
                >
                  {{ ch.active ? 'Active' : 'Disabled' }}
                </span>
                <span
                  v-if="ch.isDefault"
                  class="rounded-full bg-sky-500/12 px-2 py-0.5 font-medium text-sky-700 dark:text-sky-400"
                >
                  Default for new monitors
                </span>
              </div>
            </div>

            <div class="mt-4 flex items-center justify-end gap-1.5 border-t border-slate-200/70 pt-3 dark:border-white/10">
              <button type="button" class="btn-secondary !px-2.5 !py-1 text-xs" @click="openEditChannel(ch)">
                Edit &amp; Test
              </button>
              <button type="button" class="btn-danger !px-2.5 !py-1 text-xs" @click="removeChannel(ch)">
                <Trash2 class="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- TAB 4: MAINTENANCES -->
      <div v-else-if="activeTab === 'maintenances'" class="space-y-4">
        <div class="flex items-center justify-between">
          <div>
            <h2 class="text-lg font-bold text-slate-900 dark:text-slate-100">
              {{ t('admin.tabs.maintenances') }}
            </h2>
            <p class="text-xs text-slate-500 dark:text-slate-400">
              Scheduled maintenance windows suppress false downtime alerts and display notices on status pages.
            </p>
          </div>
          <button type="button" class="btn-primary" @click="openCreateMaint">
            <Plus class="h-4 w-4" />
            <span>Schedule Maintenance</span>
          </button>
        </div>

        <div v-if="maintenances.length === 0" class="surface-card rounded-2xl p-10 text-center">
          <CalendarClock class="mx-auto h-8 w-8 text-slate-300 dark:text-slate-600" />
          <p class="mt-2 text-sm text-slate-500">No maintenance windows scheduled.</p>
        </div>

        <div v-else class="space-y-3">
          <div
            v-for="m in maintenances"
            :key="m.id"
            class="surface-card flex flex-col justify-between gap-3 rounded-2xl p-4 sm:flex-row sm:items-center"
          >
            <div>
              <h3 class="font-semibold text-slate-900 dark:text-slate-100">{{ m.title }}</h3>
              <p class="mt-1 text-xs text-slate-500 dark:text-slate-400">{{ m.body }}</p>
              <div class="tabular-nums mt-2 flex flex-wrap gap-3 text-[11px] text-slate-400">
                <span>Start: {{ formatDateTime(m.startAt) }}</span>
                <span>End: {{ m.endAt ? formatDateTime(m.endAt) : 'Ongoing' }}</span>
                <span v-if="m.monitorIds.length > 0">
                  Monitors: {{ m.monitorIds.map((id) => monitorNameMap[id] || id).join(', ') }}
                </span>
              </div>
            </div>
            <div class="flex shrink-0 items-center gap-1.5">
              <button type="button" class="btn-secondary !px-2.5 !py-1 text-xs" @click="openEditMaint(m)">
                Edit
              </button>
              <button type="button" class="btn-danger !px-2.5 !py-1 text-xs" @click="removeMaint(m)">
                <Trash2 class="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- TAB 5: SETTINGS & BACKUP -->
      <div v-else-if="activeTab === 'settings'" class="mx-auto max-w-3xl space-y-5">
        <div class="surface-card rounded-2xl p-5">
          <h2 class="text-base font-bold text-slate-900 dark:text-slate-100">Global Settings</h2>
          <div class="mt-4 grid gap-4 sm:grid-cols-2">
            <div>
              <label class="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                Notification Timezone (IANA, e.g. Asia/Shanghai, UTC)
              </label>
              <input v-model="settings.timezone" type="text" class="input-base" />
            </div>
            <div>
              <label class="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                Detailed Heartbeat Retention (days, 1–90; daily stats kept 365d)
              </label>
              <input
                v-model.number="settings.heartbeatRetentionDays"
                type="number"
                min="1"
                max="90"
                class="input-base"
              />
            </div>
          </div>
          <div class="mt-4 flex justify-end">
            <button type="button" class="btn-primary" :disabled="savingSettings" @click="saveSettings">
              <Check class="h-4 w-4" />
              <span>Save Settings</span>
            </button>
          </div>
        </div>

        <!-- Environment Secrets Overview -->
        <div class="surface-card rounded-2xl p-5">
          <h2 class="text-base font-bold text-slate-900 dark:text-slate-100">
            Cloudflare Secrets &amp; Environment
          </h2>
          <p class="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Manage secrets in Cloudflare Dashboard → Worker → Settings → Variables and Secrets.
            Custom secrets can be referenced as <code class="font-mono">${SECRET_NAME}</code> in monitor URLs, headers, and notification configs.
          </p>
          <div class="mt-3 flex flex-wrap gap-2 text-xs">
            <span class="rounded-lg bg-emerald-500/12 px-2.5 py-1 font-medium text-emerald-700 dark:text-emerald-400">
              ADMIN_PASSWORD: Configured
            </span>
            <span
              class="rounded-lg px-2.5 py-1 font-medium"
              :class="
                globalSitePasswordSet
                  ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400'
                  : 'bg-slate-100 text-slate-500 dark:bg-white/[0.06] dark:text-slate-400'
              "
            >
              SITE_PASSWORD: {{ globalSitePasswordSet ? 'Configured' : 'Not set' }}
            </span>
            <span
              v-for="key in secretKeys"
              :key="key"
              class="rounded-lg bg-sky-500/12 px-2.5 py-1 font-mono text-sky-700 dark:text-sky-300"
            >
              ${{ '{' + key + '}' }}
            </span>
          </div>
        </div>

        <!-- Backup & Restore -->
        <div class="surface-card rounded-2xl p-5">
          <h2 class="text-base font-bold text-slate-900 dark:text-slate-100">Backup &amp; Restore</h2>
          <p class="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Export or import all monitors, notification channels, status pages, maintenances, and settings as JSON.
          </p>
          <div class="mt-4 flex flex-wrap gap-2.5">
            <button type="button" class="btn-secondary" @click="exportBackup">
              <Download class="h-4 w-4" />
              <span>Export JSON Backup</span>
            </button>
            <button type="button" class="btn-secondary" @click="importFileInput?.click()">
              <Upload class="h-4 w-4" />
              <span>Import JSON Backup</span>
            </button>
            <input
              ref="importFileInput"
              type="file"
              accept="application/json"
              class="hidden"
              @change="handleImportFile"
            />
            <button type="button" class="btn-danger ml-auto" @click="clearAllHeartbeats">
              <Trash2 class="h-4 w-4" />
              <span>Clear All Heartbeats</span>
            </button>
          </div>
        </div>
      </div>
    </main>

    <!-- Modals -->
    <MonitorFormModal
      :open="monitorModalOpen"
      :monitor="editingMonitor"
      :channels="notificationChannels"
      :secret-keys="secretKeys"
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
  </div>
</template>
