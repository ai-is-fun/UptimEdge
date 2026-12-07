<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { useI18n } from 'vue-i18n'
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
} from '@lucide/vue'
import { NAlert, NButton, NCard, NEmpty, NSkeleton } from 'naive-ui'
import { normalizeGroupKey, orderGroupKeys } from '@shared/sorting'
import { STATUS, type PublicMonitorInfo, type PublicStatusPageResponse } from '@shared/types'
import { ApiError, fetchStatusPage, isStatusAuthError } from '@/api'
import AppFooter from '@/components/AppFooter.vue'
import AppHeader from '@/components/AppHeader.vue'
import MaintenanceCard from '@/components/MaintenanceCard.vue'
import PageAuthGate from '@/components/PageAuthGate.vue'
import PublicMonitorCard from '@/components/PublicMonitorCard.vue'
import RelativeTimeTicker from '@/components/RelativeTimeTicker.vue'
import { sanitizeSafeUrl } from '@/utils/sanitize'

const route = useRoute()
const { t } = useI18n()

const slug = computed(() => (route.params.slug ? String(route.params.slug) : ''))

const loading = ref(true)
const refreshing = ref(false)
const notFound = ref(false)
const errorMsg = ref('')
const authLocked = ref<{ slug: string; title: string } | null>(null)
const payload = ref<PublicStatusPageResponse | null>(null)

const nowSec = ref(Math.floor(Date.now() / 1000))
const expandUpcoming = ref(false)
const hashMonitorId = ref(window.location.hash.replace(/^#/, ''))

let etag: string | null = null
let refreshTimer: ReturnType<typeof setInterval> | null = null

const STORAGE_KEY = 'ue_expanded_groups'
const expandedGroups = ref<string[]>([])
const groupsInitialized = ref(false)

function setDocumentFavicon(url: string) {
  const link = document.querySelector<HTMLLinkElement>("link[rel~='icon']")
  if (link) link.href = url
}

function initExpandedGroups(names: string[]) {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed) && parsed.every((item) => typeof item === 'string')) {
        expandedGroups.value = parsed
        return
      }
    }
  } catch {
    // ignore storage errors
  }
  expandedGroups.value = [...names]
}

function toggleGroup(name: string) {
  if (expandedGroups.value.includes(name)) {
    expandedGroups.value = expandedGroups.value.filter((g) => g !== name)
  } else {
    expandedGroups.value = [...expandedGroups.value, name]
  }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(expandedGroups.value))
  } catch {
    // ignore storage errors
  }
}

async function loadStatusPage(options: { silent?: boolean; force?: boolean } = {}) {
  if (options.silent) refreshing.value = true
  else loading.value = true
  errorMsg.value = ''
  notFound.value = false

  try {
    const result = await fetchStatusPage(slug.value || undefined, {
      etag: options.force ? undefined : etag || undefined,
    })
    if (result.notModified) {
      if (result.etag) etag = result.etag
      return
    }

    etag = result.etag || null
    authLocked.value = null
    payload.value = result.data
    nowSec.value = Math.floor(Date.now() / 1000)

    document.title = result.data.page.title || 'UptimEdge'
    setDocumentFavicon(sanitizeSafeUrl(result.data.page.faviconUrl) || '/favicon.svg')
  } catch (err: unknown) {
    if (isStatusAuthError(err)) {
      payload.value = null
      authLocked.value = {
        slug: err.body.slug || slug.value || 'default',
        title: err.body.title || 'UptimEdge',
      }
      document.title = 'UptimEdge'
      setDocumentFavicon('/favicon.svg')
      return
    }
    if (err instanceof ApiError && err.status === 404) {
      authLocked.value = null
      notFound.value = true
      payload.value = null
      document.title = 'UptimEdge'
      setDocumentFavicon('/favicon.svg')
      return
    }
    errorMsg.value = err instanceof Error ? err.message : String(err)
  } finally {
    loading.value = false
    refreshing.value = false
  }
}

