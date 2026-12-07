<script setup lang="ts">
import { computed, h, onMounted, ref, watch } from 'vue'
import { RouterLink, RouterView, useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import {
  Activity,
  Bell,
  CalendarClock,
  ExternalLink,
  LayoutGrid,
  LogOut,
  Menu,
  Monitor as MonitorIcon,
  Moon,
  RefreshCw,
  Settings,
  Sun,
} from '@lucide/vue'
import {
  NButton,
  NDrawer,
  NDrawerContent,
  NLayout,
  NLayoutContent,
  NLayoutHeader,
  NLayoutSider,
  NMenu,
  NTag,
  type MenuOption,
} from 'naive-ui'
import LanguageSwitcher from '@/components/LanguageSwitcher.vue'
import { useAdminFeedback } from '@/composables/useAdminFeedback'
import { useTheme } from '@/composables/useTheme'
import { useViewport } from '@/composables/useViewport'
import { useAuthStore, useDashboardStore } from '@/stores'
import AdminAuthView from './AdminAuthView.vue'

type AdminNavKey = 'monitors' | 'status-pages' | 'notifications' | 'maintenances' | 'settings'

const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const toast = useAdminFeedback()
const { themeMode, cycleTheme } = useTheme()
const { isSmUp, isMdUp, isDesktop } = useViewport()
const authStore = useAuthStore()
const dashboardStore = useDashboardStore()

const mobileNavOpen = ref(false)

watch(isDesktop, (desktop) => {
  if (desktop) mobileNavOpen.value = false
})

watch(
  () => dashboardStore.lastLoadError,
  (err) => {
    if (err) toast.error(err)
  }
)

const activeNavKey = computed<AdminNavKey>(() => {
  switch (route.name) {
    case 'admin-status-pages':
      return 'status-pages'
    case 'admin-notifications':
      return 'notifications'
    case 'admin-maintenances':
      return 'maintenances'
    case 'admin-settings':
      return 'settings'
    default:
      return 'monitors'
  }
})

const menuOptions = computed<MenuOption[]>(() => [
  {
    key: 'monitors',
    label: t('admin.tabs.monitors'),
    icon: () => h(Activity, { class: 'h-4 w-4' }),
  },
  {
    key: 'status-pages',
    label: t('admin.tabs.statusPages'),
    icon: () => h(LayoutGrid, { class: 'h-4 w-4' }),
  },
  {
    key: 'notifications',
    label: t('admin.tabs.notifications'),
    icon: () => h(Bell, { class: 'h-4 w-4' }),
  },
  {
    key: 'maintenances',
    label: t('admin.tabs.maintenances'),
    icon: () => h(CalendarClock, { class: 'h-4 w-4' }),
  },
  {
    key: 'settings',
    label: t('admin.tabs.settings'),
    icon: () => h(Settings, { class: 'h-4 w-4' }),
  },
])

function routeNameForNav(key: string) {
  switch (key) {
    case 'status-pages':
      return 'admin-status-pages'
    case 'notifications':
      return 'admin-notifications'
    case 'maintenances':
      return 'admin-maintenances'
    case 'settings':
      return 'admin-settings'
    default:
      return 'admin-monitors'
  }
}

function onSelectNav(key: string) {
  void router.push({ name: routeNameForNav(key) })
}

function onSelectMobileNav(key: string) {
  mobileNavOpen.value = false
  onSelectNav(key)
}

const themeTooltip = computed(() =>
  t('nav.themeTooltip', {
    mode:
      themeMode.value === 'light'
        ? t('nav.themeLight')
        : themeMode.value === 'dark'
          ? t('nav.themeDark')
          : t('nav.themeAuto'),
  })
)

async function handleRunAllChecks() {
  try {
    const s = await dashboardStore.triggerAllChecks()
    toast.success(
      s
        ? t('admin.toast.checksSummary', {
            checked: s.checkedCount,
            up: s.upCount,
            down: s.downCount,
            pending: s.pendingCount,
          })
        : t('admin.toast.checksCompleted')
    )
  } catch (e: unknown) {
    toast.error(e instanceof Error ? e.message : t('admin.toast.checkRunFailed'))
  }
}

async function handleLogout() {
  mobileNavOpen.value = false
  await authStore.logout()
}

onMounted(() => {
  const initialMonitorId =
    typeof route.params.id === 'string' && route.params.id ? route.params.id : null
  void authStore.checkStatus(initialMonitorId)
})
</script>

<template>
  <div class="relative h-screen w-full" style="height: 100dvh">
    <NLayout position="absolute">
      <!-- Top Console Navigation -->
      <NLayoutHeader bordered style="height: 56px; position: relative; z-index: 30; padding: 0">
        <div class="flex h-full w-full items-center justify-between gap-2 px-2.5 sm:px-4">
          <div class="flex min-w-0 items-center gap-1.5 sm:gap-2">
            <button
              v-if="authStore.authenticated && !isDesktop"
              type="button"
              class="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-slate-600 transition hover:bg-slate-900/5 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white"
              :aria-label="t('admin.header.toggleMenu')"
              :title="t('admin.header.toggleMenu')"
              @click="mobileNavOpen = true"
            >
              <Menu class="h-4 w-4" />
            </button>

            <RouterLink to="/" class="flex min-w-0 shrink-0 items-center gap-2 whitespace-nowrap">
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
                v-if="isSmUp"
                class="whitespace-nowrap font-bold tracking-tight text-slate-900 dark:text-slate-100"
              >
                Uptim<span class="text-emerald-600 dark:text-emerald-400">Edge</span>
              </span>
            </RouterLink>

            <NTag
              v-if="isMdUp"
              size="small"
              round
              :bordered="false"
              type="success"
              style="flex-shrink: 0"
            >
              {{ t('admin.console') }}
            </NTag>
          </div>

          <div class="flex shrink-0 items-center gap-1 sm:gap-1.5">
            <NButton
              v-if="authStore.authenticated && isMdUp"
              size="small"
              secondary
              style="flex-shrink: 0"
              :loading="dashboardStore.runningAllChecks"
              @click="handleRunAllChecks"
            >
              <template #icon><RefreshCw class="h-3.5 w-3.5" /></template>
              <span class="whitespace-nowrap">{{
                dashboardStore.runningAllChecks ? t('admin.checking') : t('admin.checkAllNow')
              }}</span>
            </NButton>

            <RouterLink
              :to="dashboardStore.publicStatusPageUrl"
              class="inline-flex shrink-0 items-center justify-center rounded-lg p-1.5 text-slate-600 transition hover:bg-slate-900/5 hover:text-slate-900 sm:p-2 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white"
              :title="t('admin.header.publicStatusPage')"
              :aria-label="t('admin.header.publicStatusPage')"
            >
              <ExternalLink class="h-4 w-4" />
            </RouterLink>

            <LanguageSwitcher />

            <button
              type="button"
              class="shrink-0 cursor-pointer rounded-lg p-1.5 text-slate-600 transition hover:bg-slate-900/5 hover:text-slate-900 sm:p-2 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white"
              :title="themeTooltip"
              :aria-label="themeTooltip"
              @click="cycleTheme"
            >
              <Sun v-if="themeMode === 'light'" class="h-4 w-4" />
              <Moon v-else-if="themeMode === 'dark'" class="h-4 w-4" />
              <MonitorIcon v-else class="h-4 w-4" />
            </button>

            <button
              v-if="authStore.authenticated"
              type="button"
              class="shrink-0 cursor-pointer rounded-lg p-1.5 text-slate-600 transition hover:bg-red-500/10 hover:text-red-600 sm:p-2 dark:text-slate-300 dark:hover:text-red-400"
              :title="t('admin.signOut')"
              :aria-label="t('admin.signOut')"
              @click="handleLogout"
            >
              <LogOut class="h-4 w-4" />
            </button>
          </div>
        </div>
      </NLayoutHeader>

      <!-- Loading Auth / Onboarding / Login -->
      <NLayoutContent
        v-if="authStore.checking || !authStore.configured || !authStore.authenticated"
        position="absolute"
        style="top: 56px; bottom: 0"
        content-style="display: flex; flex-direction: column; min-height: 100%;"
      >
        <AdminAuthView />
      </NLayoutContent>

      <!-- Authenticated Console Shell -->
      <NLayout v-else :has-sider="isDesktop" position="absolute" style="top: 56px; bottom: 0">
        <NLayoutSider v-if="isDesktop" bordered :width="220" :native-scrollbar="false">
          <div class="py-2">
            <NMenu :value="activeNavKey" :options="menuOptions" @update:value="onSelectNav" />
          </div>
        </NLayoutSider>

        <NLayoutContent style="height: 100%">
          <main class="mx-auto w-full min-w-0 max-w-6xl px-3 py-4 sm:px-5 sm:py-5">
            <RouterView />
          </main>
        </NLayoutContent>
      </NLayout>

      <!-- Mobile / Tablet Navigation Drawer -->
      <NDrawer v-model:show="mobileNavOpen" placement="left" :width="260">
        <NDrawerContent :title="t('admin.header.title')" closable :native-scrollbar="false">
          <NMenu :value="activeNavKey" :options="menuOptions" @update:value="onSelectMobileNav" />
        </NDrawerContent>
      </NDrawer>
    </NLayout>
  </div>
</template>
