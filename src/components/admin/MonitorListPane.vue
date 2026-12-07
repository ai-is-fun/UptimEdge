<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronDown,
  ChevronRight,
  GripVertical,
  Pin,
  PinOff,
  Plus,
  RefreshCw,
  Search,
} from '@lucide/vue'
import { getUptimeColor } from '@shared/color'
import { normalizeGroupKey } from '@shared/sorting'
import { STATUS, type AdminMonitorOverviewItem, type MonitorRecord } from '@shared/types'
import { NButton, NCard, NEmpty, NInput, NSpin, NTag } from 'naive-ui'
import HeartbeatBar from '@/components/HeartbeatBar.vue'
import { useAdminFeedback } from '@/composables/useAdminFeedback'
import { useViewport } from '@/composables/useViewport'
import { useDashboardStore, useMonitorsStore, type MonitorGroupSection } from '@/stores'

const emit = defineEmits<{
  create: []
  select: [id: string]
  runAllChecks: []
}>()

const { t } = useI18n()
const toast = useAdminFeedback()
const dashboardStore = useDashboardStore()
const monitorsStore = useMonitorsStore()
const { isMdUp, isDesktop, allowHoverQuickActions } = useViewport()

const groupedMonitors = computed(() =>
  monitorsStore.buildGroupedMonitors(t('admin.monitors.ungrouped'))
)

const draggingGroupKey = ref<string | null>(null)
const dragOverGroupKey = ref<string | null>(null)
const draggingMonitorId = ref<string | null>(null)
const dragOverMonitorId = ref<string | null>(null)

function clearDragState() {
  draggingGroupKey.value = null
  dragOverGroupKey.value = null
  draggingMonitorId.value = null
  dragOverMonitorId.value = null
}

