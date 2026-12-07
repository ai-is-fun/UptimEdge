import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { compareMonitors, normalizeGroupKey, orderGroupKeys } from '@shared/sorting'
import {
  STATUS,
  type AdminMonitorDetailResponse,
  type AdminMonitorOverviewItem,
  type MonitorRecord,
} from '@shared/types'
import {
  checkMonitorNow,
  clearMonitorHeartbeats,
  cloneMonitor,
  deleteMonitor,
  fetchMonitorDetail,
  reorderMonitors,
  toggleMonitorActive,
  toggleMonitorPinned,
} from '@/api'
import { useDashboardStore } from './dashboard'

export type MonitorStatusFilter = 'all' | 'up' | 'down' | 'paused'

export interface MonitorGroupSection {
  key: string
  groupKey: string
  label: string
  isUngrouped: boolean
  pinned: boolean
  pinnedCount: number
  items: AdminMonitorOverviewItem[]
  downCount: number
}

export const useMonitorsStore = defineStore('monitors', () => {
  const dashboardStore = useDashboardStore()

  const searchQuery = ref('')
  const statusFilter = ref<MonitorStatusFilter>('all')
  const reorderMode = ref(false)
  const selectedMonitorId = ref<string | null>(null)
  const selectedDetail = ref<AdminMonitorDetailResponse | null>(null)
  const loadingDetail = ref(false)
  const checkingSingle = ref(false)
  const collapsedGroups = ref<string[]>([])

  let detailRequestSeq = 0
  let detailAbortController: AbortController | null = null
  let inFlightDetailId: string | null = null
  let inFlightDetailSilent = false

  const canReorder = computed(
    () => statusFilter.value === 'all' && searchQuery.value.trim().length === 0
  )

  const filteredMonitors = computed(() => {
    const q = searchQuery.value.trim().toLowerCase()
    return dashboardStore.monitors.filter((m) => {
      if (statusFilter.value === 'up' && (!m.active || m.currentStatus !== STATUS.UP)) return false
      if (statusFilter.value === 'down' && (!m.active || m.currentStatus !== STATUS.DOWN)) {
        return false
      }
      if (statusFilter.value === 'paused' && m.active) return false
      if (q) {
        const hay = `${m.name} ${m.target} ${m.groupName} ${m.type}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  })

  function buildGroupedMonitors(ungroupedLabel: string): MonitorGroupSection[] {
    const map = new Map<string, AdminMonitorOverviewItem[]>()
    for (const m of filteredMonitors.value) {
      const gKey = normalizeGroupKey(m.groupName)
      const list = map.get(gKey)
      if (list) list.push(m)
      else map.set(gKey, [m])
    }

    const orderedKeys = orderGroupKeys(
      Array.from(map.keys()),
      dashboardStore.settings.groupOrder,
      dashboardStore.settings.pinnedGroups
    )
    const pinnedGroupSet = new Set(
      (dashboardStore.settings.pinnedGroups ?? []).map((k) => normalizeGroupKey(k))
    )

    return orderedKeys.map((gKey) => {
      const items = [...(map.get(gKey) ?? [])].sort(compareMonitors)
      return {
        key: gKey ? `group:${gKey}` : '__ungrouped__',
        groupKey: gKey,
        label: gKey || ungroupedLabel,
        isUngrouped: gKey === '',
        pinned: pinnedGroupSet.has(gKey),
        pinnedCount: items.filter((m) => m.pinned).length,
        items,
        downCount: items.filter((m) => m.active && m.currentStatus === STATUS.DOWN).length,
      }
    })
  }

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

  async function loadDetail(id: string, silent = false) {
    if (inFlightDetailId === id && !inFlightDetailSilent) return
    detailAbortController?.abort()
    const controller = new AbortController()
    detailAbortController = controller
    const seq = ++detailRequestSeq
    inFlightDetailId = id
    inFlightDetailSilent = silent
    if (!silent) loadingDetail.value = true

    try {
      const detail = await fetchMonitorDetail(id, controller.signal)
      if (seq === detailRequestSeq && selectedMonitorId.value === id) {
        selectedDetail.value = detail
      }
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') return
    } finally {
      if (seq === detailRequestSeq) {
        loadingDetail.value = false
        inFlightDetailId = null
        inFlightDetailSilent = false
        if (detailAbortController === controller) {
          detailAbortController = null
        }
      }
    }
  }

  async function syncAfterDashboard(
    monitorsList: AdminMonitorOverviewItem[],
    options: { silent?: boolean; preferredMonitorId?: string | null } = {}
  ) {
    const preferred = options.preferredMonitorId
    if (preferred && monitorsList.some((m) => m.id === preferred)) {
      selectedMonitorId.value = preferred
      const mon = monitorsList.find((m) => m.id === preferred)
      if (mon) ensureMonitorGroupExpanded(mon)
    } else if (!selectedMonitorId.value && monitorsList.length > 0) {
      selectedMonitorId.value = monitorsList[0].id
    } else if (
      selectedMonitorId.value &&
      !monitorsList.some((m) => m.id === selectedMonitorId.value)
    ) {
      selectedMonitorId.value = monitorsList[0]?.id ?? null
    }

    const targetId = selectedMonitorId.value
    if (targetId) {
      await loadDetail(targetId, options.silent ?? false)
    } else {
      selectedDetail.value = null
    }
  }

  function selectMonitor(id: string) {
    selectedMonitorId.value = id
    const mon = dashboardStore.monitors.find((m) => m.id === id)
    if (mon) ensureMonitorGroupExpanded(mon)
    const alreadyLoaded = selectedDetail.value?.monitor.id === id && inFlightDetailId !== id
    void loadDetail(id, alreadyLoaded)
  }

  async function checkSingle(id: string) {
    checkingSingle.value = true
    try {
      await checkMonitorNow(id)
      await dashboardStore.loadDashboard({ silent: true })
    } finally {
      checkingSingle.value = false
    }
  }

  async function togglePause(mon: MonitorRecord) {
    await toggleMonitorActive(mon.id, !mon.active)
    await dashboardStore.loadDashboard({ silent: true })
  }

  async function pinMonitor(mon: MonitorRecord) {
    const nextPinned = !mon.pinned
    const gKey = normalizeGroupKey(mon.groupName)
    const prevMonitors = dashboardStore.monitors.map((m) => ({ ...m }))
    const prevDetailPinned =
      selectedDetail.value?.monitor.id === mon.id ? selectedDetail.value.monitor.pinned : undefined

    const groupAll = dashboardStore.monitors
      .filter((m) => normalizeGroupKey(m.groupName) === gKey)
      .sort(compareMonitors)
    const target = groupAll.find((m) => m.id === mon.id)
    if (target) {
      const otherPinned = groupAll.filter((m) => m.id !== mon.id && m.pinned)
      const otherUnpinned = groupAll.filter((m) => m.id !== mon.id && !m.pinned)
      const rebuilt = nextPinned
        ? [{ ...target, pinned: true }, ...otherPinned, ...otherUnpinned]
        : [...otherPinned, { ...target, pinned: false }, ...otherUnpinned]
      const nextMap = new Map(
        rebuilt.map((item, idx) => [item.id, { pinned: item.pinned, sortOrder: idx }])
      )
      dashboardStore.monitors = dashboardStore.monitors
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
      await toggleMonitorPinned(mon.id, nextPinned)
      await dashboardStore.loadDashboard({ silent: true })
    } catch (err: unknown) {
      dashboardStore.monitors = prevMonitors
      if (selectedDetail.value?.monitor.id === mon.id && prevDetailPinned !== undefined) {
        selectedDetail.value = {
          ...selectedDetail.value,
          monitor: { ...selectedDetail.value.monitor, pinned: prevDetailPinned },
        }
      }
      throw err
    }
  }

  async function reorderMonitorWithinGroup(
    mon: AdminMonitorOverviewItem,
    computeNextPartition: (
      partition: AdminMonitorOverviewItem[]
    ) => AdminMonitorOverviewItem[] | null
  ): Promise<boolean> {
    if (!canReorder.value) return true
    const gKey = normalizeGroupKey(mon.groupName)
    const groupAll = dashboardStore.monitors
      .filter((m) => normalizeGroupKey(m.groupName) === gKey)
      .sort(compareMonitors)
    const pinnedList = groupAll.filter((m) => m.pinned)
    const unpinnedList = groupAll.filter((m) => !m.pinned)
    const targetPartition = mon.pinned ? pinnedList : unpinnedList
    const nextPartition = computeNextPartition([...targetPartition])
    if (!nextPartition) return true

    const mergedGroup = mon.pinned
      ? [...nextPartition, ...unpinnedList]
      : [...pinnedList, ...nextPartition]

    const orderMap = new Map<string, number>()
    const payloadItems = mergedGroup.map((item, idx) => {
      orderMap.set(item.id, idx)
      return { id: item.id, sortOrder: idx, pinned: item.pinned }
    })

    const prevMonitors = dashboardStore.monitors.map((m) => ({ ...m }))
    dashboardStore.monitors = dashboardStore.monitors
      .map((m) => (orderMap.has(m.id) ? { ...m, sortOrder: orderMap.get(m.id)! } : m))
      .sort(compareMonitors)

    try {
      await reorderMonitors(payloadItems)
      return true
    } catch {
      dashboardStore.monitors = prevMonitors
      await dashboardStore.loadDashboard({ silent: true })
      return false
    }
  }

  async function moveMonitor(mon: AdminMonitorOverviewItem, delta: -1 | 1): Promise<boolean> {
    return reorderMonitorWithinGroup(mon, (partition) => {
      const idx = partition.findIndex((m) => m.id === mon.id)
      const nextIdx = idx + delta
      if (idx < 0 || nextIdx < 0 || nextIdx >= partition.length) return null
      const [item] = partition.splice(idx, 1)
      partition.splice(nextIdx, 0, item)
      return partition
    })
  }

  async function dropMonitor(sourceId: string, targetId: string): Promise<boolean> {
    if (!canReorder.value || sourceId === targetId) return true
    const source = dashboardStore.monitors.find((m) => m.id === sourceId)
    const target = dashboardStore.monitors.find((m) => m.id === targetId)
    if (!source || !target) return true
    if (normalizeGroupKey(source.groupName) !== normalizeGroupKey(target.groupName)) return true
    if (Boolean(source.pinned) !== Boolean(target.pinned)) return true
    return reorderMonitorWithinGroup(source, (partition) => {
      const fromIdx = partition.findIndex((m) => m.id === sourceId)
      const toIdx = partition.findIndex((m) => m.id === targetId)
      if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return null
      const [item] = partition.splice(fromIdx, 1)
      partition.splice(toIdx, 0, item)
      return partition
    })
  }

  async function togglePinGroup(groupKey: string): Promise<{ ok: boolean; isPinned: boolean }> {
    const ordered = dashboardStore.getAllOrderedGroupKeys()
    const pinnedSet = new Set(
      (dashboardStore.settings.pinnedGroups ?? []).map((k) => normalizeGroupKey(k))
    )
    const currentPinned = ordered.filter((k) => pinnedSet.has(k))
    const currentUnpinned = ordered.filter((k) => !pinnedSet.has(k))
    const isPinned = pinnedSet.has(groupKey)
    const nextPinned = isPinned
      ? currentPinned.filter((k) => k !== groupKey)
      : [groupKey, ...currentPinned.filter((k) => k !== groupKey)]
    const nextUnpinned = isPinned
      ? [groupKey, ...currentUnpinned.filter((k) => k !== groupKey)]
      : currentUnpinned.filter((k) => k !== groupKey)
    const ok = await dashboardStore.persistGroupOrder([...nextPinned, ...nextUnpinned], nextPinned)
    return { ok, isPinned }
  }

  async function moveGroup(groupKey: string, delta: -1 | 1): Promise<boolean> {
    if (!canReorder.value) return true
    const ordered = dashboardStore.getAllOrderedGroupKeys()
    const pinnedSet = new Set(
      (dashboardStore.settings.pinnedGroups ?? []).map((k) => normalizeGroupKey(k))
    )
    const pinned = ordered.filter((k) => pinnedSet.has(k))
    const unpinned = ordered.filter((k) => !pinnedSet.has(k))
    const partition = pinnedSet.has(groupKey) ? [...pinned] : [...unpinned]
    const idx = partition.indexOf(groupKey)
    const nextIdx = idx + delta
    if (idx < 0 || nextIdx < 0 || nextIdx >= partition.length) return true
    const [item] = partition.splice(idx, 1)
    partition.splice(nextIdx, 0, item)
    const nextPinned = pinnedSet.has(groupKey) ? partition : pinned
    const nextUnpinned = pinnedSet.has(groupKey) ? unpinned : partition
    return dashboardStore.persistGroupOrder([...nextPinned, ...nextUnpinned], nextPinned)
  }

  async function dropGroup(sourceKey: string, targetKey: string): Promise<boolean> {
    if (!canReorder.value || sourceKey === targetKey) return true
    const ordered = dashboardStore.getAllOrderedGroupKeys()
    const pinnedSet = new Set(
      (dashboardStore.settings.pinnedGroups ?? []).map((k) => normalizeGroupKey(k))
    )
    if (pinnedSet.has(sourceKey) !== pinnedSet.has(targetKey)) return true
    const pinned = ordered.filter((k) => pinnedSet.has(k))
    const unpinned = ordered.filter((k) => !pinnedSet.has(k))
    const partition = pinnedSet.has(sourceKey) ? [...pinned] : [...unpinned]
    const fromIdx = partition.indexOf(sourceKey)
    const toIdx = partition.indexOf(targetKey)
    if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return true
    const [item] = partition.splice(fromIdx, 1)
    partition.splice(toIdx, 0, item)
    const nextPinned = pinnedSet.has(sourceKey) ? partition : pinned
    const nextUnpinned = pinnedSet.has(sourceKey) ? unpinned : partition
    return dashboardStore.persistGroupOrder([...nextPinned, ...nextUnpinned], nextPinned)
  }

  async function clone(id: string): Promise<MonitorRecord> {
    const res = await cloneMonitor(id)
    selectedMonitorId.value = res.monitor.id
    await dashboardStore.loadDashboard({ silent: true })
    return res.monitor
  }

  async function clearHistory(id: string) {
    await clearMonitorHeartbeats(id)
    await dashboardStore.loadDashboard({ silent: true })
  }

  async function remove(id: string) {
    await deleteMonitor(id)
    if (selectedMonitorId.value === id) {
      selectedMonitorId.value = null
      selectedDetail.value = null
    }
    await dashboardStore.loadDashboard({ silent: true })
  }

  async function onSaved(mon: MonitorRecord) {
    ensureMonitorGroupExpanded(mon)
    selectedMonitorId.value = mon.id
    const idx = dashboardStore.monitors.findIndex((m) => m.id === mon.id)
    if (idx >= 0) {
      dashboardStore.monitors = dashboardStore.monitors.map((m) =>
        m.id === mon.id ? { ...m, ...mon } : m
      )
    }
    if (selectedDetail.value?.monitor.id === mon.id) {
      selectedDetail.value = {
        ...selectedDetail.value,
        monitor: { ...selectedDetail.value.monitor, ...mon },
      }
    } else {
      void loadDetail(mon.id, false)
    }
    await dashboardStore.loadDashboard({ silent: true })
  }

  function abortDetailRequest() {
    detailAbortController?.abort()
  }

  function reset() {
    detailRequestSeq++
    detailAbortController?.abort()
    detailAbortController = null
    inFlightDetailId = null
    inFlightDetailSilent = false
    selectedMonitorId.value = null
    selectedDetail.value = null
    loadingDetail.value = false
    checkingSingle.value = false
    searchQuery.value = ''
    statusFilter.value = 'all'
    reorderMode.value = false
  }

  return {
    searchQuery,
    statusFilter,
    reorderMode,
    selectedMonitorId,
    selectedDetail,
    loadingDetail,
    checkingSingle,
    collapsedGroups,
    canReorder,
    filteredMonitors,
    buildGroupedMonitors,
    groupKeyForMonitor,
    toggleGroup,
    isGroupExpanded,
    ensureMonitorGroupExpanded,
    loadDetail,
    syncAfterDashboard,
    selectMonitor,
    checkSingle,
    togglePause,
    pinMonitor,
    moveMonitor,
    dropMonitor,
    togglePinGroup,
    moveGroup,
    dropGroup,
    clone,
    clearHistory,
    remove,
    onSaved,
    abortDetailRequest,
    reset,
  }
})
