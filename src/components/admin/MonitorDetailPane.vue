<script setup lang="ts">
import { computed, h } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  Activity,
  Copy,
  CopyPlus,
  MoreHorizontal,
  Pause,
  Pencil,
  Pin,
  PinOff,
  Play,
  Plus,
  RotateCcw,
  Trash2,
} from '@lucide/vue'
import {
  NButton,
  NCard,
  NDataTable,
  NDropdown,
  NEmpty,
  NInput,
  NSpin,
  NStatistic,
  NTag,
  type DataTableColumns,
  type DropdownOption,
} from 'naive-ui'
import { getUptimeColor } from '@shared/color'
import type { AdminMonitorDetailResponse, MonitorRecord, NotificationChannel } from '@shared/types'
import { formatDateTime, formatDuration } from '@/utils/time'
import { codeToCountry } from '@/utils/pop'
import StatusBadge from '@/components/StatusBadge.vue'
import HeartbeatBar from '@/components/HeartbeatBar.vue'
import DailyUptimeBar from '@/components/DailyUptimeBar.vue'
import LatencyChart from '@/components/LatencyChart.vue'

const props = withDefaults(
  defineProps<{
    detail: AdminMonitorDetailResponse | null
    loading: boolean
    checkingSingle: boolean
    selectedMonitorId: string | null
    channels?: NotificationChannel[]
    defaultNotificationChannelIds?: string[]
    inDrawer?: boolean
  }>(),
  {
    channels: () => [],
    defaultNotificationChannelIds: () => [],
    inDrawer: false,
  }
)

const emit = defineEmits<{
  create: []
  check: [id: string]
  'toggle-pause': [monitor: MonitorRecord]
  'toggle-pin': [monitor: MonitorRecord]
  edit: [monitor: MonitorRecord]
  clone: [id: string]
  'clear-history': [monitor: MonitorRecord]
  delete: [monitor: MonitorRecord]
  copy: [text: string]
}>()

const { t, locale } = useI18n()

const fmtInterval = (sec: number) => formatDuration(sec, locale.value)
const pct = (v: number | null) => (v !== null ? `${v}%` : '—')

const notificationSummary = computed(() => {
  const mon = props.detail?.monitor
  if (!mon) return ''
  if (mon.notificationDisabled) {
    return t('admin.monitors.notifyDisabled')
  }
  const channelMap = new Map(props.channels.map((c) => [c.id, c]))
  if (mon.notificationChannelIds.length > 0) {
    const names = mon.notificationChannelIds.map((id) => channelMap.get(id)?.name || id).join(', ')
    return t('admin.monitors.notifyCustom', { channels: names })
  }
  if (props.defaultNotificationChannelIds.length > 0) {
    const names = props.defaultNotificationChannelIds
      .map((id) => channelMap.get(id)?.name || id)
      .join(', ')
    return t('admin.monitors.notifyGlobalDefault', { channels: names })
  }
  return t('admin.monitors.notifyUnconfigured')
})

const selectedPushUrl = computed(() => {
  const mon = props.detail?.monitor
  if (!mon || mon.type !== 'push' || !mon.pushToken) return ''
  return `${window.location.origin}/api/push/${mon.pushToken}?status=up&msg=OK&ping=`
})

function getBadgeMarkdown(monitorId: string): string {
  const origin = window.location.origin
  const endpoint = encodeURIComponent(`${origin}/api/badge?id=${monitorId}`)
  return `![Status](https://img.shields.io/endpoint?url=${endpoint})`
}

const eventColumns = computed<
  DataTableColumns<AdminMonitorDetailResponse['importantEvents'][number]>
>(() => [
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
  {
    title: t('admin.monitors.eventsLocation'),
    key: 'location',
    width: 110,
    render: (ev) => ev.location || '—',
  },
  { title: t('admin.monitors.eventsMessage'), key: 'msg', ellipsis: { tooltip: true } },
])

const moreActionOptions = computed<DropdownOption[]>(() => {
  const mon = props.detail?.monitor
  if (!mon) return []
  return [
    {
      key: 'toggle-pause',
      label: mon.active ? t('admin.pause') : t('admin.resume'),
      icon: () => h(mon.active ? Pause : Play, { class: 'h-3.5 w-3.5' }),
    },
    {
      key: 'toggle-pin',
      label: mon.pinned ? t('admin.monitors.unpin') : t('admin.monitors.pin'),
      icon: () => h(mon.pinned ? PinOff : Pin, { class: 'h-3.5 w-3.5' }),
    },
    {
      key: 'clone',
      label: t('admin.clone'),
      icon: () => h(CopyPlus, { class: 'h-3.5 w-3.5' }),
    },
    {
      type: 'divider',
      key: 'divider-danger',
    },
    {
      key: 'clear-history',
      label: t('admin.clearHistory'),
      icon: () => h(RotateCcw, { class: 'h-3.5 w-3.5' }),
    },
    {
      key: 'delete',
      label: t('admin.delete'),
      icon: () => h(Trash2, { class: 'h-3.5 w-3.5 text-red-500' }),
      props: { style: 'color: #ef4444' },
    },
  ]
})

