<script setup lang="ts">
import { computed, h, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import {
  Activity,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  ArrowUpDown,
  Bell,
  CalendarClock,
  Check,
  ChevronDown,
  ChevronRight,
  Cloud,
  CloudDownload,
  CloudUpload,
  Copy,
  Download,
  ExternalLink,
  GripVertical,
  KeyRound,
  LayoutGrid,
  Lock,
  LogOut,
  Menu,
  Moon,
  Monitor as MonitorIcon,
  Pause,
  Pin,
  PinOff,
  Play,
  Plug,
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
import { compareMonitors, normalizeGroupKey, orderGroupKeys } from '@shared/sorting'
import {
  STATUS,
  type AdminMonitorDetailResponse,
  type AdminMonitorOverviewItem,
  type GlobalSettings,
  type MaintenanceRecord,
  type MonitorRecord,
  type NotificationChannel,
  type StatusPageRecord,
  type WebDavBackupConfig,
  type WebDavBackupFile,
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
  NSelect,
  NSpin,
  NStatistic,
  NTag,
  type DataTableColumns,
  type MenuOption,
} from 'naive-ui'
import { useAdminFeedback } from '@/composables/useAdminFeedback'
import LanguageSwitcher from '@/components/LanguageSwitcher.vue'
import { formatDateTime, formatDuration } from '@/utils/time'
import { buildTimezoneOptions } from '@/utils/timezones'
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
const mobileDetailOpen = ref(false)
const mainContentRef = ref<InstanceType<typeof NLayoutContent> | null>(null)
let currentMainScrollTop = 0
let savedMobileListScrollTop = 0

function onMainContentScroll(e: Event) {
  const target = e.target as HTMLElement | null
  if (target) currentMainScrollTop = target.scrollTop
}

const showMonitorList = computed(() => isDesktop.value || !mobileDetailOpen.value)
const showMonitorDetail = computed(() => isDesktop.value || mobileDetailOpen.value)

function selectMonitor(id: string) {
  selectedMonitorId.value = id
  if (!isDesktop.value) {
    savedMobileListScrollTop = currentMainScrollTop
    mobileDetailOpen.value = true
    void nextTick(() => {
      mainContentRef.value?.scrollTo({ top: 0 })
      currentMainScrollTop = 0
    })
  }
}

function closeMobileDetail() {
  mobileDetailOpen.value = false
  void nextTick(() => {
    mainContentRef.value?.scrollTo({ top: savedMobileListScrollTop })
    currentMainScrollTop = savedMobileListScrollTop
  })
}

watch(isDesktop, (desktop) => {
  if (desktop) mobileNavOpen.value = false
  mobileDetailOpen.value = false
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
  if (tab !== 'monitors') mobileDetailOpen.value = false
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
function createDefaultWebDavConfig(): WebDavBackupConfig {
  return {
    enabled: false,
    url: '',
    username: '',
    password: '',
    filenamePrefix: 'uptimedge-backup',
    autoBackupIntervalHours: 0,
    maxBackups: 10,
    lastBackupAt: 0,
    lastBackupStatus: '',
    lastBackupMessage: '',
  }
}

const settings = ref<GlobalSettings>({
  timezone: 'UTC',
  heartbeatRetentionDays: 14,
  defaultStatusPageSlug: 'default',
  homePageMode: 'landing',
  groupOrder: [],
  pinnedGroups: [],
  webdav: createDefaultWebDavConfig(),
})
const secretKeys = ref<string[]>([])
const globalSitePasswordSet = ref(false)

// Split-pane monitor selection & filters
const searchQuery = ref('')
const statusFilter = ref<'all' | 'up' | 'down' | 'paused'>('all')
const reorderMode = ref(false)
const canReorder = computed(() => statusFilter.value === 'all' && searchQuery.value.trim().length === 0)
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

// Settings & WebDAV Backup state
const savingSettings = ref(false)
const importFileInput = ref<HTMLInputElement | null>(null)
const savingWebdav = ref(false)
const testingWebdav = ref(false)
const backingUpWebdav = ref(false)
const loadingWebdavFiles = ref(false)
const restoringWebdavFile = ref<string | null>(null)
const deletingWebdavFile = ref<string | null>(null)
const webdavFiles = ref<WebDavBackupFile[]>([])
const webdavFilesLoaded = ref(false)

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
  mobileDetailOpen.value = false
  savedMobileListScrollTop = 0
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
    settings.value = {
      ...data.settings,
      groupOrder: data.settings.groupOrder ?? [],
      pinnedGroups: data.settings.pinnedGroups ?? [],
      webdav: {
        ...createDefaultWebDavConfig(),
        ...(data.settings.webdav ?? {}),
      },
    }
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
      mobileDetailOpen.value = false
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
    const name = normalizeGroupKey(m.groupName)
    if (name) set.add(name)
  }
  return orderGroupKeys(
    Array.from(set).sort((a, b) => a.localeCompare(b)),
    settings.value.groupOrder,
    settings.value.pinnedGroups
  )
})

function getAllOrderedGroupKeys(): string[] {
  const present = Array.from(new Set(monitors.value.map((m) => normalizeGroupKey(m.groupName))))
  return orderGroupKeys(present, settings.value.groupOrder, settings.value.pinnedGroups)
}

const collapsedGroups = ref<string[]>([])
const draggingGroupKey = ref<string | null>(null)
const dragOverGroupKey = ref<string | null>(null)
const draggingMonitorId = ref<string | null>(null)
const dragOverMonitorId = ref<string | null>(null)

function groupKeyForMonitor(mon: Pick<MonitorRecord, 'groupName'>): string {
  const name = normalizeGroupKey(mon.groupName)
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
  const map = new Map<string, AdminMonitorOverviewItem[]>()
  for (const m of filteredMonitors.value) {
    const gKey = normalizeGroupKey(m.groupName)
    const list = map.get(gKey)
    if (list) list.push(m)
    else map.set(gKey, [m])
  }

  const orderedKeys = orderGroupKeys(
    Array.from(map.keys()),
    settings.value.groupOrder,
    settings.value.pinnedGroups
  )
  const pinnedGroupSet = new Set(
    (settings.value.pinnedGroups ?? []).map((k) => normalizeGroupKey(k))
  )

  const countDown = (items: AdminMonitorOverviewItem[]) =>
    items.filter((m) => m.active && m.currentStatus === STATUS.DOWN).length

  return orderedKeys.map((gKey) => {
    const items = [...(map.get(gKey) ?? [])].sort(compareMonitors)
    return {
      key: gKey ? `group:${gKey}` : '__ungrouped__',
      groupKey: gKey,
      label: gKey || t('admin.monitors.ungrouped'),
      isUngrouped: gKey === '',
      pinned: pinnedGroupSet.has(gKey),
      pinnedCount: items.filter((m) => m.pinned).length,
      items,
      downCount: countDown(items),
    }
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

async function togglePinMonitor(mon: MonitorRecord) {
  const nextPinned = !mon.pinned
  const gKey = normalizeGroupKey(mon.groupName)
  const prevMonitors = monitors.value.map((m) => ({ ...m }))
  const prevDetailPinned =
    selectedDetail.value?.monitor.id === mon.id ? selectedDetail.value.monitor.pinned : undefined

  const groupAll = monitors.value
    .filter((m) => normalizeGroupKey(m.groupName) === gKey)
    .sort(compareMonitors)
  const target = groupAll.find((m) => m.id === mon.id)
  if (target) {
    const otherPinned = groupAll.filter((m) => m.id !== mon.id && m.pinned)
    const otherUnpinned = groupAll.filter((m) => m.id !== mon.id && !m.pinned)
    const rebuilt = nextPinned
      ? [{ ...target, pinned: true }, ...otherPinned, ...otherUnpinned]
      : [...otherPinned, { ...target, pinned: false }, ...otherUnpinned]
    const nextMap = new Map(rebuilt.map((item, idx) => [item.id, { pinned: item.pinned, sortOrder: idx }]))
    monitors.value = monitors.value
      .map((m) => {
        const upd = nextMap.get(m.id)
        return upd ? { ...m, pinned: upd.pinned, sortOrder: upd.sortOrder } : m
      })
      .sort(compareMonitors)
  }
  if (selectedDetail.value?.monitor.id === mon.id) {
    selectedDetail.value = {
      ...selectedDetail.value,
      monitor: { ...selectedDetail.value.monitor, pinned: nextPinned },
    }
  }

  try {
    const resp = await fetch(`/api/admin/monitors/${encodeURIComponent(mon.id)}/pin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ pinned: nextPinned }),
    })
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`)
    toast.success(
      t(nextPinned ? 'admin.toast.pinnedMonitor' : 'admin.toast.unpinnedMonitor', { name: mon.name })
    )
    await loadDashboard(true)
  } catch {
    monitors.value = prevMonitors
    if (selectedDetail.value?.monitor.id === mon.id && prevDetailPinned !== undefined) {
      selectedDetail.value = {
        ...selectedDetail.value,
        monitor: { ...selectedDetail.value.monitor, pinned: prevDetailPinned },
      }
    }
    toast.error(t('admin.toast.orderSaveFailed'))
  }
}

async function reorderMonitorWithinGroup(
  mon: AdminMonitorOverviewItem,
  computeNextPartition: (partition: AdminMonitorOverviewItem[]) => AdminMonitorOverviewItem[] | null
) {
  if (!canReorder.value) return
  const gKey = normalizeGroupKey(mon.groupName)
  const groupAll = monitors.value
    .filter((m) => normalizeGroupKey(m.groupName) === gKey)
    .sort(compareMonitors)
  const pinnedList = groupAll.filter((m) => m.pinned)
  const unpinnedList = groupAll.filter((m) => !m.pinned)
  const targetPartition = mon.pinned ? pinnedList : unpinnedList
  const nextPartition = computeNextPartition([...targetPartition])
  if (!nextPartition) return

  const mergedGroup = mon.pinned
    ? [...nextPartition, ...unpinnedList]
    : [...pinnedList, ...nextPartition]

  const orderMap = new Map<string, number>()
  const payloadItems = mergedGroup.map((item, idx) => {
    orderMap.set(item.id, idx)
    return { id: item.id, sortOrder: idx, pinned: item.pinned }
  })

  const prevMonitors = monitors.value.map((m) => ({ ...m }))
  monitors.value = monitors.value
    .map((m) => (orderMap.has(m.id) ? { ...m, sortOrder: orderMap.get(m.id)! } : m))
    .sort(compareMonitors)

  try {
    const resp = await fetch('/api/admin/monitors/reorder', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ items: payloadItems }),
    })
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`)
  } catch {
    monitors.value = prevMonitors
    toast.error(t('admin.toast.orderSaveFailed'))
    await loadDashboard(true)
  }
}

async function moveMonitor(mon: AdminMonitorOverviewItem, delta: -1 | 1) {
  await reorderMonitorWithinGroup(mon, (partition) => {
    const idx = partition.findIndex((m) => m.id === mon.id)
    const nextIdx = idx + delta
    if (idx < 0 || nextIdx < 0 || nextIdx >= partition.length) return null
    const [item] = partition.splice(idx, 1)
    partition.splice(nextIdx, 0, item)
    return partition
  })
}

async function dropMonitor(sourceId: string, targetId: string) {
  if (!canReorder.value || sourceId === targetId) return
  const source = monitors.value.find((m) => m.id === sourceId)
  const target = monitors.value.find((m) => m.id === targetId)
  if (!source || !target) return
  if (normalizeGroupKey(source.groupName) !== normalizeGroupKey(target.groupName)) return
  if (Boolean(source.pinned) !== Boolean(target.pinned)) return
  await reorderMonitorWithinGroup(source, (partition) => {
    const fromIdx = partition.findIndex((m) => m.id === sourceId)
    const toIdx = partition.findIndex((m) => m.id === targetId)
    if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return null
    const [item] = partition.splice(fromIdx, 1)
    partition.splice(toIdx, 0, item)
    return partition
  })
}

async function persistGroupOrder(nextGroupOrder: string[], nextPinnedGroups: string[]): Promise<boolean> {
  const prevOrder = [...(settings.value.groupOrder ?? [])]
  const prevPinned = [...(settings.value.pinnedGroups ?? [])]
  settings.value = {
    ...settings.value,
    groupOrder: nextGroupOrder,
    pinnedGroups: nextPinnedGroups,
  }
  try {
    const resp = await fetch('/api/admin/groups/order', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ groupOrder: nextGroupOrder, pinnedGroups: nextPinnedGroups }),
    })
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`)
    return true
  } catch {
    settings.value = {
      ...settings.value,
      groupOrder: prevOrder,
      pinnedGroups: prevPinned,
    }
    toast.error(t('admin.toast.orderSaveFailed'))
    return false
  }
}

