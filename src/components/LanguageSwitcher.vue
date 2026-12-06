<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { ChevronDown, Globe } from '@lucide/vue'
import { SUPPORTED_LOCALES, setLocale } from '@/i18n'

const { t, locale } = useI18n()

function onChange(event: Event) {
  setLocale((event.target as HTMLSelectElement).value)
}
</script>

<template>
  <div class="relative inline-flex shrink-0 items-center">
    <Globe
      class="pointer-events-none absolute left-1.5 h-3.5 w-3.5 text-slate-500 dark:text-slate-400"
      aria-hidden="true"
    />
    <select
      :value="locale"
      :aria-label="t('nav.language')"
      :title="t('nav.language')"
      class="h-7 cursor-pointer appearance-none rounded-lg border border-transparent bg-transparent py-0.5 pl-6 pr-5 text-xs font-medium text-slate-700 transition hover:bg-slate-900/5 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60 dark:text-slate-200 dark:hover:bg-white/10"
      @change="onChange"
    >
      <option
        v-for="item in SUPPORTED_LOCALES"
        :key="item.code"
        :value="item.code"
        class="bg-white text-slate-900 dark:bg-slate-900 dark:text-slate-100"
      >
        {{ item.label }}
      </option>
    </select>
    <ChevronDown
      class="pointer-events-none absolute right-1 h-3 w-3 text-slate-400"
      aria-hidden="true"
    />
  </div>
</template>
