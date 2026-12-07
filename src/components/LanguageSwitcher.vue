<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { Languages } from '@lucide/vue'
import { NButton } from 'naive-ui'
import { SUPPORTED_LOCALES, setLocale } from '@/i18n'

const { t, locale } = useI18n()

const currentIndex = computed(() => {
  const idx = SUPPORTED_LOCALES.findIndex((item) => item.code === locale.value)
  return idx >= 0 ? idx : 0
})

const nextLocale = computed(
  () => SUPPORTED_LOCALES[(currentIndex.value + 1) % SUPPORTED_LOCALES.length]
)

const tooltip = computed(() =>
  t('nav.languageTooltip', {
    current: SUPPORTED_LOCALES[currentIndex.value].label,
    next: nextLocale.value.label,
  })
)

function toggleLanguage() {
  setLocale(nextLocale.value.code)
}
</script>

<template>
  <NButton
    quaternary
    size="small"
    style="padding: 0 7px"
    :title="tooltip"
    :aria-label="tooltip"
    data-testid="language-switcher"
    @click="toggleLanguage"
  >
    <template #icon><Languages class="h-4 w-4" aria-hidden="true" /></template>
  </NButton>
</template>
