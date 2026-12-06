<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { Sun, Moon, Monitor, RefreshCw, LayoutDashboard, Menu, X } from '@lucide/vue'
import type { StatusPageLink } from '@shared/types'
import { useTheme } from '@/composables/useTheme'
import LanguageSwitcher from '@/components/LanguageSwitcher.vue'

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

const { t } = useI18n()
const route = useRoute()
const { themeMode, cycleTheme } = useTheme()

const mobileMenuOpen = ref(false)

watch(
  () => route.fullPath,
  () => {
    mobileMenuOpen.value = false
  }
)

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && mobileMenuOpen.value) {
    mobileMenuOpen.value = false
  }
}

onMounted(() => {
  document.addEventListener('keydown', onKeydown)
})

onUnmounted(() => {
  document.removeEventListener('keydown', onKeydown)
})

const themeTitle = computed(() =>
  t('nav.themeTooltip', {
    mode: themeMode.value === 'light' ? t('nav.themeLight') : themeMode.value === 'dark' ? t('nav.themeDark') : t('nav.themeAuto'),
  })
)
</script>

<template>
  <div class="sticky top-0 z-30">
    <header
      class="border-b border-slate-200/75 bg-white/85 backdrop-blur-md dark:border-white/10 dark:bg-[#0b0f17]/85"
    >
      <div class="mx-auto flex h-14 max-w-5xl items-center justify-between gap-2 px-3 sm:h-16 sm:gap-3 sm:px-4">
        <RouterLink to="/" class="flex min-w-0 flex-1 items-center gap-2 sm:flex-initial sm:gap-2.5">
          <img
            v-if="logoUrl"
            :src="logoUrl"
            :alt="title"
            class="h-9 max-w-[120px] object-contain sm:max-w-[160px]"
          />
          <div v-else class="flex min-w-0 items-center gap-2 sm:gap-2.5">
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

        <nav class="flex shrink-0 items-center gap-0.5 sm:gap-1.5">
          <RouterLink
            to="/incidents"
            class="hidden whitespace-nowrap rounded-lg px-2.5 py-1.5 text-sm font-medium transition md:inline-flex"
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
              class="hidden shrink-0 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-sm font-medium transition md:inline-flex"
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
            class="shrink-0 rounded-lg p-1.5 text-slate-600 transition hover:bg-slate-900/5 hover:text-slate-900 sm:p-2 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white"
            :title="t('nav.refresh')"
            :aria-label="t('nav.refresh')"
            :disabled="refreshing"
            @click="emit('refresh')"
          >
            <RefreshCw class="h-4 w-4" :class="{ 'animate-spin': refreshing }" />
          </button>

          <LanguageSwitcher />

          <button
            type="button"
            class="shrink-0 rounded-lg p-1.5 text-slate-600 transition hover:bg-slate-900/5 hover:text-slate-900 sm:p-2 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white"
            :title="themeTitle"
            :aria-label="themeTitle"
            @click="cycleTheme"
          >
            <Sun v-if="themeMode === 'light'" class="h-4 w-4" />
            <Moon v-else-if="themeMode === 'dark'" class="h-4 w-4" />
            <Monitor v-else class="h-4 w-4" />
          </button>

          <RouterLink
            to="/admin"
            class="hidden shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-sm font-medium transition md:inline-flex"
            :class="
              route.path === '/admin'
                ? 'bg-emerald-600/12 text-emerald-700 dark:text-emerald-400'
                : 'text-slate-600 hover:bg-slate-900/5 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white'
            "
            :aria-label="t('nav.admin')"
            :title="t('nav.admin')"
          >
            <LayoutDashboard class="h-4 w-4" />
            <span>{{ t('nav.admin') }}</span>
          </RouterLink>

          <button
            type="button"
            class="inline-flex shrink-0 items-center justify-center rounded-lg p-1.5 text-slate-600 transition hover:bg-slate-900/5 hover:text-slate-900 md:hidden dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white"
            :aria-label="mobileMenuOpen ? t('nav.closeMenu') : t('nav.menu')"
            :title="mobileMenuOpen ? t('nav.closeMenu') : t('nav.menu')"
            :aria-expanded="mobileMenuOpen"
            @click="mobileMenuOpen = !mobileMenuOpen"
          >
            <X v-if="mobileMenuOpen" class="h-4 w-4" />
            <Menu v-else class="h-4 w-4" />
          </button>
        </nav>
      </div>
    </header>

    <div
      v-if="mobileMenuOpen"
      class="border-b border-slate-200/80 bg-white/95 px-3 py-3 shadow-sm backdrop-blur-md md:hidden dark:border-white/10 dark:bg-[#0b0f17]/95"
    >
      <div class="mx-auto flex max-w-5xl flex-col gap-1">
        <RouterLink
          to="/incidents"
          class="flex items-center rounded-lg px-3 py-2 text-sm font-medium transition"
          :class="
            route.path === '/incidents'
              ? 'bg-slate-900/5 text-slate-900 dark:bg-white/10 dark:text-white'
              : 'text-slate-700 hover:bg-slate-900/5 dark:text-slate-200 dark:hover:bg-white/10'
          "
          @click="mobileMenuOpen = false"
        >
          {{ t('nav.incidents') }}
        </RouterLink>

        <a
          v-for="(item, idx) in links"
          :key="idx"
          :href="item.url"
          :target="item.url.startsWith('/') ? undefined : '_blank'"
          rel="noopener noreferrer"
          class="flex items-center rounded-lg px-3 py-2 text-sm font-medium transition"
          :class="
            item.highlight
              ? 'bg-emerald-600 text-white hover:bg-emerald-700'
              : 'text-slate-700 hover:bg-slate-900/5 dark:text-slate-200 dark:hover:bg-white/10'
          "
          @click="mobileMenuOpen = false"
        >
          {{ item.label }}
        </a>

        <RouterLink
          to="/admin"
          class="flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition"
          :class="
            route.path === '/admin'
              ? 'bg-emerald-600/12 text-emerald-700 dark:text-emerald-400'
              : 'text-slate-700 hover:bg-slate-900/5 dark:text-slate-200 dark:hover:bg-white/10'
          "
          @click="mobileMenuOpen = false"
        >
          <LayoutDashboard class="h-4 w-4" />
          <span>{{ t('nav.admin') }}</span>
        </RouterLink>
      </div>
    </div>
  </div>
</template>
