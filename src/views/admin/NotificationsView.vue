<script setup lang="ts">
import { computed, defineAsyncComponent, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { Bell, Check, Plus, Trash2 } from '@lucide/vue'
import type { NotificationChannel } from '@shared/types'
import { NButton, NCard, NEmpty, NSelect, NTag } from 'naive-ui'
import { useAdminFeedback } from '@/composables/useAdminFeedback'
import { useDashboardStore } from '@/stores'

const NotificationFormModal = defineAsyncComponent(
  () => import('@/components/admin/NotificationFormModal.vue')
)

const { t } = useI18n()
const toast = useAdminFeedback()
const dashboardStore = useDashboardStore()

const modalOpen = ref(false)
const editingChannel = ref<NotificationChannel | null>(null)

const selectedDefaultChannelIds = ref<string[]>([])
const savingDefaults = ref(false)

watch(
  () => dashboardStore.settings.defaultNotificationChannelIds,
  (ids) => {
    selectedDefaultChannelIds.value = [...(ids ?? [])]
  },
  { immediate: true }
)

const defaultChannelOptions = computed(() =>
  dashboardStore.notificationChannels.map((ch) => ({
    label: ch.active
      ? `${ch.name} (${ch.type})`
      : `${ch.name} (${ch.type}) · ${t('common.disabled')}`,
    value: ch.id,
  }))
)

async function saveGlobalDefaults() {
  savingDefaults.value = true
  try {
    await dashboardStore.saveSettings({
      defaultNotificationChannelIds: selectedDefaultChannelIds.value,
    })
    toast.success(t('admin.toast.settingsSaved'))
  } catch (e: unknown) {
    toast.error(e instanceof Error ? e.message : t('admin.toast.saveFailed'))
  } finally {
    savingDefaults.value = false
  }
}

function openCreate() {
  editingChannel.value = null
  modalOpen.value = true
}

function openEdit(ch: NotificationChannel) {
  editingChannel.value = ch
  modalOpen.value = true
}

async function onSaved(ch: NotificationChannel) {
  modalOpen.value = false
  toast.success(t('admin.toast.savedChannel', { name: ch.name }))
  await dashboardStore.loadDashboard({ silent: true })
}

async function removeChannel(ch: NotificationChannel) {
  if (
    !(await toast.confirm({
      title: t('admin.confirm.deleteChannelTitle'),
      content: t('admin.confirm.deleteChannel', { name: ch.name }),
      positiveText: t('admin.delete'),
    }))
  ) {
    return
  }
  try {
    await dashboardStore.removeNotificationChannel(ch.id)
    toast.success(t('admin.toast.deletedChannel'))
  } catch (e: unknown) {
    toast.error(e instanceof Error ? e.message : t('admin.toast.operationFailed'))
  }
}
</script>

<template>
  <div class="space-y-4">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div class="min-w-0">
        <h2 class="text-lg font-bold">{{ t('admin.tabs.notifications') }}</h2>
        <p class="text-xs text-slate-500 dark:text-slate-400">
          {{ t('admin.notifications.subtitle') }}
        </p>
      </div>
      <NButton type="primary" @click="openCreate">
        <template #icon><Plus class="h-4 w-4" /></template>
        {{ t('admin.notifications.newChannel') }}
      </NButton>
    </div>

    <NCard v-if="dashboardStore.notificationChannels.length > 0" size="small" :bordered="true">
      <div class="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div class="min-w-0 flex-1 space-y-1.5">
          <div class="text-sm font-semibold">
            {{ t('admin.notifications.globalDefaultTitle') }}
          </div>
          <p class="text-xs text-slate-500 dark:text-slate-400">
            {{ t('admin.notifications.globalDefaultDesc') }}
          </p>
          <NSelect
            v-model:value="selectedDefaultChannelIds"
            multiple
            clearable
            filterable
            :options="defaultChannelOptions"
            :placeholder="t('admin.notifications.globalDefaultPlaceholder')"
            data-testid="notifications-global-default-select"
            class="w-full"
          />
        </div>
        <NButton
          type="primary"
          size="small"
          :loading="savingDefaults"
          class="shrink-0"
          @click="saveGlobalDefaults"
        >
          <template #icon><Check class="h-3.5 w-3.5" /></template>
          {{ t('admin.notifications.saveGlobalDefault') }}
        </NButton>
      </div>
    </NCard>

    <NCard v-if="dashboardStore.notificationChannels.length === 0" :bordered="true">
      <NEmpty :description="t('admin.notifications.empty')">
        <template #icon><Bell class="h-8 w-8" /></template>
        <template #extra>
          <NButton type="primary" @click="openCreate">
            <template #icon><Plus class="h-4 w-4" /></template>
            {{ t('admin.notifications.addFirst') }}
          </NButton>
        </template>
      </NEmpty>
    </NCard>

    <div v-else class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      <NCard
        v-for="ch in dashboardStore.notificationChannels"
        :key="ch.id"
        size="small"
        :bordered="true"
      >
        <div class="flex items-center justify-between gap-2">
          <h3 class="min-w-0 truncate font-semibold">{{ ch.name }}</h3>
          <NTag size="small" :bordered="false" class="shrink-0 font-mono uppercase">
            {{ ch.type }}
          </NTag>
        </div>
        <div class="mt-2 flex flex-wrap gap-1.5">
          <NTag size="small" round :type="ch.active ? 'success' : 'default'" :bordered="false">
            {{ ch.active ? t('common.active') : t('common.disabled') }}
          </NTag>
          <NTag v-if="ch.isDefault" size="small" round type="info" :bordered="false">
            {{ t('admin.notifications.defaultForNew') }}
          </NTag>
        </div>
        <template #action>
          <div class="flex items-center justify-end gap-1.5">
            <NButton size="tiny" secondary @click="openEdit(ch)">
              {{ t('admin.notifications.editAndTest') }}
            </NButton>
            <NButton
              size="tiny"
              secondary
              type="error"
              :aria-label="t('admin.delete')"
              @click="removeChannel(ch)"
            >
              <Trash2 class="h-3.5 w-3.5" />
            </NButton>
          </div>
        </template>
      </NCard>
    </div>

    <NotificationFormModal
      v-if="modalOpen"
      :open="modalOpen"
      :channel="editingChannel"
      :secret-keys="dashboardStore.secretKeys"
      :default-new-as-global="dashboardStore.settings.defaultNotificationChannelIds.length === 0"
      @close="modalOpen = false"
      @saved="onSaved"
    />
  </div>
</template>
