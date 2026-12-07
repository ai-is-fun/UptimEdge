<script setup lang="ts">
import { computed, defineAsyncComponent, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { ExternalLink, Info, BarChart3, ChevronDown } from '@lucide/vue'
import { NButton, NTag, NTooltip } from 'naive-ui'
import { getUptimeColor } from '@shared/color'
import type { PublicMonitorInfo } from '@shared/types'
import { codeToCountry } from '@/utils/pop'
import { sanitizeSafeUrl } from '@/utils/sanitize'
import StatusBadge from './StatusBadge.vue'
import HeartbeatBar from './HeartbeatBar.vue'
import DailyUptimeBar from './DailyUptimeBar.vue'

const LatencyChart = defineAsyncComponent(() => import('./LatencyChart.vue'))

const props = defineProps<{
  monitor: PublicMonitorInfo
}>()

const { t } = useI18n()
const expandedDetails = ref(false)
const safeMonitorUrl = computed(() => sanitizeSafeUrl(props.monitor.url))
</script>

<template>
  <div class="py-4 first:pt-1 last:pb-1">
    <!-- Top row -->
    <div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
      <div class="flex min-w-[min(100%,14rem)] flex-1 items-center gap-2 sm:min-w-0">
        <StatusBadge :status="monitor.currentStatus" size="sm" />

        <a
          v-if="safeMonitorUrl"
          :href="safeMonitorUrl"
          target="_blank"
          rel="noopener noreferrer"
          class="inline-flex min-w-0 items-center gap-1 font-semibold text-slate-900 transition hover:text-emerald-600 dark:text-slate-100 dark:hover:text-emerald-400"
        >
          <span class="truncate">{{ monitor.name }}</span>
          <ExternalLink class="h-3.5 w-3.5 shrink-0 opacity-55" />
        </a>
        <span v-else class="truncate font-semibold text-slate-900 dark:text-slate-100">
          {{ monitor.name }}
        </span>

        <NTag size="tiny" :bordered="false" class="font-mono uppercase" style="flex-shrink: 0">
          {{ monitor.type }}
        </NTag>

        <NTooltip v-if="monitor.description" trigger="hover">
          <template #trigger>
            <span
              class="inline-flex shrink-0 cursor-help text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
            >
              <Info class="h-3.5 w-3.5" />
            </span>
          </template>
          {{ monitor.description }}
        </NTooltip>
      </div>

      <div class="tabular-nums ml-auto flex shrink-0 items-center gap-2 text-xs sm:gap-3">
        <span
          v-if="monitor.latestPing !== null && monitor.latestPing > 0"
          class="hidden sm:inline-flex"
          :title="monitor.latestLocation ? codeToCountry(monitor.latestLocation) : ''"
        >
          <NTag size="small" :bordered="false" class="tabular-nums font-medium">
            {{ monitor.latestPing }}ms<template v-if="monitor.latestLocation">
              · {{ monitor.latestLocation }}</template
            >
          </NTag>
        </span>

        <span
          v-if="monitor.uptime24h !== null"
          class="font-semibold"
          :style="{ color: getUptimeColor(monitor.uptime24h, true) }"
          :title="`${t('status.uptime24h')}: ${monitor.uptime24h}%`"
        >
          {{ monitor.uptime24h }}%
          <span class="font-normal text-slate-400">{{ t('status.uptime24h') }}</span>
        </span>

        <span
          v-if="monitor.uptime30d !== null"
          class="hidden font-semibold sm:inline"
          :style="{ color: getUptimeColor(monitor.uptime30d, true) }"
        >
          {{ monitor.uptime30d }}%
          <span class="font-normal text-slate-400">{{ t('status.uptime30d') }}</span>
        </span>

        <NButton
          v-if="
            !monitor.hideLatencyChart &&
            (monitor.heartbeats.length > 0 || monitor.dailyStats.length > 0)
          "
          quaternary
          size="tiny"
          style="padding: 0 6px"
          :aria-label="expandedDetails ? t('status.collapseDetails') : t('status.expandDetails')"
          :title="expandedDetails ? t('status.collapseDetails') : t('status.expandDetails')"
          @click="expandedDetails = !expandedDetails"
        >
          <span class="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400">
            <BarChart3 class="h-3.5 w-3.5" />
            <ChevronDown
              class="h-3.5 w-3.5 transition-transform duration-150"
              :class="{ 'rotate-180': expandedDetails }"
            />
          </span>
        </NButton>
      </div>
    </div>

    <!-- Real-time Heartbeat Bar -->
    <div class="mt-3">
      <div
        v-if="monitor.heartbeats.length === 0"
        class="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-400 dark:bg-white/[0.03]"
      >
        {{ t('status.noHeartbeats') }}
      </div>
      <HeartbeatBar v-else :heartbeats="monitor.heartbeats" :slots="50" />
    </div>

    <!-- Expandable Latency Chart & 90-day Uptime History -->
    <div
      v-if="expandedDetails && !monitor.hideLatencyChart"
      class="mt-3 space-y-4 rounded-xl bg-slate-50/70 p-3 sm:mt-4 sm:p-4 dark:bg-white/[0.025]"
    >
      <div v-if="monitor.heartbeats.some((h) => h.ping > 0)">
        <div
          class="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400"
        >
          <span class="font-medium">{{ t('status.responseTimes') }}</span>
          <span v-if="monitor.avgPing24h !== null" class="tabular-nums">
            {{ t('status.avgPing') }}: {{ monitor.avgPing24h }}ms
          </span>
        </div>
        <LatencyChart :heartbeats="monitor.heartbeats" height-class="h-32" />
      </div>

      <div v-if="monitor.dailyStats.length > 0">
        <div
          class="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400"
        >
          <span class="font-medium">{{ t('status.dailyUptime90d') }}</span>
          <span
            v-if="monitor.uptime90d !== null"
            class="tabular-nums font-semibold"
            :style="{ color: getUptimeColor(monitor.uptime90d, true) }"
          >
            {{ monitor.uptime90d }}%
          </span>
        </div>
        <DailyUptimeBar :daily-stats="monitor.dailyStats" :days="90" />
      </div>
    </div>
  </div>
</template>
