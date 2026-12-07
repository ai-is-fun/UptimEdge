<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { AlertTriangle, CalendarClock } from '@lucide/vue'
import type { MaintenanceRecord } from '@shared/types'
import { formatDateTime } from '@/utils/time'

const props = withDefaults(
  defineProps<{
    maintenance: MaintenanceRecord
    monitorNameMap?: Record<string, string>
    upcoming?: boolean
  }>(),
  {
    upcoming: false,
  }
)

const { t, locale } = useI18n()

const colorClasses = computed(() => {
  if (props.upcoming) {
    return 'border-slate-200/90 bg-slate-100/75 text-slate-900 dark:border-white/12 dark:bg-white/[0.04] dark:text-slate-100'
  }
  switch (props.maintenance.color) {
    case 'blue':
      return 'border-sky-200/90 bg-sky-50/80 text-sky-950 dark:border-sky-500/30 dark:bg-sky-950/35 dark:text-sky-100'
    case 'red':
      return 'border-red-200/90 bg-red-50/80 text-red-950 dark:border-red-500/30 dark:bg-red-950/35 dark:text-red-100'
    case 'emerald':
      return 'border-emerald-200/90 bg-emerald-50/80 text-emerald-950 dark:border-emerald-500/30 dark:bg-emerald-950/35 dark:text-emerald-100'
    case 'slate':
      return 'border-slate-200/90 bg-slate-100/75 text-slate-900 dark:border-white/12 dark:bg-white/[0.04] dark:text-slate-100'
    default:
      return 'border-amber-200/90 bg-amber-50/80 text-amber-950 dark:border-amber-500/30 dark:bg-amber-950/35 dark:text-amber-100'
  }
})

const affectedLabels = computed(() =>
  props.maintenance.monitorIds.map((id) => props.monitorNameMap?.[id] || id)
)
</script>

<template>
  <div class="rounded-xl border px-3.5 py-3 text-sm sm:px-4 sm:py-3.5" :class="colorClasses">
    <div class="flex flex-col justify-between gap-2 sm:flex-row sm:items-start">
      <div class="flex min-w-0 items-start gap-2.5">
        <CalendarClock v-if="upcoming" class="mt-0.5 h-4 w-4 shrink-0 opacity-80" />
        <AlertTriangle v-else class="mt-0.5 h-4 w-4 shrink-0 opacity-80" />
        <h3 class="min-w-0 break-words font-semibold">
          {{ upcoming ? t('maintenance.upcomingPrefix') : '' }}{{ maintenance.title }}
        </h3>
      </div>

      <div class="tabular-nums shrink-0 text-xs opacity-80 sm:text-right">
        <div>
          <span class="font-medium">
            {{ upcoming ? t('maintenance.scheduledFor') : t('maintenance.from') }}:
          </span>
          {{ formatDateTime(maintenance.startAt, locale) }}
        </div>
        <div>
          <span class="font-medium">
            {{ upcoming ? t('maintenance.expectedEnd') : t('maintenance.to') }}:
          </span>
          {{
            maintenance.endAt
              ? formatDateTime(maintenance.endAt, locale)
              : t('maintenance.untilFurtherNotice')
          }}
        </div>
      </div>
    </div>

    <p class="mt-2 whitespace-pre-line break-words leading-relaxed opacity-90">
      {{ maintenance.body }}
    </p>

    <div v-if="affectedLabels.length > 0" class="mt-3 flex flex-wrap items-center gap-1.5 text-xs">
      <span class="font-semibold opacity-80">{{ t('maintenance.affectedComponents') }}:</span>
      <span
        v-for="label in affectedLabels"
        :key="label"
        class="rounded-md bg-black/5 px-2 py-0.5 font-medium dark:bg-white/10"
      >
        {{ label }}
      </span>
    </div>
  </div>
</template>
