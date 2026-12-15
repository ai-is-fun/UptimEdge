import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { normalizeGroupKey, orderGroupKeys } from '@shared/sorting'
import {
  STATUS,
  type AdminMonitorOverviewItem,
  type GlobalSettings,
  type MaintenanceRecord,
  type NotificationChannel,
  type StatusPageRecord,
  type WebDavBackupConfig,
} from '@shared/types'
import {
  ApiError,
  clearAllHeartbeats,
  deleteMaintenance,
  deleteNotificationChannel,
  deleteStatusPage,
  fetchAdminDashboard,
  runAllChecks,
  updateGroupOrder,
  updateSettings,
  type RunChecksSummary,
  type UpdateSettingsPayload,
} from '@/api'
import { useMonitorsStore } from './monitors'

export function createDefaultWebDavConfig(): WebDavBackupConfig {
  return {
    enabled: false,
    url: '',
    username: '',
    password: '',
    filenamePrefix: 'uptimedge-backup',
    autoBackupIntervalHours: 0,
    maxBackups: 10,
    lastBackupAt: 0,
    lastBackupAttemptAt: 0,
    lastBackupStatus: '',
    lastBackupMessage: '',
  }
}

export function createDefaultGlobalSettings(): GlobalSettings {
  return {
    timezone: 'UTC',
    heartbeatRetentionDays: 14,
    defaultStatusPageSlug: 'default',
    defaultNotificationChannelIds: [],
    groupOrder: [],
    pinnedGroups: [],
    webdav: createDefaultWebDavConfig(),
  }
}

export const useDashboardStore = defineStore('dashboard', () => {
  const loading = ref(false)
  const runningAllChecks = ref(false)
  const monitors = ref<AdminMonitorOverviewItem[]>([])
  const notificationChannels = ref<NotificationChannel[]>([])
  const statusPages = ref<StatusPageRecord[]>([])
  const maintenances = ref<MaintenanceRecord[]>([])
  const settings = ref<GlobalSettings>(createDefaultGlobalSettings())
  const secretKeys = ref<string[]>([])
  const globalSitePasswordSet = ref(false)
  const lastLoadError = ref<string | null>(null)

  let dashboardRequestSeq = 0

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

  const monitorNameMap = computed(() => {
    const out: Record<string, string> = {}
    for (const m of monitors.value) out[m.id] = m.name
    return out
  })

  async function loadDashboard(
    options: { silent?: boolean; initialMonitorId?: string | null } = {}
  ): Promise<boolean> {
    const silent = options.silent ?? false
    const reqSeq = ++dashboardRequestSeq
    if (!silent) loading.value = true
    lastLoadError.value = null

    try {
      const data = await fetchAdminDashboard()
      if (reqSeq !== dashboardRequestSeq) return true

      monitors.value = data.monitors
      notificationChannels.value = data.notificationChannels
      statusPages.value = data.statusPages
      maintenances.value = data.maintenances
      settings.value = {
        ...data.settings,
        defaultNotificationChannelIds: data.settings.defaultNotificationChannelIds ?? [],
        groupOrder: data.settings.groupOrder ?? [],
        pinnedGroups: data.settings.pinnedGroups ?? [],
        webdav: data.settings.webdav
          ? { ...createDefaultWebDavConfig(), ...data.settings.webdav }
          : createDefaultWebDavConfig(),
      }
      secretKeys.value = data.secretKeys
      globalSitePasswordSet.value = data.globalSitePasswordSet

      await useMonitorsStore().syncAfterDashboard(data.monitors, {
        silent,
        preferredMonitorId: options.initialMonitorId,
      })
      return true
    } catch (err: unknown) {
      if (err instanceof ApiError && err.status === 401) {
        return false
      }
      lastLoadError.value = err instanceof Error ? err.message : null
      if (!silent) throw err
      return true
    } finally {
      if (reqSeq === dashboardRequestSeq) {
        loading.value = false
      }
    }
  }

  async function saveSettings(payload: UpdateSettingsPayload): Promise<GlobalSettings> {
    const data = await updateSettings(payload)
    if (data.settings) {
      settings.value.timezone = data.settings.timezone
      settings.value.heartbeatRetentionDays = data.settings.heartbeatRetentionDays
      settings.value.defaultStatusPageSlug = data.settings.defaultStatusPageSlug
      settings.value.defaultNotificationChannelIds =
        data.settings.defaultNotificationChannelIds ?? []
      const defaultSet = new Set(settings.value.defaultNotificationChannelIds)
      notificationChannels.value = notificationChannels.value.map((ch) => ({
        ...ch,
        isDefault: defaultSet.has(ch.id),
      }))
    }
    return settings.value
  }

  async function persistGroupOrder(
    nextGroupOrder: string[],
    nextPinnedGroups: string[]
  ): Promise<boolean> {
    const prevOrder = [...(settings.value.groupOrder ?? [])]
    const prevPinned = [...(settings.value.pinnedGroups ?? [])]
    settings.value = {
      ...settings.value,
      groupOrder: nextGroupOrder,
      pinnedGroups: nextPinnedGroups,
    }
    try {
      await updateGroupOrder(nextGroupOrder, nextPinnedGroups)
      return true
    } catch {
      settings.value = {
        ...settings.value,
        groupOrder: prevOrder,
        pinnedGroups: prevPinned,
      }
      return false
    }
  }

  async function triggerAllChecks(): Promise<RunChecksSummary> {
    runningAllChecks.value = true
    try {
      const data = await runAllChecks()
      await loadDashboard({ silent: true })
      return data.summary
    } finally {
      runningAllChecks.value = false
    }
  }

  async function clearAllHistory() {
    await clearAllHeartbeats()
    await loadDashboard({ silent: true })
  }

  async function removeNotificationChannel(id: string) {
    await deleteNotificationChannel(id)
    await loadDashboard({ silent: true })
  }

  async function removeStatusPage(slug: string) {
    await deleteStatusPage(slug)
    await loadDashboard({ silent: true })
  }

  async function removeMaintenance(id: string) {
    await deleteMaintenance(id)
    await loadDashboard({ silent: true })
  }

  function reset() {
    dashboardRequestSeq++
    loading.value = false
    runningAllChecks.value = false
    monitors.value = []
    notificationChannels.value = []
    statusPages.value = []
    maintenances.value = []
    settings.value = createDefaultGlobalSettings()
    secretKeys.value = []
    globalSitePasswordSet.value = false
    lastLoadError.value = null
  }

  return {
    loading,
    runningAllChecks,
    monitors,
    notificationChannels,
    statusPages,
    maintenances,
    settings,
    secretKeys,
    globalSitePasswordSet,
    lastLoadError,
    summaryCounts,
    existingGroups,
    getAllOrderedGroupKeys,
    monitorNameMap,
    loadDashboard,
    saveSettings,
    persistGroupOrder,
    triggerAllChecks,
    clearAllHistory,
    removeNotificationChannel,
    removeStatusPage,
    removeMaintenance,
    reset,
  }
})