async function togglePinGroup(groupKey: string, label: string) {
  const ordered = getAllOrderedGroupKeys()
  const pinnedSet = new Set((settings.value.pinnedGroups ?? []).map((k) => normalizeGroupKey(k)))
  const currentPinned = ordered.filter((k) => pinnedSet.has(k))
  const currentUnpinned = ordered.filter((k) => !pinnedSet.has(k))
  const isPinned = pinnedSet.has(groupKey)
  const nextPinned = isPinned
    ? currentPinned.filter((k) => k !== groupKey)
    : [groupKey, ...currentPinned.filter((k) => k !== groupKey)]
  const nextUnpinned = isPinned
    ? [groupKey, ...currentUnpinned.filter((k) => k !== groupKey)]
    : currentUnpinned.filter((k) => k !== groupKey)
  const ok = await persistGroupOrder([...nextPinned, ...nextUnpinned], nextPinned)
  if (ok) {
    toast.success(
      t(isPinned ? 'admin.toast.unpinnedGroup' : 'admin.toast.pinnedGroup', { name: label })
    )
  }
}

async function moveGroup(groupKey: string, delta: -1 | 1) {
  if (!canReorder.value) return
  const ordered = getAllOrderedGroupKeys()
  const pinnedSet = new Set((settings.value.pinnedGroups ?? []).map((k) => normalizeGroupKey(k)))
  const pinned = ordered.filter((k) => pinnedSet.has(k))
  const unpinned = ordered.filter((k) => !pinnedSet.has(k))
  const partition = pinnedSet.has(groupKey) ? [...pinned] : [...unpinned]
  const idx = partition.indexOf(groupKey)
  const nextIdx = idx + delta
  if (idx < 0 || nextIdx < 0 || nextIdx >= partition.length) return
  const [item] = partition.splice(idx, 1)
  partition.splice(nextIdx, 0, item)
  const nextPinned = pinnedSet.has(groupKey) ? partition : pinned
  const nextUnpinned = pinnedSet.has(groupKey) ? unpinned : partition
  await persistGroupOrder([...nextPinned, ...nextUnpinned], nextPinned)
}

