<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { AlertTriangle, CalendarClock } from '@lucide/vue'
import { NAlert, NTag } from 'naive-ui'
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

const alertType = computed<'default' | 'info' | 'success' | 'warning' | 'error'>(() => {
  if (props.upcoming) return 'default'
  switch (props.maintenance.color) {
    case 'blue':
      return 'info'
    case 'red':
      return 'error'
    case 'emerald':
      return 'success'
    case 'slate':
      return 'default'
    default:
      return 'warning'
  }
})

const affectedLabels = computed(() =>
  props.maintenance.monitorIds.map((id) => props.monitorNameMap?.[id] || id)
)
</script>

<template>
  <NAlert :type="alertType" :bordered="true">
    <template #icon>
      <CalendarClock v-if="upcoming" class="h-4 w-4" />
      <AlertTriangle v-else class="h-4 w-4" />
    </template>

    <template #header>
      <div class="flex flex-col justify-between gap-1.5 sm:flex-row sm:items-start">
        <span class="min-w-0 break-words font-semibold">
          {{ upcoming ? t('maintenance.upcomingPrefix') : '' }}{{ maintenance.title }}
        </span>
        <div class="tabular-nums shrink-0 text-xs font-normal opacity-80 sm:text-right">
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
    </template>

    <p class="whitespace-pre-line break-words text-sm leading-relaxed">
      {{ maintenance.body }}
    </p>

    <div
      v-if="affectedLabels.length > 0"
      class="mt-2.5 flex flex-wrap items-center gap-1.5 text-xs"
    >
      <span class="font-semibold opacity-80">{{ t('maintenance.affectedComponents') }}:</span>
      <NTag v-for="label in affectedLabels" :key="label" size="small" :bordered="false">
        {{ label }}
      </NTag>
    </div>
  </NAlert>
</template>
