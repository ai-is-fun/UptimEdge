<script setup lang="ts">
import { defineAsyncComponent, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { CalendarClock, Plus, Trash2 } from '@lucide/vue'
import type { MaintenanceRecord } from '@shared/types'
import { NButton, NCard, NEmpty, NTag } from 'naive-ui'
import { useAdminFeedback } from '@/composables/useAdminFeedback'
import { useDashboardStore } from '@/stores'
import { formatDateTime } from '@/utils/time'

const MaintenanceFormModal = defineAsyncComponent(
  () => import('@/components/admin/MaintenanceFormModal.vue')
)

const { t, locale } = useI18n()
const toast = useAdminFeedback()
const dashboardStore = useDashboardStore()

const modalOpen = ref(false)
const editingMaint = ref<MaintenanceRecord | null>(null)

function openCreate() {
  editingMaint.value = null
  modalOpen.value = true
}

function openEdit(m: MaintenanceRecord) {
  editingMaint.value = m
  modalOpen.value = true
}

async function onSaved() {
  modalOpen.value = false
  toast.success(t('admin.toast.savedMaintenance'))
  await dashboardStore.loadDashboard({ silent: true })
}

async function removeMaint(m: MaintenanceRecord) {
  if (
    !(await toast.confirm({
      title: t('admin.confirm.deleteMaintenanceTitle'),
      content: t('admin.confirm.deleteMaintenance', { title: m.title }),
      positiveText: t('admin.delete'),
    }))
  ) {
    return
  }
  try {
    await dashboardStore.removeMaintenance(m.id)
    toast.success(t('admin.toast.deletedMaintenance'))
  } catch (e: unknown) {
    toast.error(e instanceof Error ? e.message : t('admin.toast.operationFailed'))
  }
}

function maintStatus(m: MaintenanceRecord): 'active' | 'upcoming' | 'ended' {
  const now = Math.floor(Date.now() / 1000)
  if (m.startAt > now) return 'upcoming'
  if (m.endAt !== null && m.endAt < now) return 'ended'
  return 'active'
}
</script>

<template>
  <div class="space-y-4">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div class="min-w-0">
        <h2 class="text-lg font-bold">{{ t('admin.tabs.maintenances') }}</h2>
        <p class="text-xs text-slate-500 dark:text-slate-400">
          {{ t('admin.maintenances.subtitle') }}
        </p>
      </div>
      <NButton type="primary" @click="openCreate">
        <template #icon><Plus class="h-4 w-4" /></template>
        {{ t('admin.maintenances.schedule') }}
      </NButton>
    </div>

    <NCard v-if="dashboardStore.maintenances.length === 0" :bordered="true">
      <NEmpty :description="t('admin.maintenances.empty')">
        <template #icon><CalendarClock class="h-8 w-8" /></template>
      </NEmpty>
    </NCard>

    <div v-else class="space-y-3">
      <NCard v-for="m in dashboardStore.maintenances" :key="m.id" size="small" :bordered="true">
        <div class="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div class="min-w-0">
            <div class="flex flex-wrap items-center gap-2">
              <h3 class="min-w-0 break-words font-semibold">{{ m.title }}</h3>
              <NTag
                size="small"
                round
                :bordered="false"
                :type="
                  maintStatus(m) === 'active'
                    ? 'warning'
                    : maintStatus(m) === 'upcoming'
                      ? 'info'
                      : 'default'
                "
              >
                {{
                  t(
                    maintStatus(m) === 'active'
                      ? 'admin.maintenances.statusActive'
                      : maintStatus(m) === 'upcoming'
                        ? 'admin.maintenances.statusUpcoming'
                        : 'admin.maintenances.statusEnded'
                  )
                }}
              </NTag>
            </div>
            <p class="mt-1 break-words text-xs text-slate-500 dark:text-slate-400">
              {{ m.body }}
            </p>
            <div
              class="tabular-nums mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-400"
            >
              <span
                >{{ t('admin.maintenances.start') }}: {{ formatDateTime(m.startAt, locale) }}</span
              >
              <span>
                {{ t('admin.maintenances.end') }}:
                {{ m.endAt ? formatDateTime(m.endAt, locale) : t('admin.maintenances.ongoing') }}
              </span>
              <span v-if="m.monitorIds.length > 0">
                {{ t('admin.maintenances.monitors') }}:
                {{ m.monitorIds.map((id) => dashboardStore.monitorNameMap[id] || id).join(', ') }}
              </span>
            </div>
          </div>
          <div class="flex shrink-0 items-center gap-1.5">
            <NButton size="tiny" secondary @click="openEdit(m)">{{ t('admin.edit') }}</NButton>
            <NButton
              size="tiny"
              secondary
              type="error"
              :aria-label="t('admin.delete')"
              @click="removeMaint(m)"
            >
              <Trash2 class="h-3.5 w-3.5" />
            </NButton>
          </div>
        </div>
      </NCard>
    </div>

    <MaintenanceFormModal
      v-if="modalOpen"
      :open="modalOpen"
      :maintenance="editingMaint"
      :monitors="dashboardStore.monitors"
      :status-pages="dashboardStore.statusPages"
      @close="modalOpen = false"
      @saved="onSaved"
    />
  </div>
</template>