async function dropGroup(sourceKey: string, targetKey: string) {
  if (!canReorder.value || sourceKey === targetKey) return
  const ordered = getAllOrderedGroupKeys()
  const pinnedSet = new Set((settings.value.pinnedGroups ?? []).map((k) => normalizeGroupKey(k)))
  if (pinnedSet.has(sourceKey) !== pinnedSet.has(targetKey)) return
  const pinned = ordered.filter((k) => pinnedSet.has(k))
  const unpinned = ordered.filter((k) => !pinnedSet.has(k))
  const partition = pinnedSet.has(sourceKey) ? [...pinned] : [...unpinned]
  const fromIdx = partition.indexOf(sourceKey)
  const toIdx = partition.indexOf(targetKey)
  if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return
  const [item] = partition.splice(fromIdx, 1)
  partition.splice(toIdx, 0, item)
  const nextPinned = pinnedSet.has(sourceKey) ? partition : pinned
  const nextUnpinned = pinnedSet.has(sourceKey) ? unpinned : partition
  await persistGroupOrder([...nextPinned, ...nextUnpinned], nextPinned)
}

function clearDragState() {
  draggingGroupKey.value = null
  dragOverGroupKey.value = null
  draggingMonitorId.value = null
  dragOverMonitorId.value = null
}

function onGroupDragStart(e: DragEvent, groupKey: string) {
  if (!canReorder.value) {
    e.preventDefault()
    return
  }
  draggingGroupKey.value = groupKey
  draggingMonitorId.value = null
  if (e.dataTransfer) {
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', `group:${groupKey}`)
  }
}

function onGroupDragOver(e: DragEvent, group: { groupKey: string; pinned: boolean }) {
  if (draggingGroupKey.value === null || draggingGroupKey.value === group.groupKey) return
  const pinnedSet = new Set((settings.value.pinnedGroups ?? []).map((k) => normalizeGroupKey(k)))
  if (pinnedSet.has(draggingGroupKey.value) !== group.pinned) return
  e.preventDefault()
  dragOverGroupKey.value = group.groupKey
  if (e.dataTransfer) e.dataTransfer.dropEffect = 'move'
}

function onGroupDragLeave(groupKey: string) {
  if (dragOverGroupKey.value === groupKey) dragOverGroupKey.value = null
}

function onGroupDrop(e: DragEvent, group: { groupKey: string }) {
  e.preventDefault()
  const src = draggingGroupKey.value
  clearDragState()
  if (src !== null) void dropGroup(src, group.groupKey)
}

function onMonitorDragStart(e: DragEvent, mon: AdminMonitorOverviewItem) {
  if (!canReorder.value) {
    e.preventDefault()
    return
  }
  draggingMonitorId.value = mon.id
  draggingGroupKey.value = null
  if (e.dataTransfer) {
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', `monitor:${mon.id}`)
  }
}

function onMonitorDragOver(e: DragEvent, mon: AdminMonitorOverviewItem) {
  if (!draggingMonitorId.value || draggingMonitorId.value === mon.id) return
  const src = monitors.value.find((m) => m.id === draggingMonitorId.value)
  if (!src) return
  if (normalizeGroupKey(src.groupName) !== normalizeGroupKey(mon.groupName)) return
  if (Boolean(src.pinned) !== Boolean(mon.pinned)) return
  e.preventDefault()
  dragOverMonitorId.value = mon.id
  if (e.dataTransfer) e.dataTransfer.dropEffect = 'move'
}

function onMonitorDragLeave(monitorId: string) {
  if (dragOverMonitorId.value === monitorId) dragOverMonitorId.value = null
}