function onGroupDragStart(e: DragEvent, groupKey: string) {
  if (!monitorsStore.canReorder) {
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

function onGroupDragOver(e: DragEvent, group: MonitorGroupSection) {
  if (draggingGroupKey.value === null || draggingGroupKey.value === group.groupKey) return
  const pinnedSet = new Set(
    (dashboardStore.settings.pinnedGroups ?? []).map((k) => normalizeGroupKey(k))
  )
  if (pinnedSet.has(draggingGroupKey.value) !== group.pinned) return
  e.preventDefault()
  dragOverGroupKey.value = group.groupKey
  if (e.dataTransfer) e.dataTransfer.dropEffect = 'move'
}

function onGroupDragLeave(groupKey: string) {
  if (dragOverGroupKey.value === groupKey) dragOverGroupKey.value = null
}

async function onGroupDrop(e: DragEvent, group: MonitorGroupSection) {
  e.preventDefault()
  const src = draggingGroupKey.value
  clearDragState()
  if (src !== null) {
    const ok = await monitorsStore.dropGroup(src, group.groupKey)
    if (!ok) toast.error(t('admin.toast.orderSaveFailed'))
  }
}

function onMonitorDragStart(e: DragEvent, mon: AdminMonitorOverviewItem) {
  if (!monitorsStore.canReorder) {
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
  const src = dashboardStore.monitors.find((m) => m.id === draggingMonitorId.value)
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

async function onMonitorDrop(e: DragEvent, mon: AdminMonitorOverviewItem) {
  e.preventDefault()
  const srcId = draggingMonitorId.value
  clearDragState()
  if (srcId) {
    const ok = await monitorsStore.dropMonitor(srcId, mon.id)
    if (!ok) toast.error(t('admin.toast.orderSaveFailed'))
  }
}

async function handleTogglePinMonitor(mon: MonitorRecord) {
  const nextPinned = !mon.pinned
  try {
    await monitorsStore.pinMonitor(mon)
    toast.success(
      t(nextPinned ? 'admin.toast.pinnedMonitor' : 'admin.toast.unpinnedMonitor', {
        name: mon.name,
      })
    )
  } catch {
    toast.error(t('admin.toast.orderSaveFailed'))
  }
}

async function handleMoveMonitor(mon: AdminMonitorOverviewItem, delta: -1 | 1) {
  const ok = await monitorsStore.moveMonitor(mon, delta)
  if (!ok) toast.error(t('admin.toast.orderSaveFailed'))
}

async function handleTogglePinGroup(groupKey: string, label: string) {
  const { ok, isPinned } = await monitorsStore.togglePinGroup(groupKey)
  if (ok) {
    toast.success(
      t(isPinned ? 'admin.toast.unpinnedGroup' : 'admin.toast.pinnedGroup', { name: label })
    )
  } else {
    toast.error(t('admin.toast.orderSaveFailed'))
  }
}

async function handleMoveGroup(groupKey: string, delta: -1 | 1) {
  const ok = await monitorsStore.moveGroup(groupKey, delta)
  if (!ok) toast.error(t('admin.toast.orderSaveFailed'))
}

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
</script>

<template>
  <div data-testid="monitor-list-pane" class="flex min-w-0 flex-col gap-3 lg:col-span-4">
    <NCard size="small" :bordered="true">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <NButton type="primary" class="flex-1" @click="emit('create')">
          <template #icon><Plus class="h-4 w-4" /></template>
          {{ t('admin.newMonitor') }}
        </NButton>
        <NButton
          :type="monitorsStore.reorderMode ? 'primary' : 'default'"
          :secondary="!monitorsStore.reorderMode"
          data-testid="toggle-reorder-mode"
          :title="
            monitorsStore.reorderMode
              ? t('admin.monitors.doneReordering')
              : t('admin.monitors.reorder')
          "
          @click="monitorsStore.reorderMode = !monitorsStore.reorderMode"
        >
          <template #icon><ArrowUpDown class="h-4 w-4" /></template>
          <span class="whitespace-nowrap">{{
            monitorsStore.reorderMode
              ? t('admin.monitors.doneReordering')
              : t('admin.monitors.reorder')
          }}</span>
        </NButton>
        <NButton
          v-if="!isMdUp"
          secondary
          :loading="dashboardStore.runningAllChecks"
          :aria-label="t('admin.checkAllNow')"
          @click="emit('runAllChecks')"
        >
          <RefreshCw class="h-4 w-4" />
        </NButton>
      </div>

      <div class="tabular-nums mt-3 grid grid-cols-4 gap-1.5 text-center text-xs">
        <button
          v-for="f in [
            {
              id: 'all',
              n: dashboardStore.summaryCounts.total,
              label: t('admin.all'),
              on: 'bg-slate-900 text-white dark:bg-white dark:text-slate-900',
              off: 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-white/[0.06] dark:text-slate-300',
            },
            {
              id: 'up',
              n: dashboardStore.summaryCounts.up,
              label: t('admin.monitors.statusUp'),
              on: 'bg-emerald-600 text-white',
              off: 'bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-400',
            },
            {
              id: 'down',
              n: dashboardStore.summaryCounts.down,
              label: t('admin.monitors.statusDown'),
              on: 'bg-red-600 text-white',
              off: 'bg-red-500/10 text-red-700 hover:bg-red-500/20 dark:text-red-400',
            },
            {
              id: 'paused',
              n: dashboardStore.summaryCounts.paused,
              label: t('admin.monitors.statusPaused'),
              on: 'bg-slate-700 text-white',
              off: 'bg-slate-500/10 text-slate-600 hover:bg-slate-500/20 dark:text-slate-400',
            },
          ] as const"
          :key="f.id"
          type="button"
          class="cursor-pointer rounded-lg py-1.5 transition"
          :class="monitorsStore.statusFilter === f.id ? f.on : f.off"
          :data-filter="f.id"
          @click="monitorsStore.statusFilter = f.id"
        >
          <div class="font-bold">{{ f.n }}</div>
          <div class="truncate px-0.5 text-[10px] opacity-85">{{ f.label }}</div>
        </button>
      </div>

      <NInput
        v-model:value="monitorsStore.searchQuery"
        clearable
        class="mt-3"
        :placeholder="t('admin.searchMonitors')"
      >
        <template #prefix><Search class="h-4 w-4 text-slate-400" /></template>
      </NInput>

      <p
        v-if="monitorsStore.reorderMode && !monitorsStore.canReorder"
        class="mt-2 text-[11px] text-amber-600 dark:text-amber-400"
      >
        {{ t('admin.monitors.clearFiltersToReorder') }}
      </p>
    </NCard>

    <NCard size="small" :bordered="true" content-style="padding: 0">
      <div data-testid="monitor-list-scroll-container" class="lg:max-h-[68vh] lg:overflow-y-auto">
        <div
          v-if="dashboardStore.loading && dashboardStore.monitors.length === 0"
          class="p-6 text-center"
        >
          <NSpin size="small" />
          <div class="mt-2 text-xs text-slate-400">{{ t('admin.monitors.loading') }}</div>
        </div>
        <NEmpty
          v-else-if="monitorsStore.filteredMonitors.length === 0"
          :description="
            dashboardStore.monitors.length === 0
              ? t('admin.monitors.emptyTitle')
              : t('admin.monitors.noMatch')
          "
          class="py-8"
        />

        <div
          v-for="(group, groupIdx) in groupedMonitors"
          v-else
          :key="group.key"
          class="border-b border-slate-200/70 last:border-b-0 dark:border-white/10"
        >
          <div
            role="button"
            tabindex="0"
            :draggable="
              monitorsStore.canReorder && (monitorsStore.reorderMode || allowHoverQuickActions)
            "
            data-testid="monitor-group-header"
            :data-group-key="group.groupKey"
            class="group/hdr lg:sticky lg:top-0 z-10 flex w-full cursor-pointer items-center justify-between gap-2 bg-slate-50/95 px-3 py-2 text-left backdrop-blur-sm transition hover:bg-slate-100/90 dark:bg-[#151d2e]/95 dark:hover:bg-white/[0.06]"
            :class="[
              dragOverGroupKey === group.groupKey ? 'ring-2 ring-inset ring-emerald-500/60' : '',
              draggingGroupKey === group.groupKey ? 'opacity-60' : '',
            ]"
            @click="monitorsStore.toggleGroup(group.key)"
            @keydown.enter.self="monitorsStore.toggleGroup(group.key)"
            @keydown.space.self.prevent="monitorsStore.toggleGroup(group.key)"
            @dragstart="onGroupDragStart($event, group.groupKey)"
            @dragover="onGroupDragOver($event, group)"
            @dragleave="onGroupDragLeave(group.groupKey)"
            @drop="onGroupDrop($event, group)"
            @dragend="clearDragState"
          >
            <div class="flex min-w-0 items-center gap-1.5">
              <GripVertical
                v-if="monitorsStore.canReorder && monitorsStore.reorderMode"
                class="h-3.5 w-3.5 shrink-0 cursor-grab text-slate-400"
                :aria-label="t('admin.monitors.dragToReorder')"
              />
              <ChevronDown
                class="h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform duration-150"
                :class="{ '-rotate-90': !monitorsStore.isGroupExpanded(group.key) }"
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
                v-if="monitorsStore.reorderMode || allowHoverQuickActions"
                class="flex items-center gap-0.5 transition-opacity"
                :class="
                  monitorsStore.reorderMode
                    ? 'opacity-100 pointer-events-auto'
                    : 'pointer-events-none opacity-0 group-hover/hdr:pointer-events-auto group-hover/hdr:opacity-100 group-focus-within/hdr:pointer-events-auto group-focus-within/hdr:opacity-100'
                "
              >
                <button
                  type="button"
                  data-testid="group-pin-btn"
                  class="inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded transition hover:bg-slate-200/80 dark:hover:bg-white/15"
                  :class="
                    group.pinned
                      ? 'text-amber-500'
                      : 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                  "
                  :title="
                    group.pinned ? t('admin.monitors.unpinGroup') : t('admin.monitors.pinGroup')
                  "
                  :aria-label="
                    group.pinned ? t('admin.monitors.unpinGroup') : t('admin.monitors.pinGroup')
                  "
                  @click.stop="handleTogglePinGroup(group.groupKey, group.label)"
                >
                  <PinOff v-if="group.pinned" class="h-3 w-3" />
                  <Pin v-else class="h-3 w-3" />
                </button>
                <button
                  type="button"
                  data-testid="group-up-btn"
                  class="inline-flex h-5 w-5 items-center justify-center rounded text-slate-400 transition enabled:cursor-pointer enabled:hover:bg-slate-200/80 enabled:hover:text-slate-700 disabled:cursor-not-allowed disabled:opacity-30 dark:enabled:hover:bg-white/15 dark:enabled:hover:text-slate-200"
                  :disabled="
                    !monitorsStore.canReorder ||
                    groupIdx === 0 ||
                    groupedMonitors[groupIdx - 1].pinned !== group.pinned
                  "
                  :title="t('admin.monitors.moveGroupUp')"
                  :aria-label="t('admin.monitors.moveGroupUp')"
                  @click.stop="handleMoveGroup(group.groupKey, -1)"
                >
                  <ArrowUp class="h-3 w-3" />
                </button>
                <button
                  type="button"
                  data-testid="group-down-btn"
                  class="inline-flex h-5 w-5 items-center justify-center rounded text-slate-400 transition enabled:cursor-pointer enabled:hover:bg-slate-200/80 enabled:hover:text-slate-700 disabled:cursor-not-allowed disabled:opacity-30 dark:enabled:hover:bg-white/15 dark:enabled:hover:text-slate-200"
                  :disabled="
                    !monitorsStore.canReorder ||
                    groupIdx === groupedMonitors.length - 1 ||
                    groupedMonitors[groupIdx + 1].pinned !== group.pinned
                  "
                  :title="t('admin.monitors.moveGroupDown')"
                  :aria-label="t('admin.monitors.moveGroupDown')"
                  @click.stop="handleMoveGroup(group.groupKey, 1)"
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
              <span
                class="tabular-nums rounded-full bg-slate-200/75 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-white/10 dark:text-slate-300"
              >
                {{ group.items.length }}
              </span>
            </div>
          </div>

          <div
            v-show="monitorsStore.isGroupExpanded(group.key)"
            class="divide-y divide-slate-200/70 border-t border-slate-200/70 dark:divide-white/10 dark:border-white/10"
          >
            <div
              v-for="(mon, monIdx) in group.items"
              :key="mon.id"
              role="button"
              tabindex="0"
              :draggable="
                monitorsStore.canReorder && (monitorsStore.reorderMode || allowHoverQuickActions)
              "
              data-testid="monitor-list-item"
              :data-monitor-id="mon.id"
              class="group/mon flex w-full cursor-pointer flex-col gap-2 px-4 py-3 text-left transition"
              :class="[
                monitorsStore.selectedMonitorId === mon.id
                  ? 'bg-emerald-500/[0.08] dark:bg-emerald-500/[0.12]'
                  : 'hover:bg-slate-50 dark:hover:bg-white/[0.03]',
                dragOverMonitorId === mon.id ? 'ring-2 ring-inset ring-emerald-500/60' : '',
                draggingMonitorId === mon.id ? 'opacity-60' : '',
              ]"
              @click="emit('select', mon.id)"
              @keydown.enter.self="emit('select', mon.id)"
              @keydown.space.self.prevent="emit('select', mon.id)"
              @dragstart.stop="onMonitorDragStart($event, mon)"
              @dragover.stop="onMonitorDragOver($event, mon)"
              @dragleave.stop="onMonitorDragLeave(mon.id)"
              @drop.stop="onMonitorDrop($event, mon)"
              @dragend.stop="clearDragState"
            >
              <div class="flex items-center justify-between gap-2">
                <div class="flex min-w-0 items-center gap-2">
                  <GripVertical
                    v-if="monitorsStore.canReorder && monitorsStore.reorderMode"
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
                    v-if="monitorsStore.reorderMode || allowHoverQuickActions"
                    class="flex items-center gap-0.5 transition-opacity"
                    :class="
                      monitorsStore.reorderMode
                        ? 'opacity-100 pointer-events-auto'
                        : 'pointer-events-none opacity-0 group-hover/mon:pointer-events-auto group-hover/mon:opacity-100 group-focus-within/mon:pointer-events-auto group-focus-within/mon:opacity-100'
                    "
                  >
                    <button
                      type="button"
                      data-testid="monitor-pin-btn"
                      class="inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded transition hover:bg-slate-200/80 dark:hover:bg-white/15"
                      :class="
                        mon.pinned
                          ? 'text-amber-500'
                          : 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                      "
                      :title="mon.pinned ? t('admin.monitors.unpin') : t('admin.monitors.pin')"
                      :aria-label="mon.pinned ? t('admin.monitors.unpin') : t('admin.monitors.pin')"
                      @click.stop="handleTogglePinMonitor(mon)"
                    >
                      <PinOff v-if="mon.pinned" class="h-3 w-3" />
                      <Pin v-else class="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      data-testid="monitor-up-btn"
                      class="inline-flex h-5 w-5 items-center justify-center rounded text-slate-400 transition enabled:cursor-pointer enabled:hover:bg-slate-200/80 enabled:hover:text-slate-700 disabled:cursor-not-allowed disabled:opacity-30 dark:enabled:hover:bg-white/15 dark:enabled:hover:text-slate-200"
                      :disabled="
                        !monitorsStore.canReorder ||
                        monIdx === 0 ||
                        Boolean(group.items[monIdx - 1].pinned) !== Boolean(mon.pinned)
                      "
                      :title="t('admin.monitors.moveUp')"
                      :aria-label="t('admin.monitors.moveUp')"
                      @click.stop="handleMoveMonitor(mon, -1)"
                    >
                      <ArrowUp class="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      data-testid="monitor-down-btn"
                      class="inline-flex h-5 w-5 items-center justify-center rounded text-slate-400 transition enabled:cursor-pointer enabled:hover:bg-slate-200/80 enabled:hover:text-slate-700 disabled:cursor-not-allowed disabled:opacity-30 dark:enabled:hover:bg-white/15 dark:enabled:hover:text-slate-200"
                      :disabled="
                        !monitorsStore.canReorder ||
                        monIdx === group.items.length - 1 ||
                        Boolean(group.items[monIdx + 1].pinned) !== Boolean(mon.pinned)
                      "
                      :title="t('admin.monitors.moveDown')"
                      :aria-label="t('admin.monitors.moveDown')"
                      @click.stop="handleMoveMonitor(mon, 1)"
                    >
                      <ArrowDown class="h-3 w-3" />
                    </button>
                  </div>
                  <NTag size="tiny" :bordered="false" class="shrink-0 font-mono uppercase">
                    {{ mon.type }}
                  </NTag>
                  <ChevronRight
                    v-if="!isDesktop && !monitorsStore.reorderMode"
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
</template>
