<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { getStatusBarColor } from '@shared/color'
import { STATUS, type HeartbeatRecord } from '@shared/types'
import { codeToCountry } from '@/utils/iata'
import { formatDateTime } from '@/utils/time'

const props = withDefaults(
  defineProps<{
    heartbeats: HeartbeatRecord[]
    slots?: number
    compact?: boolean
  }>(),
  {
    slots: 50,
    compact: false,
  }
)

const { t, locale } = useI18n()
const hoveredIdx = ref<number | null>(null)

const paddedSlots = computed<(HeartbeatRecord | null)[]>(() => {
  const recent = props.heartbeats.slice(-props.slots)
  const missing = Math.max(0, props.slots - recent.length)
  return [...Array<null>(missing).fill(null), ...recent]
})

const hoveredItem = computed(() =>
  hoveredIdx.value !== null ? paddedSlots.value[hoveredIdx.value] ?? null : null
)

function statusLabel(st: number): string {
  if (st === STATUS.UP) return t('statusBadge.up')
  if (st === STATUS.DOWN) return t('statusBadge.down')
  if (st === STATUS.MAINTENANCE) return t('statusBadge.maintenance')
  return t('statusBadge.pending')
}
</script>

<template>
  <div class="relative select-none">
    <!-- Rich floating tooltip (full mode only) -->
    <div
      v-if="!compact && hoveredItem"
      class="pointer-events-none absolute -top-16 left-1/2 z-30 w-max max-w-[min(20rem,calc(100vw-2rem))] -translate-x-1/2 rounded-xl bg-slate-900 px-3 py-2 text-xs text-white shadow-xl dark:bg-slate-800 dark:ring-1 dark:ring-white/15"
    >
      <div class="flex items-center justify-between gap-3 font-semibold">
        <span>{{ statusLabel(hoveredItem.status) }}</span>
        <span class="tabular-nums text-emerald-300" v-if="hoveredItem.ping > 0">
          {{ hoveredItem.ping }}ms
        </span>
      </div>
      <div class="tabular-nums mt-0.5 text-[11px] text-slate-300">
        {{ formatDateTime(hoveredItem.checkedAt, locale) }}
        <span v-if="hoveredItem.location"> · {{ codeToCountry(hoveredItem.location) }}</span>
      </div>
      <div v-if="hoveredItem.msg" class="mt-0.5 truncate text-[11px] text-slate-400">
        {{ hoveredItem.msg }}
      </div>
    </div>

    <div
      class="flex items-stretch"
      :class="compact ? 'h-4 gap-[2px]' : 'h-7 gap-[1.5px] sm:gap-[3px]'"
    >
      <div
        v-for="(hb, idx) in paddedSlots"
        :key="idx"
        class="flex-1 rounded-full transition-transform duration-100"
        :class="[
          hb ? 'cursor-pointer hover:scale-y-115' : 'bg-slate-200/75 dark:bg-white/[0.07]',
        ]"
        :style="hb ? { backgroundColor: getStatusBarColor(hb.status) } : undefined"
        @mouseenter="!compact && hb ? (hoveredIdx = idx) : null"
        @mouseleave="hoveredIdx = null"
        @click.stop="!compact && hb ? (hoveredIdx = hoveredIdx === idx ? null : idx) : null"
      />
    </div>
  </div>
</template>
