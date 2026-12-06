<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { Languages } from '@lucide/vue'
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
  <button
    type="button"
    class="shrink-0 cursor-pointer rounded-lg p-1.5 text-slate-600 transition hover:bg-slate-900/5 hover:text-slate-900 sm:p-2 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white"
    :title="tooltip"
    :aria-label="tooltip"
    data-testid="language-switcher"
    @click="toggleLanguage"
  >
    <Languages class="h-4 w-4" aria-hidden="true" />
  </button>
</template>
