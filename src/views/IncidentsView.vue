<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { CalendarCheck2, ChevronLeft, ChevronRight } from '@lucide/vue'
import type { PublicStatusPageResponse } from '@shared/types'
import AppHeader from '@/components/AppHeader.vue'
import AppFooter from '@/components/AppFooter.vue'
import PageAuthGate from '@/components/PageAuthGate.vue'
import MaintenanceCard from '@/components/MaintenanceCard.vue'

const route = useRoute()
const { t } = useI18n()

const slug = computed(() => (route.params.slug ? String(route.params.slug) : ''))

const loading = ref(true)
const authLocked = ref<{ slug: string; title: string } | null>(null)
const payload = ref<PublicStatusPageResponse | null>(null)

function getMonthFromHash(): string {
  const hash = window.location.hash.replace(/^#/, '')
  if (/^\d{4}-\d{2}/.test(hash)) return hash.slice(0, 7)
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
}

const selectedMonth = ref(getMonthFromHash())
const selectedMonitor = ref('')

function onHashChange() {
  selectedMonth.value = getMonthFromHash()
}

async function load() {
  loading.value = true
  try {
    const endpoint = slug.value ? `/api/status/${encodeURIComponent(slug.value)}` : '/api/status'
    const resp = await fetch(endpoint, {
      headers: { 'X-UptimEdge-UI': '1' },
      credentials: 'same-origin',
    })
    if (resp.status === 401) {
      const data = (await resp.json().catch(() => ({}))) as { slug?: string; title?: string }
      authLocked.value = { slug: data.slug || slug.value || 'default', title: data.title || 'UptimEdge' }
      return
    }
    if (resp.ok) {
      authLocked.value = null
      payload.value = (await resp.json()) as PublicStatusPageResponse
    }
  } finally {
    loading.value = false
  }
}

onMounted(() => {
  window.addEventListener('hashchange', onHashChange)
  load()
})

watch(slug, () => {
  load()
})

onUnmounted(() => {
  window.removeEventListener('hashchange', onHashChange)
})

function shiftMonth(delta: number) {
  const [y, m] = selectedMonth.value.split('-').map(Number)
  const d = new Date(y, m - 1 + delta, 1)
  const next = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
  selectedMonth.value = next
  window.location.hash = next
}

const monitorNameMap = computed(() => {
  const out: Record<string, string> = {}
  for (const m of payload.value?.monitors ?? []) out[m.id] = m.name
  return out
})

const filtered = computed(() => {
  return (payload.value?.maintenances ?? [])
    .filter((m) => {
      const d = new Date(m.startAt * 1000)
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
      if (key !== selectedMonth.value) return false
      if (selectedMonitor.value) return m.monitorIds.includes(selectedMonitor.value)
      return true
    })
    .sort((a, b) => b.startAt - a.startAt)
})
</script>

<template>
  <div class="flex min-h-screen flex-col">
    <AppHeader
      :title="payload?.page.title || 'UptimEdge'"
      :logo-url="payload?.page.logoUrl"
      :links="payload?.page.links"
      :home-to="slug ? `/s/${slug}` : '/'"
      :incidents-to="slug ? `/s/${slug}/incidents` : '/incidents'"
    />

    <main class="flex-1">
      <PageAuthGate
        v-if="authLocked"
        :slug="authLocked.slug"
        :title="authLocked.title"
        @unlocked="load"
      />

      <section v-else class="mx-auto mt-6 max-w-5xl px-3 sm:mt-8 sm:px-4">
        <div class="mb-5 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <h1 class="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            {{ t('incidents.title') }}
          </h1>

          <select v-model="selectedMonitor" class="input-base sm:max-w-xs" :aria-label="t('status.filterMonitor')">
            <option value="">{{ t('incidents.allMonitors') }}</option>
            <option v-for="m in payload?.monitors ?? []" :key="m.id" :value="m.id">
              {{ m.name }}
            </option>
          </select>
        </div>

        <div v-if="loading" class="surface-card h-44 animate-pulse rounded-2xl" />

        <div v-else-if="filtered.length === 0" class="surface-card rounded-2xl p-8 text-center sm:p-10">
          <div
            class="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-500/12 text-emerald-600 dark:text-emerald-400"
          >
            <CalendarCheck2 class="h-5 w-5" />
          </div>
          <h2 class="text-base font-semibold text-slate-900 dark:text-slate-100">
            {{ t('incidents.noIncidentsTitle') }}
          </h2>
          <p class="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {{ t('incidents.noIncidentsDesc') }}
          </p>
        </div>

        <div v-else class="space-y-3">
          <MaintenanceCard
            v-for="item in filtered"
            :key="item.id"
            :maintenance="item"
            :monitor-name-map="monitorNameMap"
          />
        </div>

        <div class="mt-6 flex items-center justify-between gap-2">
          <button
            type="button"
            class="btn-secondary whitespace-nowrap !px-2.5 !py-1.5 text-xs sm:!px-3.5 sm:!py-2 sm:text-sm"
            @click="shiftMonth(-1)"
          >
            <ChevronLeft class="h-4 w-4 shrink-0" />
            <span>{{ t('incidents.prevMonth') }}</span>
          </button>

          <span class="tabular-nums shrink-0 text-sm font-semibold text-slate-800 sm:text-base dark:text-slate-200">
            {{ selectedMonth }}
          </span>

          <button
            type="button"
            class="btn-secondary whitespace-nowrap !px-2.5 !py-1.5 text-xs sm:!px-3.5 sm:!py-2 sm:text-sm"
            @click="shiftMonth(1)"
          >
            <span>{{ t('incidents.nextMonth') }}</span>
            <ChevronRight class="h-4 w-4 shrink-0" />
          </button>
        </div>
      </section>
    </main>

    <AppFooter
      :custom-footer="payload?.page.customFooter"
      :show-powered-by="payload?.page.showPoweredBy ?? true"
    />
  </div>
</template>