function onMoreAction(key: string) {
  const mon = props.detail?.monitor
  if (!mon) return
  if (key === 'toggle-pause') emit('toggle-pause', mon)
  else if (key === 'toggle-pin') emit('toggle-pin', mon)
  else if (key === 'clone') emit('clone', mon.id)
  else if (key === 'clear-history') emit('clear-history', mon)
  else if (key === 'delete') emit('delete', mon)
}
</script>

<template>
  <NCard
    v-if="!detail && !loading"
    :bordered="true"
    :class="inDrawer ? undefined : 'min-h-[420px]'"
    content-style="display:flex;align-items:center;justify-content:center"
  >
    <NEmpty :description="t('admin.selectMonitorPrompt')">
      <template #icon><Activity class="h-10 w-10" /></template>
      <template #extra>
        <NButton type="primary" @click="emit('create')">
          <template #icon><Plus class="h-4 w-4" /></template>
          {{ t('admin.newMonitor') }}
        </NButton>
      </template>
    </NEmpty>
  </NCard>

  <div v-else-if="loading && !detail" class="flex h-96 items-center justify-center">
    <NSpin size="large" />
  </div>

  <NSpin v-else-if="detail" :show="loading && detail.monitor.id !== selectedMonitorId">
    <div class="space-y-4">
      <NCard :bordered="true">
        <div class="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
          <div class="min-w-0">
            <div class="flex flex-wrap items-center gap-2.5">
              <h2 class="min-w-0 break-words text-lg font-bold sm:text-xl">
                {{ detail.monitor.name }}
              </h2>
              <StatusBadge :status="detail.monitor.currentStatus" :active="detail.monitor.active" />
              <NTag size="small" :bordered="false" class="font-mono uppercase">{{
                detail.monitor.type
              }}</NTag>
            </div>
            <div
              class="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400"
            >
              <span v-if="detail.monitor.target" class="break-all font-mono">{{
                detail.monitor.target
              }}</span>
              <span>{{
                t('admin.monitors.intervalLabel', {
                  interval: fmtInterval(detail.monitor.intervalSec),
                })
              }}</span>
              <span>{{
                t('admin.monitors.retriesLabel', { count: detail.monitor.maxRetries })
              }}</span>
              <span v-if="detail.monitor.groupName">{{
                t('admin.monitors.groupLabel', { group: detail.monitor.groupName })
              }}</span>
              <span>{{ notificationSummary }}</span>
            </div>
          </div>

          <div class="flex shrink-0 items-center gap-1.5">
            <NButton
              v-if="detail.monitor.type !== 'push'"
              type="primary"
              size="small"
              :loading="checkingSingle"
              data-testid="detail-check-btn"
              @click="emit('check', detail.monitor.id)"
            >
              <template #icon><Play class="h-3.5 w-3.5" /></template>
              {{ t('admin.checkNow') }}
            </NButton>
            <NButton
              size="small"
              secondary
              data-testid="detail-edit-btn"
              @click="emit('edit', detail.monitor)"
            >
              <template #icon><Pencil class="h-3.5 w-3.5" /></template>
              {{ t('admin.edit') }}
            </NButton>
            <NDropdown
              trigger="click"
              placement="bottom-end"
              :options="moreActionOptions"
              @select="onMoreAction"
            >
              <NButton
                size="small"
                secondary
                data-testid="detail-more-actions-btn"
                :aria-label="t('admin.monitors.moreActions')"
                :title="t('admin.monitors.moreActions')"
              >
                <template #icon><MoreHorizontal class="h-4 w-4" /></template>
              </NButton>
            </NDropdown>
          </div>
        </div>

        <div
          v-if="detail.monitor.type === 'push' && selectedPushUrl"
          class="mt-4 rounded-xl bg-slate-50 p-3.5 dark:bg-white/[0.04]"
        >
          <div class="text-xs font-medium text-slate-600 dark:text-slate-300">
            {{ t('admin.pushUrlHint') }}
          </div>
          <div class="mt-2 flex items-center gap-2">
            <NInput :value="selectedPushUrl" readonly size="small" />
            <NButton
              size="small"
              secondary
              :aria-label="t('common.copy')"
              @click="emit('copy', selectedPushUrl)"
            >
              <Copy class="h-3.5 w-3.5" />
            </NButton>
          </div>
        </div>

        <div
          class="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/70 pt-3 text-xs text-slate-500 dark:border-white/10 dark:text-slate-400"
        >
          <span
            >ID: <code class="break-all font-mono">{{ detail.monitor.id }}</code></span
          >
          <NButton
            text
            type="primary"
            size="tiny"
            @click="emit('copy', getBadgeMarkdown(detail.monitor.id))"
          >
            <Copy class="mr-1 h-3 w-3" />
            {{ t('admin.monitors.copyBadge') }}
          </NButton>
        </div>
      </NCard>

      <!-- KPI cards -->
      <div class="tabular-nums grid grid-cols-2 gap-3 sm:grid-cols-4">
        <NCard size="small" :bordered="true">
          <NStatistic
            :label="t('status.currentPing')"
            :value="detail.latestPing !== null ? `${detail.latestPing} ms` : '—'"
          />
          <div v-if="detail.latestLocation" class="mt-0.5 truncate text-[11px] text-slate-400">
            {{ codeToCountry(detail.latestLocation) }}
          </div>
        </NCard>
        <NCard size="small" :bordered="true">
          <NStatistic
            :label="t('status.avgPing')"
            :value="detail.avgPing24h !== null ? `${detail.avgPing24h} ms` : '—'"
          />
          <div class="mt-0.5 text-[11px] text-slate-400">{{ t('admin.monitors.last24h') }}</div>
        </NCard>
        <NCard size="small" :bordered="true">
          <NStatistic :label="t('admin.monitors.uptime24h')">
            <span :style="{ color: getUptimeColor(detail.uptime24h, true) }">{{
              pct(detail.uptime24h)
            }}</span>
          </NStatistic>
          <div class="mt-0.5 text-[11px] text-slate-400">
            {{ t('admin.monitors.uptime7d', { value: pct(detail.uptime7d) }) }}
          </div>
        </NCard>
        <NCard size="small" :bordered="true">
          <NStatistic :label="t('admin.monitors.uptime30d90d')">
            <span :style="{ color: getUptimeColor(detail.uptime30d, true) }">{{
              pct(detail.uptime30d)
            }}</span>
          </NStatistic>
          <div class="mt-0.5 text-[11px] text-slate-400">
            {{ t('admin.monitors.uptime90d', { value: pct(detail.uptime90d) }) }}
          </div>
        </NCard>
      </div>

      <NCard size="small" :bordered="true">
        <div class="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span class="font-semibold">{{
            t('admin.monitors.recentHeartbeatsLast', { count: 60 })
          }}</span>
          <span class="tabular-nums text-slate-400">{{
            t('admin.monitors.everyInterval', { interval: fmtInterval(detail.monitor.intervalSec) })
          }}</span>
        </div>
        <HeartbeatBar :heartbeats="detail.heartbeats" :slots="60" />
      </NCard>

      <NCard size="small" :bordered="true">
        <div class="space-y-5">
          <div>
            <div class="mb-2 text-xs font-semibold">{{ t('status.responseTimes') }}</div>
            <div
              v-if="!detail.heartbeats.some((h) => h.ping > 0)"
              class="py-8 text-center text-xs text-slate-400"
            >
              {{ t('status.noHeartbeats') }}
            </div>
            <LatencyChart v-else :heartbeats="detail.heartbeats" height-class="h-44" />
          </div>
          <div class="border-t border-slate-200/70 pt-4 dark:border-white/10">
            <div class="mb-2 text-xs font-semibold">{{ t('status.dailyUptime90d') }}</div>
            <DailyUptimeBar :daily-stats="detail.dailyStats" :days="90" />
          </div>
        </div>
      </NCard>

      <NCard
        size="small"
        :bordered="true"
        :title="t('admin.recentEvents')"
        content-style="padding: 0"
      >
        <NEmpty
          v-if="detail.importantEvents.length === 0"
          :description="t('admin.noEvents')"
          class="py-6"
        />
        <NDataTable
          v-else
          size="small"
          :columns="eventColumns"
          :data="detail.importantEvents"
          :row-key="(row: { id: number | string }) => row.id"
          :scroll-x="640"
          :bordered="false"
        />
      </NCard>
    </div>
  </NSpin>
</template>
