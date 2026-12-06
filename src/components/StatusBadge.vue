<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { STATUS, type MonitorStatusCode } from '@shared/types'

const props = withDefaults(
  defineProps<{
    status: MonitorStatusCode
    active?: boolean
    size?: 'sm' | 'md'
  }>(),
  {
    active: true,
    size: 'md',
  }
)

const { t } = useI18n()

const meta = computed(() => {
  if (!props.active) {
    return {
      label: t('statusBadge.paused'),
      dot: 'bg-slate-400',
      pill: 'bg-slate-500/12 text-slate-600 dark:text-slate-300',
    }
  }
  switch (props.status) {
    case STATUS.UP:
      return {
        label: t('statusBadge.up'),
        dot: 'bg-emerald-500',
        pill: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400',
      }
    case STATUS.DOWN:
      return {
        label: t('statusBadge.down'),
        dot: 'bg-red-500',
        pill: 'bg-red-500/12 text-red-700 dark:text-red-400',
      }
    case STATUS.MAINTENANCE:
      return {
        label: t('statusBadge.maintenance'),
        dot: 'bg-sky-500',
        pill: 'bg-sky-500/12 text-sky-700 dark:text-sky-400',
      }
    default:
      return {
        label: t('statusBadge.pending'),
        dot: 'bg-amber-500',
        pill: 'bg-amber-500/12 text-amber-700 dark:text-amber-400',
      }
  }
})
</script>

<template>
  <span
    class="inline-flex shrink-0 items-center gap-1.5 rounded-full font-medium"
    :class="[
      meta.pill,
      size === 'sm' ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-xs',
    ]"
  >
    <span class="h-1.5 w-1.5 rounded-full" :class="meta.dot" />
    <span>{{ meta.label }}</span>
  </span>
</template>
