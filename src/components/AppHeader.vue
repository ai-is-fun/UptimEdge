<script setup lang="ts">
import { RouterLink, useRoute } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { Sun, Moon, Monitor, Globe, RefreshCw, LayoutDashboard } from 'lucide-vue-next'
import type { StatusPageLink } from '@shared/types'
import { useTheme } from '@/composables/useTheme'
import { SUPPORTED_LOCALES, setLocale } from '@/i18n'

withDefaults(
  defineProps<{
    title?: string
    logoUrl?: string
    links?: StatusPageLink[]
    refreshing?: boolean
    showRefresh?: boolean
  }>(),
  {
    title: 'UptimEdge',
    logoUrl: '',
    links: () => [],
    refreshing: false,
    showRefresh: false,
  }
)

const emit = defineEmits<{
  refresh: []
}>()

const { t, locale } = useI18n()
const route = useRoute()
const { themeMode, cycleTheme } = useTheme()

function onLocaleChange(e: Event) {
  setLocale((e.target as HTMLSelectElement).value)
}
</script>

<template>
  <header
    class="sticky top-0 z-30 border-b border-slate-200/75 bg-white/85 backdrop-blur-md dark:border-white/10 dark:bg-[#0b0f17]/85"
  >
    <div class="mx-auto flex h-16 max-w-5xl items-center justify-between gap-3 px-4">
      <RouterLink to="/" class="flex min-w-0 items-center gap-2.5">
        <img
          v-if="logoUrl"
          :src="logoUrl"
          :alt="title"
          class="h-9 max-w-[160px] object-contain"
        />
        <div v-else class="flex items-center gap-2.5">
          <div class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-600 text-white">
            <svg viewBox="0 0 24 24" class="h-5 w-5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
              <path d="M2 13h4l2.5-7 4 12 3-7.5L17.5 13H22" />
            </svg>
          </div>
          <span class="truncate text-base font-bold tracking-tight text-slate-900 dark:text-slate-100">
            {{ title }}
          </span>
        </div>
      </RouterLink>

      <nav class="flex items-center gap-1 sm:gap-1.5">
        <RouterLink
          to="/incidents"
          class="rounded-lg px-2.5 py-1.5 text-sm font-medium transition"
          :class="
            route.path === '/incidents'
              ? 'bg-slate-900/5 text-slate-900 dark:bg-white/10 dark:text-white'
              : 'text-slate-600 hover:bg-slate-900/5 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white'
          "
        >
          {{ t('nav.incidents') }}
        </RouterLink>

        <template v-for="(item, idx) in links" :key="idx">
          <a
            :href="item.url"
            :target="item.url.startsWith('/') ? undefined : '_blank'"
            rel="noopener noreferrer"
            class="hidden rounded-lg px-2.5 py-1.5 text-sm font-medium transition sm:inline-flex"
            :class="
              item.highlight
                ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                : 'text-slate-600 hover:bg-slate-900/5 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white'
            "
          >
            {{ item.label }}
          </a>
        </template>

        <button
          v-if="showRefresh"
          type="button"
          class="rounded-lg p-2 text-slate-600 transition hover:bg-slate-900/5 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white"
          :title="t('nav.refresh')"
          :disabled="refreshing"
          @click="emit('refresh')"
        >
          <RefreshCw class="h-4 w-4" :class="{ 'animate-spin': refreshing }" />
        </button>

        <div class="relative flex items-center">
          <Globe class="pointer-events-none absolute left-2 h-3.5 w-3.5 text-slate-500" />
          <select
            :value="locale"
            aria-label="Language"
            class="cursor-pointer appearance-none rounded-lg bg-transparent py-1.5 pr-2 pl-7 text-xs font-medium text-slate-600 transition hover:bg-slate-900/5 focus:outline-none dark:text-slate-300 dark:hover:bg-white/10"
            @change="onLocaleChange"
          >
            <option
              v-for="l in SUPPORTED_LOCALES"
              :key="l.code"
              :value="l.code"
              class="bg-white text-slate-900 dark:bg-slate-900 dark:text-slate-100"
            >
              {{ l.label }}
            </option>
          </select>
        </div>

        <button
          type="button"
          class="rounded-lg p-2 text-slate-600 transition hover:bg-slate-900/5 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white"
          :title="`Theme: ${themeMode}`"
          @click="cycleTheme"
        >
          <Sun v-if="themeMode === 'light'" class="h-4 w-4" />
          <Moon v-else-if="themeMode === 'dark'" class="h-4 w-4" />
          <Monitor v-else class="h-4 w-4" />
        </button>

        <RouterLink
          to="/admin"
          class="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm font-medium transition"
          :class="
            route.path === '/admin'
              ? 'bg-emerald-600/12 text-emerald-700 dark:text-emerald-400'
              : 'text-slate-600 hover:bg-slate-900/5 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white'
          "
        >
          <LayoutDashboard class="h-4 w-4" />
          <span class="hidden sm:inline">{{ t('nav.admin') }}</span>
        </RouterLink>
      </nav>
    </div>
  </header>
</template>
