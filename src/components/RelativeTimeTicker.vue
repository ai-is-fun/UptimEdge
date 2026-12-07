<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { formatDateTime } from '@/utils/time'

defineProps<{
  timestamp: number
}>()

const { t, locale } = useI18n()
const nowSec = ref(Math.floor(Date.now() / 1000))
let timer: ReturnType<typeof setInterval> | null = null

onMounted(() => {
  timer = setInterval(() => {
    nowSec.value = Math.floor(Date.now() / 1000)
  }, 1000)
})

onUnmounted(() => {
  if (timer) {
    clearInterval(timer)
    timer = null
  }
})
</script>

<template>
  <p class="tabular-nums mt-2.5 text-xs font-medium text-slate-400 dark:text-slate-500">
    {{
      t('status.lastUpdated', {
        date: formatDateTime(timestamp, locale),
        seconds: Math.max(0, nowSec - timestamp),
      })
    }}
  </p>
</template>
