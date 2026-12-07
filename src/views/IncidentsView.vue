<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { AlertCircle, CalendarCheck2, ChevronLeft, ChevronRight } from '@lucide/vue'
import { NAlert, NButton, NCard, NEmpty, NSelect, NSkeleton } from 'naive-ui'
import type { PublicIncidentsResponse } from '@shared/types'
import { ApiError, fetchIncidentsPage, isStatusAuthError } from '@/api'
import AppFooter from '@/components/AppFooter.vue'
import AppHeader from '@/components/AppHeader.vue'
import MaintenanceCard from '@/components/MaintenanceCard.vue'
import PageAuthGate from '@/components/PageAuthGate.vue'

const route = useRoute()
const { t } = useI18n()

const slug = computed(() => (route.params.slug ? String(route.params.slug) : ''))

const loading = ref(true)
const notFound = ref(false)
const errorMsg = ref('')
const authLocked = ref<{ slug: string; title: string } | null>(null)
const payload = ref<PublicIncidentsResponse | null>(null)

function getMonthFromHash(): string {
  const hash = window.location.hash.replace(/^#/, '')
  if (/^\d{4}-\d{2}/.test(hash)) return hash.slice(0, 7)
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
}

const selectedMonth = ref(getMonthFromHash())
const selectedMonitor = ref('')

const monitorFilterOptions = computed(() => [
  { label: t('incidents.allMonitors'), value: '' },
  ...(payload.value?.monitors ?? []).map((m) => ({ label: m.name, value: m.id })),
])

function onHashChange() {
  selectedMonth.value = getMonthFromHash()
}

async function load() {
  loading.value = true
  notFound.value = false
  errorMsg.value = ''
  try {
    const data = await fetchIncidentsPage(slug.value || undefined)
    authLocked.value = null
    payload.value = data
  } catch (err: unknown) {
    if (isStatusAuthError(err)) {
      payload.value = null
      authLocked.value = {
        slug: err.body.slug || slug.value || 'default',
        title: err.body.title || 'UptimEdge',
      }
      return
    }
    if (err instanceof ApiError && err.status === 404) {
      authLocked.value = null
      notFound.value = true
      payload.value = null
      return
    }
    errorMsg.value = err instanceof Error ? err.message : String(err)
  } finally {
    loading.value = false
  }
}

onMounted(() => {
  window.addEventListener('hashchange', onHashChange)
  void load()
})

watch(slug, () => {
  void load()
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
      :home-to="slug ? `/s/${slug}` : route.path.startsWith('/s') ? '/s' : '/'"
      :incidents-to="slug ? `/s/${slug}/incidents` : route.path.startsWith('/s') ? '/s/incidents' : '/incidents'"
    />

    <main class="flex-1">
      <PageAuthGate
        v-if="authLocked"
        :slug="authLocked.slug"
        :title="authLocked.title"
        @unlocked="load"
      />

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

      <section v-else class="mx-auto mt-6 max-w-5xl px-3 sm:mt-8 sm:px-4">
        <div class="mb-5 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <h1 class="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            {{ t('incidents.title') }}
          </h1>

          <div class="w-full min-w-0 sm:w-64">
            <NSelect
              v-model:value="selectedMonitor"
              :options="monitorFilterOptions"
              :aria-label="t('status.filterMonitor')"
              data-testid="incidents-monitor-filter"
            />
          </div>
        </div>

        <NCard v-if="loading" :bordered="true">
          <NSkeleton text :repeat="4" />
        </NCard>

        <NCard
          v-else-if="filtered.length === 0"
          :bordered="true"
          content-style="padding: 2rem 1.5rem"
        >
          <NEmpty :description="t('incidents.noIncidentsTitle')">
            <template #icon>
              <CalendarCheck2 class="h-7 w-7 text-emerald-500" />
            </template>
            <template #extra>
              <p class="text-sm text-slate-500 dark:text-slate-400">
                {{ t('incidents.noIncidentsDesc') }}
              </p>
            </template>
          </NEmpty>
        </NCard>

        <div v-else class="space-y-3">
          <MaintenanceCard
            v-for="item in filtered"
            :key="item.id"
            :maintenance="item"
            :monitor-name-map="monitorNameMap"
          />
        </div>

        <div class="mt-6 flex items-center justify-between gap-2">
          <NButton size="small" secondary @click="shiftMonth(-1)">
            <template #icon><ChevronLeft class="h-4 w-4" /></template>
            {{ t('incidents.prevMonth') }}
          </NButton>

          <span
            class="tabular-nums shrink-0 text-sm font-semibold text-slate-800 sm:text-base dark:text-slate-200"
          >
            {{ selectedMonth }}
          </span>

          <NButton size="small" secondary icon-placement="right" @click="shiftMonth(1)">
            <template #icon><ChevronRight class="h-4 w-4" /></template>
            {{ t('incidents.nextMonth') }}
          </NButton>
        </div>
      </section>
    </main>

    <AppFooter
      :custom-footer="payload?.page.customFooter"
      :show-powered-by="payload?.page.showPoweredBy ?? true"
    />
  </div>
</template>