function onHashChange() {
  hashMonitorId.value = window.location.hash.replace(/^#/, '')
}

onMounted(() => {
  window.addEventListener('hashchange', onHashChange)
  void loadStatusPage({ force: true })
  refreshTimer = setInterval(() => {
    nowSec.value = Math.floor(Date.now() / 1000)
    if (document.visibilityState === 'visible' && !authLocked.value) {
      void loadStatusPage({ silent: true })
    }
  }, 30_000)
})

onUnmounted(() => {
  window.removeEventListener('hashchange', onHashChange)
  if (refreshTimer) {
    clearInterval(refreshTimer)
    refreshTimer = null
  }
  setDocumentFavicon('/favicon.svg')
})

watch(slug, () => {
  etag = null
  authLocked.value = null
  groupsInitialized.value = false
  void loadStatusPage({ force: true })
})

const monitorMap = computed(() => {
  const m = new Map<string, PublicMonitorInfo>()
  for (const item of payload.value?.monitors ?? []) m.set(item.id, item)
  return m
})

const monitorNameMap = computed(() => {
  const out: Record<string, string> = {}
  for (const item of payload.value?.monitors ?? []) out[item.id] = item.name
  return out
})

const embeddedMonitor = computed(() =>
  hashMonitorId.value ? (monitorMap.value.get(hashMonitorId.value) ?? null) : null
)

const heroKind = computed<'empty' | 'up' | 'partial' | 'down' | 'maintenance'>(() => {
  const s = payload.value?.summary
  if (!s || s.total === 0 || s.lastCheckedAt === 0) return 'empty'
  if (s.down === s.total) return 'down'
  if (s.down > 0) return 'partial'
  if (s.maintenance > 0 && s.up + s.maintenance === s.total) return 'maintenance'
  return 'up'
})

const heroTitle = computed(() => {
  const s = payload.value?.summary
  if (heroKind.value === 'empty') return t('status.noDataYet')
  if (heroKind.value === 'down') return t('status.allDown')
  if (heroKind.value === 'partial' && s) {
    return t('status.partialDown', { down: s.down, total: s.total })
  }
  if (heroKind.value === 'maintenance') return t('status.underMaintenance')
  return t('status.allOperational')
})

const activeMaintenances = computed(() => {
  const now = nowSec.value
  return (payload.value?.maintenances ?? []).filter(
    (m) => m.startAt <= now && (m.endAt === null || m.endAt >= now)
  )
})

const upcomingMaintenances = computed(() => {
  const now = nowSec.value
  return (payload.value?.maintenances ?? []).filter((m) => m.startAt > now)
})

const displayGroups = computed(() => {
  const page = payload.value?.page
  const mons = payload.value?.monitors ?? []
  if (!page) return []

  if (page.groups.length > 0) {
    return page.groups
      .map((g) => ({
        name: g.name,
        items: g.monitorIds
          .map((id) => monitorMap.value.get(id))
          .filter((x): x is PublicMonitorInfo => Boolean(x)),
      }))
      .filter((g) => g.items.length > 0)
  }

  // Auto-group by monitor.groupName if any monitor has groupName
  const hasGroupNames = mons.some((m) => normalizeGroupKey(m.groupName).length > 0)
  if (hasGroupNames) {
    const map = new Map<string, PublicMonitorInfo[]>()
    for (const m of mons) {
      const key = normalizeGroupKey(m.groupName)
      const arr = map.get(key) ?? []
      arr.push(m)
      map.set(key, arr)
    }
    const orderedKeys = orderGroupKeys(
      Array.from(map.keys()),
      payload.value?.groupOrder,
      payload.value?.pinnedGroups
    )
    return orderedKeys.map((key) => ({
      name: key || t('status.defaultGroupServices'),
      items: map.get(key) ?? [],
    }))
  }

  return []
})

watch(
  displayGroups,
  (groups) => {
    if (!groupsInitialized.value && groups.length > 0) {
      initExpandedGroups(groups.map((g) => g.name))
      groupsInitialized.value = true
    }
  },
  { immediate: true }
)

function groupOperationalCount(items: PublicMonitorInfo[]): number {
  return items.filter((m) => m.currentStatus === STATUS.UP).length
}

function groupStatusClass(items: PublicMonitorInfo[]): string {
  const down = items.filter((m) => m.currentStatus === STATUS.DOWN).length
  if (down === 0) return 'text-emerald-600 dark:text-emerald-400'
  if (down === items.length) return 'text-red-600 dark:text-red-400'
  return 'text-amber-600 dark:text-amber-400'
}
</script>

<template>
  <!-- Single-monitor iframe embed mode: /#monitor-id or /status/:slug#monitor-id -->
  <div v-if="hashMonitorId && !authLocked" class="mx-auto max-w-3xl p-4">
    <NCard v-if="loading" size="small" :bordered="true">
      <NSkeleton text :repeat="2" />
    </NCard>
    <NAlert v-else-if="!embeddedMonitor" type="error" :bordered="true">
      {{ t('status.monitorNotFound', { id: hashMonitorId }) }}
    </NAlert>
    <NCard v-else size="small" :bordered="true">
      <PublicMonitorCard :monitor="embeddedMonitor" />
    </NCard>
  </div>

  <!-- Full Status Page -->
  <div v-else class="flex min-h-screen flex-col">
    <AppHeader
      :title="payload?.page.title || 'UptimEdge'"
      :logo-url="payload?.page.logoUrl"
      :links="payload?.page.links"
      :home-to="slug ? `/s/${slug}` : route.path.startsWith('/s') ? '/s' : '/'"
      :incidents-to="slug ? `/s/${slug}/incidents` : route.path.startsWith('/s') ? '/s/incidents' : '/incidents'"
      :refreshing="refreshing"
      :show-refresh="!authLocked && Boolean(payload)"
      @refresh="loadStatusPage({ silent: true, force: true })"
    />

    <main class="flex-1">
      <PageAuthGate
        v-if="authLocked"
        :slug="authLocked.slug"
        :title="authLocked.title"
        @unlocked="loadStatusPage({ force: true })"
      />

      <div v-else-if="loading" class="mx-auto mt-10 max-w-5xl space-y-4 px-3 sm:px-4">
        <NCard :bordered="true">
          <NSkeleton text :repeat="3" />
        </NCard>
        <NCard :bordered="true">
          <NSkeleton text :repeat="5" />
        </NCard>
      </div>

      <div v-else-if="notFound" class="mx-auto mt-16 max-w-md px-3 text-center sm:px-4">
        <NCard :bordered="true" content-style="padding: 2rem">
          <NEmpty :description="t('status.pageNotFound')">
            <template #icon>
              <AlertCircle class="h-10 w-10 text-slate-400" />
            </template>
            <template #extra>
              <RouterLink to="/" custom v-slot="{ href, navigate }">
                <NButton tag="a" :href="href" secondary @click="navigate">
                  {{ t('common.backHome') }}
                </NButton>
              </RouterLink>
            </template>
          </NEmpty>
        </NCard>
      </div>

      <div v-else-if="errorMsg" class="mx-auto mt-10 max-w-5xl px-3 sm:px-4">
        <NAlert type="error" :bordered="true">
          {{ errorMsg }}
        </NAlert>
      </div>

      <template v-else-if="payload">
        <!-- Empty state -->
        <template v-if="payload.monitors.length === 0">
          <section
            v-if="activeMaintenances.length > 0 || upcomingMaintenances.length > 0"
            class="mx-auto mt-6 max-w-5xl space-y-3 px-3 sm:px-4"
          >
            <MaintenanceCard
              v-for="m in activeMaintenances"
              :key="m.id"
              :maintenance="m"
              :monitor-name-map="monitorNameMap"
            />
            <MaintenanceCard
              v-for="m in upcomingMaintenances"
              :key="m.id"
              :maintenance="m"
              :monitor-name-map="monitorNameMap"
              upcoming
            />
          </section>

          <div class="mx-auto mt-14 max-w-lg px-3 sm:px-4">
            <NCard :bordered="true" content-style="padding: 2rem 1.5rem">
              <NEmpty :description="t('status.noMonitorsTitle')">
                <template #icon>
                  <Activity class="h-8 w-8 text-emerald-500" />
                </template>
                <template #extra>
                  <p class="text-sm text-slate-500 dark:text-slate-400">
                    {{ t('status.noMonitorsDesc') }}
                  </p>
                </template>
              </NEmpty>
            </NCard>
          </div>
        </template>

        <template v-else>
          <!-- Hero Summary Banner -->
          <section class="mx-auto mt-5 max-w-5xl px-3 sm:mt-8 sm:px-4">
            <NCard :bordered="true" class="text-center">
              <div class="py-1 sm:py-2">
                <div
                  class="mx-auto mb-3.5 flex h-14 w-14 items-center justify-center rounded-2xl"
                  :class="{
                    'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400': heroKind === 'up',
                    'bg-amber-500/12 text-amber-600 dark:text-amber-400': heroKind === 'partial',
                    'bg-sky-500/12 text-sky-600 dark:text-sky-400': heroKind === 'maintenance',
                    'bg-red-500/12 text-red-600 dark:text-red-400': heroKind === 'down',
                    'bg-slate-500/10 text-slate-500 dark:text-slate-400': heroKind === 'empty',
                  }"
                >
                  <CheckCircle2 v-if="heroKind === 'up'" class="h-8 w-8" />
                  <AlertTriangle v-else-if="heroKind === 'maintenance'" class="h-8 w-8" />
                  <Clock v-else-if="heroKind === 'empty'" class="h-8 w-8" />
                  <AlertCircle v-else class="h-8 w-8" />
                </div>

                <h1
                  class="text-xl font-bold tracking-tight text-slate-900 sm:text-3xl dark:text-slate-50"
                >
                  {{ heroTitle }}
                </h1>

                <p
                  v-if="payload.page.description"
                  class="mx-auto mt-2 max-w-xl text-sm text-slate-500 dark:text-slate-400"
                >
                  {{ payload.page.description }}
                </p>

                <RelativeTimeTicker
                  v-if="payload.summary.lastCheckedAt > 0"
                  :timestamp="payload.summary.lastCheckedAt"
                />

                <div v-if="upcomingMaintenances.length > 0" class="mt-3">
                  <NButton size="tiny" secondary round @click="expandUpcoming = !expandUpcoming">
                    <span>
                      {{
                        t(
                          'status.upcomingMaintenance',
                          { count: upcomingMaintenances.length },
                          upcomingMaintenances.length
                        )
                      }}
                    </span>
                    <ChevronUp v-if="expandUpcoming" class="ml-1 h-3.5 w-3.5" />
                    <ChevronDown v-else class="ml-1 h-3.5 w-3.5" />
                  </NButton>
                </div>
              </div>
            </NCard>

            <div v-if="expandUpcoming && upcomingMaintenances.length > 0" class="mt-3 space-y-3">
              <MaintenanceCard
                v-for="m in upcomingMaintenances"
                :key="m.id"
                :maintenance="m"
                :monitor-name-map="monitorNameMap"
                upcoming
              />
            </div>

            <div v-if="activeMaintenances.length > 0" class="mt-3 space-y-3">
              <MaintenanceCard
                v-for="m in activeMaintenances"
                :key="m.id"
                :maintenance="m"
                :monitor-name-map="monitorNameMap"
              />
            </div>
          </section>

          <!-- Monitors Section -->
          <section class="mx-auto mt-6 max-w-5xl px-3 sm:px-4">
            <div v-if="displayGroups.length > 0" class="space-y-3.5">
              <NCard
                v-for="group in displayGroups"
                :key="group.name"
                :bordered="true"
                content-style="padding: 0"
              >
                <button
                  type="button"
                  class="flex w-full cursor-pointer items-center justify-between gap-2 px-3.5 py-3.5 text-left transition hover:bg-slate-50/70 sm:px-5 sm:py-4 dark:hover:bg-white/[0.02]"
                  :class="
                    expandedGroups.includes(group.name) ? 'rounded-t-[14px]' : 'rounded-[14px]'
                  "
                  @click="toggleGroup(group.name)"
                >
                  <span
                    class="min-w-0 flex-1 truncate font-semibold text-slate-900 dark:text-slate-100"
                    >{{ group.name }}</span
                  >
                  <div class="flex shrink-0 items-center gap-2 sm:gap-3">
                    <span
                      class="tabular-nums text-xs font-semibold"
                      :class="groupStatusClass(group.items)"
                    >
                      {{ groupOperationalCount(group.items) }}/{{ group.items.length }}
                      {{ t('status.operational') }}
                    </span>
                    <ChevronDown
                      class="h-4 w-4 text-slate-400 transition-transform duration-200"
                      :class="{ 'rotate-180': expandedGroups.includes(group.name) }"
                    />
                  </div>
                </button>

                <div
                  v-show="expandedGroups.includes(group.name)"
                  class="divide-y divide-slate-200/70 border-t border-slate-200/70 px-3.5 py-1.5 sm:px-5 sm:py-2 dark:divide-white/10 dark:border-white/10"
                >
                  <PublicMonitorCard v-for="mon in group.items" :key="mon.id" :monitor="mon" />
                </div>
              </NCard>
            </div>

            <NCard v-else :bordered="true" content-style="padding: 0">
              <div
                class="divide-y divide-slate-200/70 px-3.5 py-1.5 sm:px-5 sm:py-2 dark:divide-white/10"
              >
                <PublicMonitorCard v-for="mon in payload.monitors" :key="mon.id" :monitor="mon" />
              </div>
            </NCard>
          </section>
        </template>
      </template>
    </main>

    <AppFooter
      :custom-footer="payload?.page.customFooter"
      :show-powered-by="payload?.page.showPoweredBy ?? true"
    />
  </div>
</template>
