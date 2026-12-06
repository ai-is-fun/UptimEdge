<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  Chart,
  LinearScale,
  PointElement,
  LineElement,
  LineController,
  Tooltip,
  Filler,
  type ChartConfiguration,
} from 'chart.js'
import type { HeartbeatRecord } from '@shared/types'
import { useTheme } from '@/composables/useTheme'
import { codeToCountry } from '@/utils/iata'
import { formatDateTime, formatShortTime } from '@/utils/time'

Chart.register(LinearScale, PointElement, LineElement, LineController, Tooltip, Filler)

const props = withDefaults(
  defineProps<{
    heartbeats: HeartbeatRecord[]
    heightClass?: string
  }>(),
  {
    heightClass: 'h-36',
  }
)

const { locale } = useI18n()
const { isDark } = useTheme()
const canvasRef = ref<HTMLCanvasElement | null>(null)
let chartInstance: Chart<'line', { x: number; y: number; loc: string; msg: string }[]> | null = null

function renderChart() {
  if (!canvasRef.value) return
  if (chartInstance) {
    chartInstance.destroy()
    chartInstance = null
  }

  const points = props.heartbeats
    .filter((hb) => hb.ping > 0)
    .map((hb) => ({
      x: hb.checkedAt * 1000,
      y: hb.ping,
      loc: hb.location,
      msg: hb.msg,
    }))

  if (points.length === 0) return

  const dark = isDark.value
  const currentLocale = locale.value
  const gridColor = dark ? 'rgba(148, 163, 184, 0.1)' : 'rgba(15, 23, 42, 0.06)'
  const tickColor = dark ? '#94a3b8' : '#64748b'
  const lineColor = dark ? '#34d399' : '#059669'
  const fillColor = dark ? 'rgba(52, 211, 153, 0.1)' : 'rgba(5, 150, 105, 0.08)'

  const config: ChartConfiguration<'line', { x: number; y: number; loc: string; msg: string }[]> = {
    type: 'line',
    data: {
      datasets: [
        {
          data: points,
          borderColor: lineColor,
          backgroundColor: fillColor,
          fill: true,
          borderWidth: 2,
          pointRadius: points.length <= 3 ? 3 : 0,
          pointHoverRadius: 4,
          pointHoverBackgroundColor: lineColor,
          cubicInterpolationMode: 'monotone',
          tension: 0.3,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      interaction: { mode: 'nearest', axis: 'x', intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: dark ? '#1e293b' : '#0f172a',
          titleColor: '#f8fafc',
          bodyColor: '#e2e8f0',
          padding: 10,
          cornerRadius: 8,
          displayColors: false,
          callbacks: {
            title: (items) => {
              const raw = items[0]?.raw as { x: number } | undefined
              return raw ? formatDateTime(Math.floor(raw.x / 1000), currentLocale) : ''
            },
            label: (item) => {
              const raw = item.raw as { y: number; loc: string }
              return `${raw.y} ms${raw.loc ? ' · ' + codeToCountry(raw.loc) : ''}`
            },
          },
        },
      },
      scales: {
        x: {
          type: 'linear',
          grid: { display: false },
          border: { display: false },
          ticks: {
            color: tickColor,
            maxTicksLimit: 6,
            maxRotation: 0,
            font: { size: 11 },
            callback: (val) => formatShortTime(Number(val), currentLocale),
          },
        },
        y: {
          beginAtZero: true,
          grid: { color: gridColor },
          border: { display: false },
          ticks: {
            color: tickColor,
            maxTicksLimit: 4,
            font: { size: 11 },
            callback: (val) => `${val}ms`,
          },
        },
      },
    },
  }

  chartInstance = new Chart(canvasRef.value, config)
}

onMounted(renderChart)
watch(() => [props.heartbeats, isDark.value, locale.value], renderChart, { deep: false })
onUnmounted(() => {
  chartInstance?.destroy()
})
</script>

<template>
  <div class="w-full" :class="heightClass">
    <canvas ref="canvasRef" />
  </div>
</template>
