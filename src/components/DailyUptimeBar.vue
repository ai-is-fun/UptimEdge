<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { getUptimeColor } from '@shared/color'
import type { DailyStatRecord } from '@shared/types'

const props = withDefaults(
  defineProps<{
    dailyStats: DailyStatRecord[]
    days?: number
  }>(),
  {
    days: 90,
  }
)

const { t } = useI18n()
const hoveredIdx = ref<number | null>(null)

type DaySlot = {
  day: string
  total: number
  up: number
  down: number
  uptime: number | null
  avgPing: number | null
  color: string
}

const slots = computed<DaySlot[]>(() => {
  const byDay = new Map(props.dailyStats.map((d) => [d.day, d]))
  const out: DaySlot[] = []
  const now = new Date()

  for (let i = props.days - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - i))
    const key = d.toISOString().slice(0, 10)
    const row = byDay.get(key)

    if (!row || row.totalChecks === 0) {
      out.push({
        day: key,
        total: 0,
        up: 0,
        down: 0,
        uptime: null,
        avgPing: null,
        color: '',
      })
    } else {
      const uptime = Number(((row.upChecks / row.totalChecks) * 100).toFixed(2))
      const avgPing = row.pingCount > 0 ? Math.round(row.pingSum / row.pingCount) : null
      out.push({
        day: key,
        total: row.totalChecks,
        up: row.upChecks,
        down: row.downChecks,
        uptime,
        avgPing,
        color: getUptimeColor(uptime, false),
      })
    }
  }
  return out
})

const hovered = computed(() =>
  hoveredIdx.value !== null ? (slots.value[hoveredIdx.value] ?? null) : null
)
</script>

<template>
  <div class="relative select-none">
    <div
      v-if="hovered"
      class="pointer-events-none absolute -top-14 left-1/2 z-30 w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 rounded-xl bg-slate-900 px-3 py-1.5 text-xs text-white shadow-xl dark:bg-slate-800 dark:ring-1 dark:ring-white/15"
    >
      <div class="tabular-nums font-semibold">
        {{ hovered.day }}
        <span v-if="hovered.uptime !== null" class="ml-1.5 text-emerald-300">
          {{ hovered.uptime }}%
        </span>
        <span v-else class="ml-1.5 text-slate-400">{{ t('status.noData') }}</span>
      </div>
      <div v-if="hovered.total > 0" class="tabular-nums text-[11px] text-slate-300">
        {{ t('status.daySummary', { up: hovered.up, down: hovered.down }) }}
        <span v-if="hovered.avgPing !== null">
          · {{ t('status.dayAvgPing', { ping: hovered.avgPing }) }}</span
        >
      </div>
    </div>

    <div class="flex h-5 items-stretch gap-[1px] sm:gap-[2px]">
      <div
        v-for="(slot, idx) in slots"
        :key="slot.day"
        class="flex-1 cursor-pointer rounded-[2px] transition-transform duration-100 hover:scale-y-115"
        :class="slot.total === 0 ? 'bg-slate-200/75 dark:bg-white/[0.07]' : ''"
        :style="slot.total > 0 ? { backgroundColor: slot.color } : undefined"
        @mouseenter="hoveredIdx = idx"
        @mouseleave="hoveredIdx = null"
        @click.stop="hoveredIdx = hoveredIdx === idx ? null : idx"
      />
    </div>

    <div
      class="mt-1 flex items-center justify-between text-[11px] text-slate-400 dark:text-slate-500"
    >
      <span>{{ t('status.daysAgo', { days }) }}</span>
      <span>{{ t('status.today') }}</span>
    </div>
  </div>
</template>
