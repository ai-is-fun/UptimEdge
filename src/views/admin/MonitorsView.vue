<script setup lang="ts">
import { computed, defineAsyncComponent, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import type { MonitorRecord } from '@shared/types'
import { NDrawer, NDrawerContent } from 'naive-ui'
import MonitorDetailPane from '@/components/admin/MonitorDetailPane.vue'
import MonitorListPane from '@/components/admin/MonitorListPane.vue'
import { useAdminFeedback } from '@/composables/useAdminFeedback'
import { useViewport } from '@/composables/useViewport'
import { useDashboardStore, useMonitorsStore } from '@/stores'

const MonitorFormModal = defineAsyncComponent(
  () => import('@/components/admin/MonitorFormModal.vue')
)

const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const toast = useAdminFeedback()
const { viewportWidth, isDesktop } = useViewport()
const dashboardStore = useDashboardStore()
const monitorsStore = useMonitorsStore()

const mobileDetailOpen = ref(false)
const mobileDetailDrawerWidth = computed(() => Math.min(680, viewportWidth.value))

const monitorModalOpen = ref(false)
const editingMonitor = ref<MonitorRecord | null>(null)

let refreshTimer: ReturnType<typeof setInterval> | null = null

watch(
  () => route.params.id,
  (rawId) => {
    const id = typeof rawId === 'string' && rawId ? rawId : null
    if (id) {
      if (monitorsStore.selectedMonitorId !== id) {
        monitorsStore.selectMonitor(id)
      }
      if (!isDesktop.value) {
        mobileDetailOpen.value = true
      }
    } else if (!isDesktop.value) {
      mobileDetailOpen.value = false
    }
  }
)

watch(isDesktop, (desktop) => {
  if (desktop) {
    mobileDetailOpen.value = false
  } else if (typeof route.params.id === 'string' && route.params.id) {
    mobileDetailOpen.value = true
  }
})

function onSelectMonitor(id: string) {
  monitorsStore.selectMonitor(id)
  if (!isDesktop.value) {
    mobileDetailOpen.value = true
  }
  if (route.params.id !== id) {
    void router.push({ name: 'admin-monitor-detail', params: { id } })
  }
}

function onMobileDetailDrawerToggle(show: boolean) {
  if (show) {
    mobileDetailOpen.value = true
    return
  }
  mobileDetailOpen.value = false
  if (route.name === 'admin-monitor-detail') {
    void router.push({ name: 'admin-monitors' })
  }
}

function openCreateMonitor() {
  editingMonitor.value = null
  monitorModalOpen.value = true
}

function openEditMonitor(mon: MonitorRecord) {
  editingMonitor.value = mon
  monitorModalOpen.value = true
}

async function onMonitorSaved(mon: MonitorRecord) {
  monitorModalOpen.value = false
  toast.success(t('admin.toast.savedMonitor', { name: mon.name }))
  await monitorsStore.onSaved(mon)
  if (isDesktop.value && route.params.id !== mon.id) {
    void router.replace({ name: 'admin-monitor-detail', params: { id: mon.id } })
  }
}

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

async function handleCheckSingle(id: string) {
  try {
    await monitorsStore.checkSingle(id)
    toast.success(t('admin.toast.monitorCheckFinished'))
  } catch (e: unknown) {
    toast.error(e instanceof Error ? e.message : t('admin.toast.checkFailed'))
  }
}

async function handleTogglePause(mon: MonitorRecord) {
  try {
    const wasActive = mon.active
    await monitorsStore.togglePause(mon)
    toast.success(
      t(wasActive ? 'admin.toast.pausedMonitor' : 'admin.toast.resumedMonitor', {
        name: mon.name,
      })
    )
  } catch (e: unknown) {
    toast.error(e instanceof Error ? e.message : t('admin.toast.operationFailed'))
  }
}

async function handleTogglePin(mon: MonitorRecord) {
  const nextPinned = !mon.pinned
  try {
    await monitorsStore.pinMonitor(mon)
    toast.success(
      t(nextPinned ? 'admin.toast.pinnedMonitor' : 'admin.toast.unpinnedMonitor', {
        name: mon.name,
      })
    )
  } catch {
    toast.error(t('admin.toast.orderSaveFailed'))
  }
}

async function handleClone(id: string) {
  try {
    const cloned = await monitorsStore.clone(id)
    toast.success(t('admin.toast.clonedMonitor', { name: cloned.name }))
    void router.push({ name: 'admin-monitor-detail', params: { id: cloned.id } })
  } catch (e: unknown) {
    toast.error(e instanceof Error ? e.message : t('admin.toast.operationFailed'))
  }
}

async function handleClearHistory(mon: MonitorRecord) {
  if (
    !(await toast.confirm({
      title: t('admin.confirm.clearMonitorHistoryTitle'),
      content: t('admin.confirm.clearMonitorHistory', { name: mon.name }),
      positiveText: t('admin.clearHistory'),
    }))
  ) {
    return
  }
  try {
    await monitorsStore.clearHistory(mon.id)
    toast.success(t('admin.toast.historyCleared'))
  } catch (e: unknown) {
    toast.error(e instanceof Error ? e.message : t('admin.toast.operationFailed'))
  }
}

async function handleRemoveMonitor(mon: MonitorRecord) {
  if (
    !(await toast.confirm({
      title: t('admin.confirm.deleteMonitorTitle'),
      content: t('admin.confirm.deleteMonitor', { name: mon.name }),
      positiveText: t('admin.delete'),
    }))
  ) {
    return
  }
  try {
    await monitorsStore.remove(mon.id)
    toast.success(t('admin.toast.deletedMonitor', { name: mon.name }))
    if (!isDesktop.value) {
      mobileDetailOpen.value = false
      if (route.name === 'admin-monitor-detail') {
        void router.replace({ name: 'admin-monitors' })
      }
    } else if (route.params.id === mon.id) {
      const nextId = monitorsStore.selectedMonitorId
      if (nextId) {
        void router.replace({ name: 'admin-monitor-detail', params: { id: nextId } })
      } else {
        void router.replace({ name: 'admin-monitors' })
      }
    }
  } catch (e: unknown) {
    toast.error(e instanceof Error ? e.message : t('admin.toast.operationFailed'))
  }
}

async function copyText(str: string) {
  await navigator.clipboard.writeText(str)
  toast.success(t('admin.copied'))
}

onMounted(() => {
  const paramId = typeof route.params.id === 'string' && route.params.id ? route.params.id : null
  if (paramId) {
    monitorsStore.selectMonitor(paramId)
    if (!isDesktop.value) {
      mobileDetailOpen.value = true
    }
  } else if (
    isDesktop.value &&
    !monitorsStore.selectedMonitorId &&
    dashboardStore.monitors.length > 0
  ) {
    monitorsStore.selectMonitor(dashboardStore.monitors[0].id)
  }

  refreshTimer = setInterval(() => {
    if (document.visibilityState === 'visible') {
      void dashboardStore.loadDashboard({ silent: true })
    }
  }, 30_000)
})

onUnmounted(() => {
  if (refreshTimer) {
    clearInterval(refreshTimer)
    refreshTimer = null
  }
  monitorsStore.abortDetailRequest()
})
</script>

<template>
  <div>
    <div v-if="!isDesktop" class="mb-3 flex items-center justify-between">
      <h2 class="text-base font-bold">{{ t('admin.tabs.monitors') }}</h2>
    </div>

    <div class="grid gap-5 lg:grid-cols-12">
      <MonitorListPane
        @create="openCreateMonitor"
        @select="onSelectMonitor"
        @run-all-checks="handleRunAllChecks"
      />

      <!-- Right Detail Pane (Desktop) -->
      <section v-if="isDesktop" data-testid="monitor-detail-pane" class="min-w-0 lg:col-span-8">
        <MonitorDetailPane
          :detail="monitorsStore.selectedDetail"
          :loading="monitorsStore.loadingDetail"
          :checking-single="monitorsStore.checkingSingle"
          :selected-monitor-id="monitorsStore.selectedMonitorId"
          :channels="dashboardStore.notificationChannels"
          :default-notification-channel-ids="dashboardStore.settings.defaultNotificationChannelIds"
          @create="openCreateMonitor"
          @check="handleCheckSingle"
          @toggle-pause="handleTogglePause"
          @toggle-pin="handleTogglePin"
          @edit="openEditMonitor"
          @clone="handleClone"
          @clear-history="handleClearHistory"
          @delete="handleRemoveMonitor"
          @copy="copyText"
        />
      </section>
    </div>

    <!-- Mobile / Tablet Monitor Detail Drawer -->
    <NDrawer
      v-if="!isDesktop"
      :show="mobileDetailOpen"
      placement="right"
      :width="mobileDetailDrawerWidth"
      :auto-focus="false"
      @update:show="onMobileDetailDrawerToggle"
    >
      <NDrawerContent
        :title="t('admin.monitors.detailTitle')"
        closable
        :native-scrollbar="false"
        data-testid="mobile-detail-drawer"
      >
        <MonitorDetailPane
          :detail="monitorsStore.selectedDetail"
          :loading="monitorsStore.loadingDetail"
          :checking-single="monitorsStore.checkingSingle"
          :selected-monitor-id="monitorsStore.selectedMonitorId"
          :channels="dashboardStore.notificationChannels"
          :default-notification-channel-ids="dashboardStore.settings.defaultNotificationChannelIds"
          in-drawer
          @create="openCreateMonitor"
          @check="handleCheckSingle"
          @toggle-pause="handleTogglePause"
          @toggle-pin="handleTogglePin"
          @edit="openEditMonitor"
          @clone="handleClone"
          @clear-history="handleClearHistory"
          @delete="handleRemoveMonitor"
          @copy="copyText"
        />
      </NDrawerContent>
    </NDrawer>

    <MonitorFormModal
      v-if="monitorModalOpen"
      :open="monitorModalOpen"
      :monitor="editingMonitor"
      :channels="dashboardStore.notificationChannels"
      :default-notification-channel-ids="dashboardStore.settings.defaultNotificationChannelIds"
      :secret-keys="dashboardStore.secretKeys"
      :groups="dashboardStore.existingGroups"
      @close="monitorModalOpen = false"
      @saved="onMonitorSaved"
    />
  </div>
</template>