function onMonitorDrop(e: DragEvent, mon: AdminMonitorOverviewItem) {
  e.preventDefault()
  const srcId = draggingMonitorId.value
  clearDragState()
  if (srcId) void dropMonitor(srcId, mon.id)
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
    if (!isDesktop.value) mobileDetailOpen.value = false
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
const timezoneOptions = computed(() => buildTimezoneOptions(settings.value.timezone))

const homeModeOptions = computed(() => [
  { label: t('admin.settings.homeModeLanding'), value: 'landing' },
  { label: t('admin.settings.homeModeStatus'), value: 'status' },
])

const publicStatusPageUrl = computed(() => {
  if (settings.value.homePageMode === 'status') return '/'
  const def = statusPages.value.find((s) => s.isDefault)
  const slug = def?.slug || settings.value.defaultStatusPageSlug || 'default'
  return `/s/${slug}`
})

const webdavScheduleOptions = computed(() => [
  { label: t('admin.settings.webdavAutoOff'), value: 0 },
  { label: t('admin.settings.webdavAuto6h'), value: 6 },
  { label: t('admin.settings.webdavAuto12h'), value: 12 },
  { label: t('admin.settings.webdavAuto24h'), value: 24 },
  { label: t('admin.settings.webdavAuto168h'), value: 168 },
])

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

async function saveSettings() {
  savingSettings.value = true
  try {
    const resp = await fetch('/api/admin/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({
        timezone: settings.value.timezone,
        heartbeatRetentionDays: settings.value.heartbeatRetentionDays,
        defaultStatusPageSlug: settings.value.defaultStatusPageSlug,
        homePageMode: settings.value.homePageMode,
      }),
    })
    const data = (await resp.json().catch(() => ({}))) as { settings?: GlobalSettings; error?: string }
    if (!resp.ok) throw new Error(data.error || `HTTP ${resp.status}`)
    if (data.settings) {
      settings.value.timezone = data.settings.timezone
      settings.value.heartbeatRetentionDays = data.settings.heartbeatRetentionDays
      settings.value.defaultStatusPageSlug = data.settings.defaultStatusPageSlug
      settings.value.homePageMode = data.settings.homePageMode
    }
    toast.success(t('admin.toast.settingsSaved'))
  } catch (e: unknown) {
    toast.error(e instanceof Error ? e.message : t('admin.toast.saveFailed'))
  } finally {
    savingSettings.value = false
  }
}

async function saveWebdavConfig() {
  savingWebdav.value = true
  try {
    const resp = await fetch('/api/admin/backup/webdav/config', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ webdav: settings.value.webdav }),
    })
    const data = (await resp.json().catch(() => ({}))) as {
      webdav?: WebDavBackupConfig
      error?: string
    }
    if (!resp.ok || !data.webdav) throw new Error(data.error || `HTTP ${resp.status}`)
    settings.value.webdav = data.webdav
    toast.success(t('admin.toast.webdavSaved'))
  } catch (e: unknown) {
    toast.error(e instanceof Error ? e.message : t('admin.toast.saveFailed'))
  } finally {
    savingWebdav.value = false
  }
}

async function testWebdav() {
  testingWebdav.value = true
  try {
    const resp = await fetch('/api/admin/backup/webdav/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ webdav: settings.value.webdav }),
    })
    const data = (await resp.json().catch(() => ({}))) as {
      ok?: boolean
      status?: number
      message?: string
      error?: string
    }
    if (!resp.ok || !data.ok) {
      throw new Error(data.message || data.error || `HTTP ${resp.status}`)
    }
    toast.success(t('admin.toast.webdavTestSuccess', { status: data.status ?? 200 }))
  } catch (e: unknown) {
    toast.error(
      t('admin.toast.webdavTestFailed', {
        reason: e instanceof Error ? e.message : String(e),
      })
    )
  } finally {
    testingWebdav.value = false
  }
}

async function fetchWebdavFiles(silent = false) {
  loadingWebdavFiles.value = true
  try {
    const resp = await fetch('/api/admin/backup/webdav/list', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ webdav: settings.value.webdav }),
    })
    const data = (await resp.json().catch(() => ({}))) as {
      files?: WebDavBackupFile[]
      error?: string
    }
    if (!resp.ok) throw new Error(data.error || `HTTP ${resp.status}`)
    webdavFiles.value = data.files ?? []
    webdavFilesLoaded.value = true
  } catch (e: unknown) {
    if (!silent) {
      toast.error(
        t('admin.toast.webdavListFailed', {
          reason: e instanceof Error ? e.message : String(e),
        })
      )
    }
  } finally {
    loadingWebdavFiles.value = false
  }
}

async function backupToWebdav() {
  backingUpWebdav.value = true
  try {
    const resp = await fetch('/api/admin/backup/webdav/push', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ webdav: settings.value.webdav, save: true }),
    })
    const data = (await resp.json().catch(() => ({}))) as {
      ok?: boolean
      filename?: string
      webdav?: WebDavBackupConfig
      error?: string
    }
    if (data.webdav) {
      settings.value.webdav = data.webdav
    }
    if (!resp.ok || !data.ok) throw new Error(data.error || `HTTP ${resp.status}`)
    toast.success(t('admin.toast.webdavBackupSuccess', { filename: data.filename ?? '' }))
    if (webdavFilesLoaded.value) {
      await fetchWebdavFiles(true)
    }
  } catch (e: unknown) {
    toast.error(
      t('admin.toast.webdavBackupFailed', {
        reason: e instanceof Error ? e.message : String(e),
      })
    )
  } finally {
    backingUpWebdav.value = false
  }
}

async function restoreFromWebdav(filename: string) {
  if (
    !(await toast.confirm({
      title: t('admin.confirm.restoreWebdavTitle'),
      content: t('admin.confirm.restoreWebdav', { filename }),
      positiveText: t('admin.settings.webdavRestore'),
    }))
  ) {
    return
  }
  restoringWebdavFile.value = filename
  try {
    const resp = await fetch('/api/admin/backup/webdav/restore', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ webdav: settings.value.webdav, filename }),
    })
    const data = (await resp.json().catch(() => ({}))) as { ok?: boolean; error?: string }
    if (!resp.ok || !data.ok) throw new Error(data.error || `HTTP ${resp.status}`)
    toast.success(t('admin.toast.webdavRestoreSuccess', { filename }))
    await loadDashboard()
  } catch (e: unknown) {
    toast.error(
      t('admin.toast.webdavRestoreFailed', {
        reason: e instanceof Error ? e.message : String(e),
      })
    )
  } finally {
    restoringWebdavFile.value = null
  }
}

