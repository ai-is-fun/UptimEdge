<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Check, Download, Trash2, Upload } from '@lucide/vue'
import { NButton, NCard, NCheckbox, NInputNumber, NSelect, NTag } from 'naive-ui'
import { exportBackup, importBackup } from '@/api'
import WebDavBackupCard from '@/components/admin/WebDavBackupCard.vue'
import { useAdminFeedback } from '@/composables/useAdminFeedback'
import { useDashboardStore } from '@/stores'
import { buildTimezoneOptions } from '@/utils/timezones'

const { t } = useI18n()
const toast = useAdminFeedback()
const dashboardStore = useDashboardStore()

const savingSettings = ref(false)
const exportingBackup = ref(false)
const includeSecretsOnExport = ref(false)
const importFileInput = ref<HTMLInputElement | null>(null)

const timezoneOptions = computed(() => buildTimezoneOptions(dashboardStore.settings.timezone))

const defaultNotificationChannelOptions = computed(() =>
  dashboardStore.notificationChannels.map((ch) => ({
    label: ch.active
      ? `${ch.name} (${ch.type})`
      : `${ch.name} (${ch.type}) · ${t('common.disabled')}`,
    value: ch.id,
  }))
)

async function saveGlobalSettings() {
  savingSettings.value = true
  try {
    await dashboardStore.saveSettings({
      timezone: dashboardStore.settings.timezone,
      heartbeatRetentionDays: dashboardStore.settings.heartbeatRetentionDays,
      defaultStatusPageSlug: dashboardStore.settings.defaultStatusPageSlug,
      defaultNotificationChannelIds: dashboardStore.settings.defaultNotificationChannelIds,
    })
    toast.success(t('admin.toast.settingsSaved'))
  } catch (e: unknown) {
    toast.error(e instanceof Error ? e.message : t('admin.toast.saveFailed'))
  } finally {
    savingSettings.value = false
  }
}

async function handleExportBackup() {
  exportingBackup.value = true
  try {
    const text = await exportBackup(includeSecretsOnExport.value)
    const blob = new Blob([text], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `uptimedge-backup-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(url)
    toast.success(t('admin.toast.exportSuccess'))
  } catch {
    toast.error(t('admin.toast.exportFailed'))
  } finally {
    exportingBackup.value = false
  }
}

async function handleImportFile(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0]
  if (!file) return
  try {
    const text = await file.text()
    const parsed = JSON.parse(text)
    await importBackup(parsed)
    toast.success(t('admin.toast.importSuccess'))
    await dashboardStore.loadDashboard()
  } catch (err: unknown) {
    toast.error(
      t('admin.toast.importFailed', {
        reason: err instanceof Error ? err.message : String(err),
      })
    )
  } finally {
    if (importFileInput.value) importFileInput.value.value = ''
  }
}

async function handleClearAllHeartbeats() {
  if (
    !(await toast.confirm({
      title: t('admin.confirm.clearAllHistoryTitle'),
      content: t('admin.confirm.clearAllHistory'),
      positiveText: t('admin.clearHistory'),
    }))
  ) {
    return
  }
  try {
    await dashboardStore.clearAllHistory()
    toast.success(t('admin.toast.allHistoryCleared'))
  } catch (e: unknown) {
    toast.error(e instanceof Error ? e.message : t('admin.toast.operationFailed'))
  }
}
</script>

<template>
  <div class="mx-auto max-w-3xl space-y-5">
    <NCard :title="t('admin.settings.globalTitle')" :bordered="true">
      <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div class="min-w-0">
          <label class="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
            {{ t('admin.settings.timezoneLabel') }}
          </label>
          <NSelect
            v-model:value="dashboardStore.settings.timezone"
            filterable
            :options="timezoneOptions"
            :placeholder="t('admin.settings.timezonePlaceholder')"
            data-testid="timezone-select"
            class="w-full"
          />
        </div>
        <div class="min-w-0">
          <label class="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
            {{ t('admin.settings.retentionLabel') }}
          </label>
          <NInputNumber
            v-model:value="dashboardStore.settings.heartbeatRetentionDays"
            :min="1"
            :max="90"
            :precision="0"
            class="w-full"
          />
        </div>
        <div class="min-w-0 sm:col-span-2">
          <label class="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
            {{ t('admin.settings.defaultNotificationChannelsLabel') }}
          </label>
          <NSelect
            v-model:value="dashboardStore.settings.defaultNotificationChannelIds"
            multiple
            clearable
            filterable
            :options="defaultNotificationChannelOptions"
            :placeholder="t('admin.settings.defaultNotificationChannelsPlaceholder')"
            data-testid="default-notification-channels-select"
            class="w-full"
          />
          <p class="mt-1.5 text-[11px] text-slate-400">
            {{ t('admin.settings.defaultNotificationChannelsHint') }}
          </p>
        </div>
      </div>
      <div class="mt-4 flex justify-end">
        <NButton type="primary" :loading="savingSettings" @click="saveGlobalSettings">
          <template #icon><Check class="h-4 w-4" /></template>
          {{ t('admin.settings.saveSettings') }}
        </NButton>
      </div>
    </NCard>

    <NCard :title="t('admin.settings.secretsTitle')" :bordered="true">
      <p class="text-xs text-slate-500 dark:text-slate-400">
        {{ t('admin.settings.secretsDesc') }}
      </p>
      <div class="mt-3 flex flex-wrap gap-2">
        <NTag type="success" :bordered="false">
          ADMIN_PASSWORD: {{ t('admin.settings.configured') }}
        </NTag>
        <NTag
          :type="dashboardStore.globalSitePasswordSet ? 'success' : 'default'"
          :bordered="false"
        >
          SITE_PASSWORD:
          {{
            dashboardStore.globalSitePasswordSet
              ? t('admin.settings.configured')
              : t('admin.settings.notSet')
          }}
        </NTag>
        <NTag
          v-for="key in dashboardStore.secretKeys"
          :key="key"
          type="info"
          :bordered="false"
          class="font-mono"
        >
          ${{ '{' + key + '}' }}
        </NTag>
      </div>
    </NCard>

    <NCard :title="t('admin.settings.backupTitle')" :bordered="true">
      <p class="text-xs text-slate-500 dark:text-slate-400">
        {{ t('admin.settings.backupDesc') }}
      </p>
      <div class="mt-3 space-y-1.5">
        <NCheckbox v-model:checked="includeSecretsOnExport" data-testid="export-include-secrets">
          {{ t('admin.settings.exportIncludeSecrets') }}
        </NCheckbox>
        <p class="text-[11px] text-slate-400">
          {{ t('admin.settings.exportRedactedHint') }}
        </p>
      </div>
      <div class="mt-4 flex flex-wrap gap-2.5">
        <NButton secondary :loading="exportingBackup" @click="handleExportBackup">
          <template #icon><Download class="h-4 w-4" /></template>
          {{ t('admin.settings.exportJson') }}
        </NButton>
        <NButton secondary @click="importFileInput?.click()">
          <template #icon><Upload class="h-4 w-4" /></template>
          {{ t('admin.settings.importJson') }}
        </NButton>
        <input
          ref="importFileInput"
          type="file"
          accept="application/json"
          class="hidden"
          @change="handleImportFile"
        />
        <NButton type="error" secondary class="sm:ml-auto" @click="handleClearAllHeartbeats">
          <template #icon><Trash2 class="h-4 w-4" /></template>
          {{ t('admin.settings.clearAllHeartbeats') }}
        </NButton>
      </div>
    </NCard>

    <WebDavBackupCard />
  </div>
</template>
