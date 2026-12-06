<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { NAutoComplete } from 'naive-ui'
import { ChevronDown } from '@lucide/vue'
import { useI18n } from 'vue-i18n'
import {
  MAX_INTERVAL_SEC,
  MIN_INTERVAL_SEC,
  MONITOR_INTERVAL_PRESETS,
  isPresetInterval,
  parseIntervalInput,
} from '@shared/interval'
import { formatDuration } from '@/utils/time'

const model = defineModel<number>({ required: true })
const { t, locale } = useI18n()

const isFocused = ref(false)
const dropdownDismissed = ref(false)

function formatIntervalInput(sec: number): string {
  if (!Number.isFinite(sec) || sec < MIN_INTERVAL_SEC) return ''
  const rounded = Math.round(sec)
  if (isPresetInterval(rounded)) {
    return t(`interval.preset${rounded}`)
  }

  const days = Math.floor(rounded / 86400)
  const hours = Math.floor((rounded % 86400) / 3600)
  const minutes = Math.floor((rounded % 3600) / 60)
  const seconds = rounded % 60
  const isZh = locale.value.toLowerCase().startsWith('zh')

  if (isZh) {
    const parts: string[] = []
    if (days > 0) parts.push(`${days} 天`)
    if (hours > 0) parts.push(`${hours} 小时`)
    if (minutes > 0) parts.push(`${minutes} 分钟`)
    if (seconds > 0) parts.push(`${seconds} 秒`)
    return parts.join(' ')
  }

  const nonZeroUnits = [days, hours, minutes, seconds].filter((v) => v > 0).length
  if (nonZeroUnits === 1) {
    if (days > 0) return `${days} ${days === 1 ? 'day' : 'days'}`
    if (hours > 0) return `${hours} hr`
    if (minutes > 0) return `${minutes} min`
    return `${seconds} sec`
  }

  const parts: string[] = []
  if (days > 0) parts.push(`${days}d`)
  if (hours > 0) parts.push(`${hours}h`)
  if (minutes > 0) parts.push(`${minutes}m`)
  if (seconds > 0) parts.push(`${seconds}s`)
  return parts.join(' ')
}

const inputText = ref(formatIntervalInput(model.value))
const parseState = computed(() => parseIntervalInput(inputText.value))

const presetOptions = computed(() =>
  MONITOR_INTERVAL_PRESETS.map((sec) => {
    const label = t(`interval.preset${sec}`)
    return { label, value: label }
  })
)

const autoCompleteOptions = computed(() => {
  const presets = presetOptions.value
  const q = inputText.value.trim()
  const qLower = q.toLowerCase()
  const currentFormatted =
    model.value >= MIN_INTERVAL_SEC ? formatIntervalInput(model.value).toLowerCase() : ''

  if (
    !q ||
    presets.some((opt) => opt.value.toLowerCase() === qLower) ||
    (currentFormatted !== '' && qLower === currentFormatted)
  ) {
    return presets
  }

  if (/^\d+(?:\.\d+)?$/.test(q) && Number(q) > 0) {
    const num = Number(q)
    const suggestions: { label: string; value: string }[] = []
    const seenSec = new Set<number>()
    const seenLabels = new Set<string>()

    const addSuggestion = (label: string, sec?: number) => {
      if (sec !== undefined && seenSec.has(sec)) return
      if (seenLabels.has(label)) return
      if (sec !== undefined) seenSec.add(sec)
      seenLabels.add(label)
      suggestions.push({ label, value: label })
    }

    const candidates: Array<{ sec: number; unitKey: string; intOnly?: boolean }> = [
      { sec: Math.round(num * 60), unitKey: 'interval.unitMinute' },
      { sec: Math.round(num * 3600), unitKey: 'interval.unitHour' },
      { sec: Math.round(num * 86400), unitKey: 'interval.unitDay' },
      { sec: Math.round(num), unitKey: 'interval.unitSecond', intOnly: true },
    ]

    for (const c of candidates) {
      if (c.intOnly && !Number.isInteger(num)) continue
      if (c.sec >= MIN_INTERVAL_SEC && c.sec <= MAX_INTERVAL_SEC) {
        const label = isPresetInterval(c.sec)
          ? t(`interval.preset${c.sec}`)
          : `${q} ${t(c.unitKey)}`
        addSuggestion(label, c.sec)
      }
    }

    for (const sec of MONITOR_INTERVAL_PRESETS) {
      const label = t(`interval.preset${sec}`)
      if (label.toLowerCase().startsWith(qLower)) {
        addSuggestion(label, sec)
      }
    }
    return suggestions
  }

  const filtered = presets.filter((opt) => opt.label.toLowerCase().includes(qLower))
  if (parseState.value.ok) {
    const formatted = formatIntervalInput(parseState.value.value)
    if (
      formatted.toLowerCase() !== qLower &&
      !filtered.some((opt) => opt.value.toLowerCase() === formatted.toLowerCase())
    ) {
      return [{ label: formatted, value: formatted }, ...filtered]
    }
  }
  return filtered
})

const errorMessage = computed(() => {
  if (parseState.value.ok) return ''
  if (parseState.value.code === 'min') return t('interval.validationMin')
  if (parseState.value.code === 'max') return t('interval.validationMax')
  return t('interval.validationFormat')
})

function onInputUpdate(v: string | null) {
  dropdownDismissed.value = false
  const next = v ?? ''
  inputText.value = next
  const res = parseIntervalInput(next)
  model.value = res.ok ? res.value : 0
}

function onFocus() {
  isFocused.value = true
  dropdownDismissed.value = false
}

function onBlur() {
  isFocused.value = false
  dropdownDismissed.value = false
  if (parseState.value.ok) {
    inputText.value = formatIntervalInput(parseState.value.value)
  }
}

function onKeydown(e: KeyboardEvent) {
  if (
    e.key === 'Escape' &&
    isFocused.value &&
    !dropdownDismissed.value &&
    document.querySelector('.interval-ac-menu')
  ) {
    e.stopPropagation()
    e.preventDefault()
    dropdownDismissed.value = true
  }
}

// Re-sync when parent switches monitor or resets value.
watch(model, (sec) => {
  if (sec < MIN_INTERVAL_SEC) return
  if (parseState.value.ok && parseState.value.value === sec) return
  inputText.value = formatIntervalInput(sec)
})

watch(locale, () => {
  if (parseState.value.ok) {
    inputText.value = formatIntervalInput(parseState.value.value)
  }
})
</script>

<template>
  <div class="space-y-1.5" @keydown="onKeydown" @mousedown="dropdownDismissed = false">
    <NAutoComplete
      :value="inputText"
      :options="autoCompleteOptions"
      :get-show="() => !dropdownDismissed && autoCompleteOptions.length > 0"
      :menu-props="{ class: 'interval-ac-menu' }"
      blur-after-select
      clearable
      :status="errorMessage ? 'error' : undefined"
      :placeholder="t('interval.placeholder')"
      data-testid="interval-autocomplete"
      @update:value="onInputUpdate"
      @focus="onFocus"
      @blur="onBlur"
    >
      <template #suffix>
        <ChevronDown class="pointer-events-none h-3.5 w-3.5 text-slate-400" />
      </template>
    </NAutoComplete>
    <p v-if="errorMessage" class="text-xs text-red-600 dark:text-red-400">{{ errorMessage }}</p>
    <p v-else class="text-[11px] text-slate-400">
      {{ t('interval.every', { duration: formatDuration(model, locale) }) }} · {{ t('interval.cronHint') }}
    </p>
  </div>
</template>
