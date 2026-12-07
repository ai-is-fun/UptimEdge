<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { NTag } from 'naive-ui'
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

const meta = computed<{
  label: string
  dot: string
  tagType: 'default' | 'success' | 'error' | 'info' | 'warning'
}>(() => {
  if (!props.active) {
    return {
      label: t('statusBadge.paused'),
      dot: 'bg-slate-400',
      tagType: 'default',
    }
  }
  switch (props.status) {
    case STATUS.UP:
      return {
        label: t('statusBadge.up'),
        dot: 'bg-emerald-500',
        tagType: 'success',
      }
    case STATUS.DOWN:
      return {
        label: t('statusBadge.down'),
        dot: 'bg-red-500',
        tagType: 'error',
      }
    case STATUS.MAINTENANCE:
      return {
        label: t('statusBadge.maintenance'),
        dot: 'bg-sky-500',
        tagType: 'info',
      }
    default:
      return {
        label: t('statusBadge.pending'),
        dot: 'bg-amber-500',
        tagType: 'warning',
      }
  }
})
</script>

<template>
  <NTag
    round
    :bordered="false"
    :size="size === 'sm' ? 'small' : 'medium'"
    :type="meta.tagType"
    style="flex-shrink: 0"
  >
    <span class="inline-flex items-center gap-1.5 font-medium">
      <span class="h-1.5 w-1.5 rounded-full" :class="meta.dot" />
      <span>{{ meta.label }}</span>
    </span>
  </NTag>
</template>
