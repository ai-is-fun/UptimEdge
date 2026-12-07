<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { Languages } from '@lucide/vue'
import { NButton, NDropdown } from 'naive-ui'
import { SUPPORTED_LOCALES, setLocale, type SupportedLocale } from '@/i18n'

const { locale } = useI18n()

const currentLocale = computed(
  () => SUPPORTED_LOCALES.find((item) => item.code === locale.value) ?? SUPPORTED_LOCALES[0]
)

const dropdownOptions = computed(() =>
  SUPPORTED_LOCALES.map((item) => ({
    label: item.label,
    key: item.code,
    disabled: item.code === locale.value,
  }))
)

function handleSelect(key: string) {
  setLocale(key as SupportedLocale)
}
</script>

<template>
  <NDropdown trigger="click" :options="dropdownOptions" @select="handleSelect">
    <NButton
      quaternary
      size="small"
      style="padding: 0 7px"
      :title="currentLocale.label"
      :aria-label="currentLocale.label"
      data-testid="language-switcher"
    >
      <template #icon><Languages class="h-4 w-4" aria-hidden="true" /></template>
    </NButton>
  </NDropdown>
</template>
