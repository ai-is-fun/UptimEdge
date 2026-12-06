<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { NInputNumber, NSelect } from 'naive-ui'
import { useI18n } from 'vue-i18n'
import {
  MONITOR_INTERVAL_PRESETS,
  composeInterval,
  decomposeInterval,
  isPresetInterval,
  validateIntervalSec,
  type IntervalUnit,
} from '@shared/interval'

const CUSTOM = 'custom'

const model = defineModel<number>({ required: true })
const { t } = useI18n()

const selectOpen = ref(false)
const unitSelectOpen = ref(false)
const mode = ref<number | typeof CUSTOM>(isPresetInterval(model.value) ? model.value : CUSTOM)
const customValue = ref<number | null>(decomposeInterval(model.value).value)
const customUnit = ref<IntervalUnit>(decomposeInterval(model.value).unit)

function onEscapeCapture(e: KeyboardEvent) {
  if (e.key === 'Escape' && (selectOpen.value || unitSelectOpen.value)) {
    selectOpen.value = false
    unitSelectOpen.value = false
    e.stopPropagation()
    e.preventDefault()
  }
}

onMounted(() => {
  document.addEventListener('keydown', onEscapeCapture, true)
})

onUnmounted(() => {
  document.removeEventListener('keydown', onEscapeCapture, true)
})

const options = computed(() => [
  ...MONITOR_INTERVAL_PRESETS.map((sec) => ({ label: t(`interval.preset${sec}`), value: sec })),
  { label: t('interval.custom'), value: CUSTOM },
])

const unitOptions = computed(() => [
  { label: t('interval.unitMinute'), value: 'minute' },
  { label: t('interval.unitHour'), value: 'hour' },
  { label: t('interval.unitDay'), value: 'day' },
])

// Re-sync when the parent swaps the value (e.g. opening another monitor).
watch(model, (sec) => {
  if (mode.value !== CUSTOM && sec === mode.value) return
  if (mode.value === CUSTOM && customValue.value !== null && composeInterval(customValue.value, customUnit.value) === sec) return
  if (isPresetInterval(sec)) {
    mode.value = sec
  } else {
    mode.value = CUSTOM
    const d = decomposeInterval(sec)
    customValue.value = d.value
    customUnit.value = d.unit
  }
})

function onModeChange(v: number | typeof CUSTOM) {
  mode.value = v
  if (v === CUSTOM) {
    if (model.value >= 60) {
      const d = decomposeInterval(model.value)
      customValue.value = d.value
      customUnit.value = d.unit
    }
    emitCustom()
  } else {
    model.value = v
  }
}

function emitCustom() {
  model.value =
    customValue.value === null || !Number.isFinite(customValue.value)
      ? 0
      : composeInterval(customValue.value, customUnit.value)
}

const error = computed(() => {
  if (mode.value !== CUSTOM) return ''
  if (customValue.value === null || !Number.isFinite(customValue.value)) {
    return t('interval.validationInvalid')
  }
  const res = validateIntervalSec(composeInterval(customValue.value, customUnit.value))
  if (res.ok) return ''
  return composeInterval(customValue.value, customUnit.value) < 60
    ? t('interval.validationMin')
    : t('interval.validationMax')
})
</script>

<template>
  <div class="space-y-2">
    <NSelect
      v-model:show="selectOpen"
      :value="mode"
      :options="options"
      :virtual-scroll="false"
      data-testid="interval-select"
      @update:value="onModeChange"
    />
    <div v-if="mode === CUSTOM" class="space-y-1.5" data-testid="interval-custom">
      <div class="flex items-center gap-2">
        <NInputNumber
          v-model:value="customValue"
          :min="1"
          :precision="0"
          :show-button="false"
          :status="error ? 'error' : undefined"
          class="min-w-0 flex-1"
          :placeholder="t('interval.customLabel')"
          @update:value="emitCustom"
        />
        <NSelect
          v-model:show="unitSelectOpen"
          v-model:value="customUnit"
          :options="unitOptions"
          :virtual-scroll="false"
          style="width: 7rem; flex-shrink: 0"
          @update:value="emitCustom"
        />
      </div>
      <p v-if="error" class="text-xs text-red-600 dark:text-red-400">{{ error }}</p>
      <p v-else class="text-[11px] text-slate-400">{{ t('interval.cronHint') }}</p>
    </div>
  </div>
</template>
