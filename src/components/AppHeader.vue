<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { Sun, Moon, Monitor, RefreshCw, CalendarClock, Menu } from '@lucide/vue'
import { NButton, NDrawer, NDrawerContent } from 'naive-ui'
import type { StatusPageLink } from '@shared/types'
import { useTheme } from '@/composables/useTheme'
import { sanitizeSafeUrl } from '@/utils/sanitize'
import LanguageSwitcher from '@/components/LanguageSwitcher.vue'

const props = withDefaults(
  defineProps<{
    title?: string
    logoUrl?: string
    links?: StatusPageLink[]
    refreshing?: boolean
    showRefresh?: boolean
    homeTo?: string
    incidentsTo?: string
    showIncidents?: boolean
  }>(),
  {
    title: 'UptimEdge',
    logoUrl: '',
    links: () => [],
    refreshing: false,
    showRefresh: false,
    homeTo: '/',
    incidentsTo: '/incidents',
    showIncidents: true,
  }
)

const emit = defineEmits<{
  refresh: []
}>()

const { t } = useI18n()
const route = useRoute()
const { themeMode, cycleTheme } = useTheme()

const mobileMenuOpen = ref(false)
const isIncidentsRoute = computed(
  () => route.path === '/incidents' || route.path.endsWith('/incidents')
)
const safeLogoUrl = computed(() => sanitizeSafeUrl(props.logoUrl))
const safeLinks = computed(() =>
  props.links.flatMap((item) => {
    const url = sanitizeSafeUrl(item.url)
    return url ? [{ ...item, url }] : []
  })
)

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
    mode:
      themeMode.value === 'light'
        ? t('nav.themeLight')
        : themeMode.value === 'dark'
          ? t('nav.themeDark')
          : t('nav.themeAuto'),
  })
)
</script>

<template>
  <div class="sticky top-0 z-30">
    <header
      class="border-b border-slate-200/75 bg-white/85 backdrop-blur-md dark:border-white/10 dark:bg-[#0b0f17]/85"
    >
      <div
        class="mx-auto flex h-14 max-w-5xl items-center justify-between gap-2 px-3 sm:h-16 sm:gap-3 sm:px-4"
      >
        <RouterLink
          :to="homeTo"
          class="flex min-w-0 flex-1 items-center gap-2 sm:flex-initial sm:gap-2.5"
        >
          <img
            v-if="safeLogoUrl"
            :src="safeLogoUrl"
            :alt="title"
            class="h-9 max-w-[120px] object-contain sm:max-w-[160px]"
          />
          <div v-else class="flex min-w-0 items-center gap-2 sm:gap-2.5">
            <div
              class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-600 text-white"
            >
              <svg
                viewBox="0 0 24 24"
                class="h-5 w-5"
                fill="none"
                stroke="currentColor"
                stroke-width="2.4"
                stroke-linecap="round"
                stroke-linejoin="round"
              >
                <path d="M2 13h4l2.5-7 4 12 3-7.5L17.5 13H22" />
              </svg>
            </div>
            <span
              class="truncate text-base font-bold tracking-tight text-slate-900 dark:text-slate-100"
            >
              {{ title }}
            </span>
          </div>
        </RouterLink>

        <nav class="flex shrink-0 items-center gap-1 sm:gap-1.5">
          <span v-for="(item, idx) in safeLinks" :key="idx" class="hidden md:inline-flex">
            <NButton
              tag="a"
              :href="item.url"
              :target="item.url.startsWith('/') ? undefined : '_blank'"
              rel="noopener noreferrer"
              :type="item.highlight ? 'primary' : 'default'"
              :quaternary="!item.highlight"
              size="small"
            >
              {{ item.label }}
            </NButton>
          </span>

          <RouterLink v-if="showIncidents" :to="incidentsTo" custom v-slot="{ href, navigate }">
            <NButton
              tag="a"
              :href="href"
              :secondary="isIncidentsRoute"
              :quaternary="!isIncidentsRoute"
              size="small"
              style="padding: 0 7px"
              :title="t('nav.incidents')"
              :aria-label="t('nav.incidents')"
              data-testid="nav-incidents"
              @click="navigate"
            >
              <template #icon><CalendarClock class="h-4 w-4" aria-hidden="true" /></template>
            </NButton>
          </RouterLink>

          <NButton
            v-if="showRefresh"
            quaternary
            size="small"
            style="padding: 0 7px"
            :loading="refreshing"
            :title="t('nav.refresh')"
            :aria-label="t('nav.refresh')"
            @click="emit('refresh')"
          >
            <template #icon><RefreshCw class="h-4 w-4" /></template>
          </NButton>

          <LanguageSwitcher />

          <NButton
            quaternary
            size="small"
            style="padding: 0 7px"
            :title="themeTitle"
            :aria-label="themeTitle"
            @click="cycleTheme"
          >
            <template #icon>
              <Sun v-if="themeMode === 'light'" class="h-4 w-4" />
              <Moon v-else-if="themeMode === 'dark'" class="h-4 w-4" />
              <Monitor v-else class="h-4 w-4" />
            </template>
          </NButton>

          <span v-if="safeLinks.length > 0" class="md:hidden">
            <NButton
              quaternary
              size="small"
              style="padding: 0 7px"
              :aria-label="mobileMenuOpen ? t('nav.closeMenu') : t('nav.menu')"
              :title="mobileMenuOpen ? t('nav.closeMenu') : t('nav.menu')"
              :aria-expanded="mobileMenuOpen"
              @click="mobileMenuOpen = !mobileMenuOpen"
            >
              <template #icon><Menu class="h-4 w-4" /></template>
            </NButton>
          </span>
        </nav>
      </div>
    </header>

    <NDrawer
      v-if="safeLinks.length > 0"
      v-model:show="mobileMenuOpen"
      placement="right"
      :width="260"
    >
      <NDrawerContent :title="title" closable :native-scrollbar="false">
        <div class="flex flex-col gap-2">
          <NButton
            v-for="(item, idx) in safeLinks"
            :key="idx"
            tag="a"
            :href="item.url"
            :target="item.url.startsWith('/') ? undefined : '_blank'"
            rel="noopener noreferrer"
            block
            :type="item.highlight ? 'primary' : 'default'"
            :secondary="!item.highlight"
            @click="mobileMenuOpen = false"
          >
            {{ item.label }}
          </NButton>
        </div>
      </NDrawerContent>
    </NDrawer>
  </div>
</template>