async function deleteRemoteWebdavFile(filename: string) {
  if (
    !(await toast.confirm({
      title: t('admin.confirm.deleteWebdavTitle'),
      content: t('admin.confirm.deleteWebdav', { filename }),
      positiveText: t('admin.delete'),
    }))
  ) {
    return
  }
  deletingWebdavFile.value = filename
  try {
    const resp = await fetch('/api/admin/backup/webdav/delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ webdav: settings.value.webdav, filename }),
    })
    const data = (await resp.json().catch(() => ({}))) as { ok?: boolean; error?: string }
    if (!resp.ok || !data.ok) throw new Error(data.error || `HTTP ${resp.status}`)
    webdavFiles.value = webdavFiles.value.filter((f) => f.name !== filename)
    toast.success(t('admin.toast.webdavDeleteSuccess', { filename }))
  } catch (e: unknown) {
    toast.error(
      t('admin.toast.webdavDeleteFailed', {
        reason: e instanceof Error ? e.message : String(e),
      })
    )
  } finally {
    deletingWebdavFile.value = null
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
  if (key === 'monitors') mobileDetailOpen.value = false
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
            :to="publicStatusPageUrl"
            class="inline-flex shrink-0 items-center justify-center rounded-lg p-1.5 text-slate-600 transition hover:bg-slate-900/5 hover:text-slate-900 sm:p-2 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white"
            :title="t('admin.header.publicStatusPage')"
            :aria-label="t('admin.header.publicStatusPage')"
          >
            <ExternalLink class="h-4 w-4" />
          </RouterLink>

          <LanguageSwitcher />

          <button
            type="button"
            class="shrink-0 cursor-pointer rounded-lg p-1.5 text-slate-600 transition hover:bg-slate-900/5 hover:text-slate-900 sm:p-2 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white"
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
            class="shrink-0 cursor-pointer rounded-lg p-1.5 text-slate-600 transition hover:bg-red-500/10 hover:text-red-600 sm:p-2 dark:text-slate-300 dark:hover:text-red-400"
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
      <div v-else-if="!adminConfigured" class="mx-auto my-auto w-full max-w-lg px-3 py-8 sm:px-4 sm:py-12">
        <NCard class="w-full" :bordered="true" content-style="padding: 1.75rem">
          <div class="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-amber-500/12 text-amber-600 dark:text-amber-400">
            <ShieldAlert class="h-6 w-6" />
          </div>
          <h1 class="text-center text-lg font-bold">{{ t('admin.notConfiguredTitle') }}</h1>
          <p class="mt-2 text-center text-sm leading-relaxed text-slate-500 dark:text-slate-400">
            {{ t('admin.notConfiguredDesc') }}
          </p>
          <div class="mt-5 break-words rounded-xl bg-slate-50 p-4 font-mono text-xs text-slate-700 dark:bg-white/[0.04] dark:text-slate-300">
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

      <NLayoutContent ref="mainContentRef" style="height: 100%" @scroll="onMainContentScroll">
        <main class="mx-auto w-full min-w-0 max-w-6xl px-3 py-4 sm:px-5 sm:py-5">
          <!-- TAB 1: MONITORS -->
          <div v-if="activeTab === 'monitors'">
            <div v-if="!isDesktop && !mobileDetailOpen" class="mb-3 flex items-center justify-between">
              <h2 class="text-base font-bold">{{ t('admin.tabs.monitors') }}</h2>
            </div>
            <div class="grid gap-5 lg:grid-cols-12">
            <div v-if="showMonitorList" data-testid="monitor-list-pane" class="flex min-w-0 flex-col gap-3 lg:col-span-4">
              <NCard size="small" :bordered="true">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <NButton type="primary" class="flex-1" @click="openCreateMonitor">
                    <template #icon><Plus class="h-4 w-4" /></template>
                    {{ t('admin.newMonitor') }}
                  </NButton>
                  <NButton
                    :type="reorderMode ? 'primary' : 'default'"
                    :secondary="!reorderMode"
                    data-testid="toggle-reorder-mode"
                    :title="reorderMode ? t('admin.monitors.doneReordering') : t('admin.monitors.reorder')"
                    @click="reorderMode = !reorderMode"
                  >
                    <template #icon><ArrowUpDown class="h-4 w-4" /></template>
                    <span class="whitespace-nowrap">{{ reorderMode ? t('admin.monitors.doneReordering') : t('admin.monitors.reorder') }}</span>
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

                <p
                  v-if="reorderMode && !canReorder"
                  class="mt-2 text-[11px] text-amber-600 dark:text-amber-400"
                >
                  {{ t('admin.monitors.clearFiltersToReorder') }}
                </p>
              </NCard>

              <NCard size="small" :bordered="true" content-style="padding: 0">
                <div data-testid="monitor-list-scroll-container" class="lg:max-h-[68vh] lg:overflow-y-auto">
                  <div v-if="loadingDashboard && monitors.length === 0" class="p-6 text-center">
                    <NSpin size="small" />
                    <div class="mt-2 text-xs text-slate-400">{{ t('admin.monitors.loading') }}</div>
                  </div>
                  <NEmpty v-else-if="filteredMonitors.length === 0" :description="monitors.length === 0 ? t('admin.monitors.emptyTitle') : t('admin.monitors.noMatch')" class="py-8" />

                  <div
                    v-for="(group, groupIdx) in groupedMonitors"
                    v-else
                    :key="group.key"
                    class="border-b border-slate-200/70 last:border-b-0 dark:border-white/10"
                  >
                    <div
                      role="button"
                      tabindex="0"
                      :draggable="canReorder"
                      data-testid="monitor-group-header"
                      :data-group-key="group.groupKey"
                      class="group/hdr lg:sticky lg:top-0 z-10 flex w-full cursor-pointer items-center justify-between gap-2 bg-slate-50/95 px-3 py-2 text-left backdrop-blur-sm transition hover:bg-slate-100/90 dark:bg-[#151d2e]/95 dark:hover:bg-white/[0.06]"
                      :class="[
                        dragOverGroupKey === group.groupKey ? 'ring-2 ring-inset ring-emerald-500/60' : '',
                        draggingGroupKey === group.groupKey ? 'opacity-60' : '',
                      ]"
                      @click="toggleGroup(group.key)"
                      @keydown.enter.self="toggleGroup(group.key)"
                      @keydown.space.self.prevent="toggleGroup(group.key)"
                      @dragstart="onGroupDragStart($event, group.groupKey)"
                      @dragover="onGroupDragOver($event, group)"
                      @dragleave="onGroupDragLeave(group.groupKey)"
                      @drop="onGroupDrop($event, group)"
                      @dragend="clearDragState"
                    >
                      <div class="flex min-w-0 items-center gap-1.5">
                        <GripVertical
                          v-if="canReorder && reorderMode"
                          class="h-3.5 w-3.5 shrink-0 cursor-grab text-slate-400"
                          :aria-label="t('admin.monitors.dragToReorder')"
                        />
                        <ChevronDown
                          class="h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform duration-150"
                          :class="{ '-rotate-90': !isGroupExpanded(group.key) }"
                        />
                        <Pin
                          v-if="group.pinned"
                          class="h-3 w-3 shrink-0 text-amber-500"
                          :aria-label="t('admin.monitors.pinned')"
                        />
                        <span class="truncate text-xs font-semibold text-slate-700 dark:text-slate-200">
                          {{ group.label }}
                        </span>
                      </div>

                      <div class="flex shrink-0 items-center gap-1">
                        <div
                          class="flex items-center gap-0.5 transition-opacity"
                          :class="reorderMode ? 'opacity-100' : 'opacity-0 group-hover/hdr:opacity-100 group-focus-within/hdr:opacity-100'"
                        >
                          <button
                            type="button"
                            data-testid="group-pin-btn"
                            class="inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded transition hover:bg-slate-200/80 dark:hover:bg-white/15"
                            :class="group.pinned ? 'text-amber-500' : 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'"
                            :title="group.pinned ? t('admin.monitors.unpinGroup') : t('admin.monitors.pinGroup')"
                            :aria-label="group.pinned ? t('admin.monitors.unpinGroup') : t('admin.monitors.pinGroup')"
                            @click.stop="togglePinGroup(group.groupKey, group.label)"
                          >
                            <PinOff v-if="group.pinned" class="h-3 w-3" />
                            <Pin v-else class="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            data-testid="group-up-btn"
                            class="inline-flex h-5 w-5 items-center justify-center rounded text-slate-400 transition enabled:cursor-pointer enabled:hover:bg-slate-200/80 enabled:hover:text-slate-700 disabled:cursor-not-allowed disabled:opacity-30 dark:enabled:hover:bg-white/15 dark:enabled:hover:text-slate-200"
                            :disabled="!canReorder || groupIdx === 0 || groupedMonitors[groupIdx - 1].pinned !== group.pinned"
                            :title="t('admin.monitors.moveGroupUp')"
                            :aria-label="t('admin.monitors.moveGroupUp')"
                            @click.stop="moveGroup(group.groupKey, -1)"
                          >
                            <ArrowUp class="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            data-testid="group-down-btn"
                            class="inline-flex h-5 w-5 items-center justify-center rounded text-slate-400 transition enabled:cursor-pointer enabled:hover:bg-slate-200/80 enabled:hover:text-slate-700 disabled:cursor-not-allowed disabled:opacity-30 dark:enabled:hover:bg-white/15 dark:enabled:hover:text-slate-200"
                            :disabled="!canReorder || groupIdx === groupedMonitors.length - 1 || groupedMonitors[groupIdx + 1].pinned !== group.pinned"
                            :title="t('admin.monitors.moveGroupDown')"
                            :aria-label="t('admin.monitors.moveGroupDown')"
                            @click.stop="moveGroup(group.groupKey, 1)"
                          >
                            <ArrowDown class="h-3 w-3" />
                          </button>
                        </div>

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
                    </div>

                    <div
                      v-show="isGroupExpanded(group.key)"
                      class="divide-y divide-slate-200/70 border-t border-slate-200/70 dark:divide-white/10 dark:border-white/10"
                    >
                      <div
                        v-for="(mon, monIdx) in group.items"
                        :key="mon.id"
                        role="button"
                        tabindex="0"
                        :draggable="canReorder"
                        data-testid="monitor-list-item"
                        :data-monitor-id="mon.id"
                        class="group/mon flex w-full cursor-pointer flex-col gap-2 px-4 py-3 text-left transition"
                        :class="[
                          selectedMonitorId === mon.id ? 'bg-emerald-500/[0.08] dark:bg-emerald-500/[0.12]' : 'hover:bg-slate-50 dark:hover:bg-white/[0.03]',
                          dragOverMonitorId === mon.id ? 'ring-2 ring-inset ring-emerald-500/60' : '',
                          draggingMonitorId === mon.id ? 'opacity-60' : '',
                        ]"
                        @click="selectMonitor(mon.id)"
                        @keydown.enter.self="selectMonitor(mon.id)"
                        @keydown.space.self.prevent="selectMonitor(mon.id)"
                        @dragstart.stop="onMonitorDragStart($event, mon)"
                        @dragover.stop="onMonitorDragOver($event, mon)"
                        @dragleave.stop="onMonitorDragLeave(mon.id)"
                        @drop.stop="onMonitorDrop($event, mon)"
                        @dragend.stop="clearDragState"
                      >
                        <div class="flex items-center justify-between gap-2">
                          <div class="flex min-w-0 items-center gap-2">
                            <GripVertical
                              v-if="canReorder && reorderMode"
                              class="h-3.5 w-3.5 shrink-0 cursor-grab text-slate-400"
                              :aria-label="t('admin.monitors.dragToReorder')"
                            />
                            <span
                              class="tabular-nums inline-flex shrink-0 items-center justify-center rounded-md px-1.5 py-0.5 text-[11px] font-bold text-white"
                              :style="{ backgroundColor: listBadgeColor(mon) }"
                            >
                              {{ listBadgeLabel(mon) }}
                            </span>
                            <Pin
                              v-if="mon.pinned"
                              class="h-3 w-3 shrink-0 text-amber-500"
                              :aria-label="t('admin.monitors.pinned')"
                            />
                            <span class="truncate text-sm font-semibold">{{ mon.name }}</span>
                          </div>
                          <div class="flex shrink-0 items-center gap-1">
                            <div
                              class="flex items-center gap-0.5 transition-opacity"
                              :class="reorderMode ? 'opacity-100' : 'opacity-0 group-hover/mon:opacity-100 group-focus-within/mon:opacity-100'"
                            >
                              <button
                                type="button"
                                data-testid="monitor-pin-btn"
                                class="inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded transition hover:bg-slate-200/80 dark:hover:bg-white/15"
                                :class="mon.pinned ? 'text-amber-500' : 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'"
                                :title="mon.pinned ? t('admin.monitors.unpin') : t('admin.monitors.pin')"
                                :aria-label="mon.pinned ? t('admin.monitors.unpin') : t('admin.monitors.pin')"
                                @click.stop="togglePinMonitor(mon)"
                              >
                                <PinOff v-if="mon.pinned" class="h-3 w-3" />
                                <Pin v-else class="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                data-testid="monitor-up-btn"
                                class="inline-flex h-5 w-5 items-center justify-center rounded text-slate-400 transition enabled:cursor-pointer enabled:hover:bg-slate-200/80 enabled:hover:text-slate-700 disabled:cursor-not-allowed disabled:opacity-30 dark:enabled:hover:bg-white/15 dark:enabled:hover:text-slate-200"
                                :disabled="!canReorder || monIdx === 0 || Boolean(group.items[monIdx - 1].pinned) !== Boolean(mon.pinned)"
                                :title="t('admin.monitors.moveUp')"
                                :aria-label="t('admin.monitors.moveUp')"
                                @click.stop="moveMonitor(mon, -1)"
                              >
                                <ArrowUp class="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                data-testid="monitor-down-btn"
                                class="inline-flex h-5 w-5 items-center justify-center rounded text-slate-400 transition enabled:cursor-pointer enabled:hover:bg-slate-200/80 enabled:hover:text-slate-700 disabled:cursor-not-allowed disabled:opacity-30 dark:enabled:hover:bg-white/15 dark:enabled:hover:text-slate-200"
                                :disabled="!canReorder || monIdx === group.items.length - 1 || Boolean(group.items[monIdx + 1].pinned) !== Boolean(mon.pinned)"
                                :title="t('admin.monitors.moveDown')"
                                :aria-label="t('admin.monitors.moveDown')"
                                @click.stop="moveMonitor(mon, 1)"
                              >
                                <ArrowDown class="h-3 w-3" />
                              </button>
                            </div>
                            <NTag size="tiny" :bordered="false" class="shrink-0 font-mono uppercase">{{ mon.type }}</NTag>
                            <ChevronRight
                              v-if="!isDesktop && !reorderMode"
                              class="h-4 w-4 shrink-0 text-slate-400"
                              aria-hidden="true"
                            />
                          </div>
                        </div>
                        <div class="flex items-center gap-2.5">
                          <div class="min-w-0 flex-1">
                            <HeartbeatBar :heartbeats="mon.recentHeartbeats" :slots="24" compact />
                          </div>
                          <span class="tabular-nums shrink-0 text-[11px] text-slate-400">
                            {{ mon.latestPing ? `${mon.latestPing}ms` : '—' }}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </NCard>
            </div>

            <!-- Right Detail Pane -->
            <section v-if="showMonitorDetail" data-testid="monitor-detail-pane" class="min-w-0 lg:col-span-8">
              <div v-if="!isDesktop" class="mb-3 flex items-center justify-between gap-2">
                <NButton
                  size="small"
                  quaternary
                  data-testid="mobile-back-to-list"
                  @click="closeMobileDetail"
                >
                  <template #icon><ArrowLeft class="h-4 w-4" /></template>
                  {{ t('admin.monitors.backToList') }}
                </NButton>
              </div>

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
                        <h2 class="min-w-0 break-words text-lg font-bold sm:text-xl">{{ selectedDetail.monitor.name }}</h2>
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
                      <NButton size="small" secondary data-testid="detail-pin-btn" @click="togglePinMonitor(selectedDetail.monitor)">
                        <template #icon>
                          <PinOff v-if="selectedDetail.monitor.pinned" class="h-3.5 w-3.5" />
                          <Pin v-else class="h-3.5 w-3.5" />
                        </template>
                        {{ selectedDetail.monitor.pinned ? t('admin.monitors.unpin') : t('admin.monitors.pin') }}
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
                  <div class="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs">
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
                <div class="mt-1 break-all font-mono text-xs text-slate-500">/s/{{ sp.slug }}</div>
                <p v-if="sp.description" class="mt-2 line-clamp-2 text-xs text-slate-500 dark:text-slate-400">{{ sp.description }}</p>
                <div class="mt-3 text-xs text-slate-400">
                  {{ sp.groups.length > 0 ? t('admin.statusPages.customGroupsCount', { count: sp.groups.length }, sp.groups.length) : t('admin.statusPages.allActiveMonitors') }}
                </div>
                <template #action>
                  <div class="flex items-center justify-between gap-2">
                    <RouterLink :to="`/s/${sp.slug}`" class="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 hover:underline dark:text-emerald-400">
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
                      <h3 class="min-w-0 break-words font-semibold">{{ m.title }}</h3>
                      <NTag size="small" round :bordered="false" :type="maintStatus(m) === 'active' ? 'warning' : maintStatus(m) === 'upcoming' ? 'info' : 'default'">
                        {{ t(maintStatus(m) === 'active' ? 'admin.maintenances.statusActive' : maintStatus(m) === 'upcoming' ? 'admin.maintenances.statusUpcoming' : 'admin.maintenances.statusEnded') }}
                      </NTag>
                    </div>
                    <p class="mt-1 break-words text-xs text-slate-500 dark:text-slate-400">{{ m.body }}</p>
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
              <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div class="min-w-0">
                  <label class="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">{{ t('admin.settings.timezoneLabel') }}</label>
                  <NSelect
                    v-model:value="settings.timezone"
                    filterable
                    :options="timezoneOptions"
                    :placeholder="t('admin.settings.timezonePlaceholder')"
                    data-testid="timezone-select"
                    class="w-full"
                  />
                </div>
                <div class="min-w-0">
                  <label class="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">{{ t('admin.settings.retentionLabel') }}</label>
                  <NInputNumber v-model:value="settings.heartbeatRetentionDays" :min="1" :max="90" :precision="0" class="w-full" />
                </div>
                <div class="min-w-0 sm:col-span-2">
                  <label class="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">{{ t('admin.settings.homeModeLabel') }}</label>
                  <NSelect
                    v-model:value="settings.homePageMode"
                    :options="homeModeOptions"
                    data-testid="home-mode-select"
                    class="w-full"
                  />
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

            <NCard :bordered="true">
              <template #header>
                <div class="flex items-center gap-2">
                  <Cloud class="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                  <span>{{ t('admin.settings.webdavTitle') }}</span>
                </div>
              </template>
              <p class="text-xs text-slate-500 dark:text-slate-400">{{ t('admin.settings.webdavDesc') }}</p>

              <div class="mt-4 grid gap-3 sm:grid-cols-2">
                <div class="sm:col-span-2">
                  <label class="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">{{ t('admin.settings.webdavUrl') }}</label>
                  <NInput
                    v-model:value="settings.webdav.url"
                    :placeholder="t('admin.settings.webdavUrlPlaceholder')"
                    data-testid="webdav-url-input"
                  />
                </div>
                <div>
                  <label class="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">{{ t('admin.settings.webdavUsername') }}</label>
                  <NInput
                    v-model:value="settings.webdav.username"
                    :placeholder="t('admin.settings.webdavUsernamePlaceholder')"
                    data-testid="webdav-user-input"
                  />
                </div>
                <div>
                  <label class="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">{{ t('admin.settings.webdavPassword') }}</label>
                  <NInput
                    v-model:value="settings.webdav.password"
                    type="password"
                    show-password-on="click"
                    autocomplete="new-password"
                    :placeholder="t('admin.settings.webdavPasswordPlaceholder')"
                    data-testid="webdav-pass-input"
                  />
                </div>
                <div>
                  <label class="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">{{ t('admin.settings.webdavPrefix') }}</label>
                  <NInput
                    v-model:value="settings.webdav.filenamePrefix"
                    placeholder="uptimedge-backup"
                    data-testid="webdav-prefix-input"
                  />
                </div>
                <div>
                  <label class="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">{{ t('admin.settings.webdavMaxBackups') }}</label>
                  <NInputNumber
                    v-model:value="settings.webdav.maxBackups"
                    :min="0"
                    :max="100"
                    :precision="0"
                    class="w-full"
                    data-testid="webdav-max-input"
                  />
                </div>
                <div class="sm:col-span-2">
                  <label class="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">{{ t('admin.settings.webdavAutoInterval') }}</label>
                  <NSelect
                    v-model:value="settings.webdav.autoBackupIntervalHours"
                    :options="webdavScheduleOptions"
                    data-testid="webdav-auto-select"
                  />
                </div>
              </div>

              <div v-if="secretKeys.length > 0" class="mt-3 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400">
                <span>{{ t('admin.monitorForm.availableSecrets') }}</span>
                <NTag v-for="k in secretKeys" :key="k" size="small" class="font-mono" :bordered="false">
                  ${{ '{' + k + '}' }}
                </NTag>
              </div>

              <div
                v-if="settings.webdav.lastBackupStatus"
                class="mt-3 break-words rounded-lg px-3 py-2 text-xs"
                :class="
                  settings.webdav.lastBackupStatus === 'ok'
                    ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                    : 'bg-red-500/10 text-red-700 dark:text-red-300'
                "
                data-testid="webdav-last-status"
              >
                {{
                  settings.webdav.lastBackupStatus === 'ok'
                    ? t('admin.settings.webdavLastBackupOk', {
                        time: formatDateTime(settings.webdav.lastBackupAt, locale),
                        detail: settings.webdav.lastBackupMessage,
                      })
                    : t('admin.settings.webdavLastBackupError', {
                        detail: settings.webdav.lastBackupMessage,
                      })
                }}
              </div>

              <div class="mt-4 flex flex-wrap items-center gap-2">
                <NButton
                  secondary
                  :loading="testingWebdav"
                  :disabled="!settings.webdav.url.trim()"
                  data-testid="webdav-test-btn"
                  @click="testWebdav"
                >
                  <template #icon><Plug class="h-4 w-4" /></template>
                  {{ t('admin.settings.webdavTest') }}
                </NButton>
                <NButton
                  secondary
                  :loading="savingWebdav"
                  data-testid="webdav-save-btn"
                  @click="saveWebdavConfig"
                >
                  <template #icon><Check class="h-4 w-4" /></template>
                  {{ t('admin.settings.webdavSave') }}
                </NButton>
                <NButton
                  type="primary"
                  :loading="backingUpWebdav"
                  :disabled="!settings.webdav.url.trim()"
                  data-testid="webdav-push-btn"
                  @click="backupToWebdav"
                >
                  <template #icon><CloudUpload class="h-4 w-4" /></template>
                  {{ t('admin.settings.webdavBackupNow') }}
                </NButton>
                <NButton
                  secondary
                  class="sm:ml-auto"
                  :loading="loadingWebdavFiles"
                  :disabled="!settings.webdav.url.trim()"
                  data-testid="webdav-list-btn"
                  @click="fetchWebdavFiles(false)"
                >
                  <template #icon><RefreshCw class="h-4 w-4" /></template>
                  {{ t('admin.settings.webdavListFiles') }}
                </NButton>
              </div>

              <div v-if="webdavFilesLoaded" class="mt-4 border-t border-slate-200/70 pt-4 dark:border-white/10">
                <div class="mb-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
                  {{ t('admin.settings.webdavRemoteFiles') }}
                </div>
                <div
                  v-if="webdavFiles.length === 0"
                  class="rounded-lg border border-dashed border-slate-200 px-3 py-4 text-center text-xs text-slate-400 dark:border-white/10"
                >
                  {{ t('admin.settings.webdavNoFiles') }}
                </div>
                <div v-else class="divide-y divide-slate-200/70 rounded-lg border border-slate-200/70 dark:divide-white/10 dark:border-white/10">
                  <div
                    v-for="file in webdavFiles"
                    :key="file.name"
                    data-testid="webdav-file-row"
                    class="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                  >
                    <div class="min-w-0 flex-1">
                      <div class="truncate font-mono font-medium text-slate-800 dark:text-slate-100">{{ file.name }}</div>
                      <div class="tabular-nums mt-0.5 text-[11px] text-slate-400">
                        <span>{{ formatBytes(file.size) }}</span>
                        <span v-if="file.lastModified"> · {{ formatDateTime(file.lastModified, locale) }}</span>
                      </div>
                    </div>
                    <div class="flex shrink-0 items-center gap-1.5">
                      <NButton
                        size="tiny"
                        secondary
                        :loading="restoringWebdavFile === file.name"
                        data-testid="webdav-restore-btn"
                        @click="restoreFromWebdav(file.name)"
                      >
                        <template #icon><CloudDownload class="h-3.5 w-3.5" /></template>
                        {{ t('admin.settings.webdavRestore') }}
                      </NButton>
                      <NButton
                        size="tiny"
                        secondary
                        type="error"
                        :loading="deletingWebdavFile === file.name"
                        :aria-label="t('admin.delete')"
                        data-testid="webdav-delete-btn"
                        @click="deleteRemoteWebdavFile(file.name)"
                      >
                        <Trash2 class="h-3.5 w-3.5" />
                      </NButton>
                    </div>
                  </div>
                </div>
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
