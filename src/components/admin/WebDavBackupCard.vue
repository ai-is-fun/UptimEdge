<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { Check, Cloud, CloudDownload, CloudUpload, Plug, RefreshCw, Trash2 } from '@lucide/vue'
import { NButton, NCard, NInput, NInputNumber, NSelect, NTag } from 'naive-ui'
import { useAdminFeedback } from '@/composables/useAdminFeedback'
import { useDashboardStore, useWebDavStore } from '@/stores'
import { formatDateTime } from '@/utils/time'

const { t, locale } = useI18n()
const toast = useAdminFeedback()
const dashboardStore = useDashboardStore()
const webdavStore = useWebDavStore()

const scheduleOptions = computed(() => [
  { label: t('admin.settings.webdavAutoOff'), value: 0 },
  { label: t('admin.settings.webdavAuto6h'), value: 6 },
  { label: t('admin.settings.webdavAuto12h'), value: 12 },
  { label: t('admin.settings.webdavAuto24h'), value: 24 },
  { label: t('admin.settings.webdavAuto168h'), value: 168 },
])

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

async function handleSave() {
  try {
    await webdavStore.saveConfig()
    toast.success(t('admin.toast.webdavSaved'))
  } catch (e: unknown) {
    toast.error(e instanceof Error ? e.message : t('admin.toast.saveFailed'))
  }
}

async function handleTest() {
  try {
    const res = await webdavStore.testConnection()
    toast.success(t('admin.toast.webdavTestSuccess', { status: res.status }))
  } catch (e: unknown) {
    toast.error(
      t('admin.toast.webdavTestFailed', {
        reason: e instanceof Error ? e.message : String(e),
      })
    )
  }
}

async function handleFetchFiles() {
  try {
    await webdavStore.fetchFiles()
  } catch (e: unknown) {
    toast.error(
      t('admin.toast.webdavListFailed', {
        reason: e instanceof Error ? e.message : String(e),
      })
    )
  }
}

async function handlePush() {
  try {
    const res = await webdavStore.pushBackup()
    toast.success(t('admin.toast.webdavBackupSuccess', { filename: res.filename }))
  } catch (e: unknown) {
    toast.error(
      t('admin.toast.webdavBackupFailed', {
        reason: e instanceof Error ? e.message : String(e),
      })
    )
  }
}

async function handleRestore(filename: string) {
  if (
    !(await toast.confirm({
      title: t('admin.confirm.restoreWebdavTitle'),
      content: t('admin.confirm.restoreWebdav', { filename }),
      positiveText: t('admin.settings.webdavRestore'),
    }))
  ) {
    return
  }
  try {
    await webdavStore.restoreBackup(filename)
    toast.success(t('admin.toast.webdavRestoreSuccess', { filename }))
  } catch (e: unknown) {
    toast.error(
      t('admin.toast.webdavRestoreFailed', {
        reason: e instanceof Error ? e.message : String(e),
      })
    )
  }
}

async function handleDeleteFile(filename: string) {
  if (
    !(await toast.confirm({
      title: t('admin.confirm.deleteWebdavTitle'),
      content: t('admin.confirm.deleteWebdav', { filename }),
      positiveText: t('admin.delete'),
    }))
  ) {
    return
  }
  try {
    await webdavStore.deleteRemoteFile(filename)
    toast.success(t('admin.toast.webdavDeleteSuccess', { filename }))
  } catch (e: unknown) {
    toast.error(
      t('admin.toast.webdavDeleteFailed', {
        reason: e instanceof Error ? e.message : String(e),
      })
    )
  }
}
</script>

<template>
  <NCard :bordered="true">
    <template #header>
      <div class="flex items-center gap-2">
        <Cloud class="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
        <span>{{ t('admin.settings.webdavTitle') }}</span>
      </div>
    </template>
    <p class="text-xs text-slate-500 dark:text-slate-400">
      {{ t('admin.settings.webdavDesc') }}
    </p>

    <div class="mt-4 grid gap-3 sm:grid-cols-2">
      <div class="sm:col-span-2">
        <label class="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
          {{ t('admin.settings.webdavUrl') }}
        </label>
        <NInput
          v-model:value="dashboardStore.settings.webdav.url"
          :placeholder="t('admin.settings.webdavUrlPlaceholder')"
          data-testid="webdav-url-input"
        />
      </div>
      <div>
        <label class="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
          {{ t('admin.settings.webdavUsername') }}
        </label>
        <NInput
          v-model:value="dashboardStore.settings.webdav.username"
          :placeholder="t('admin.settings.webdavUsernamePlaceholder')"
          data-testid="webdav-user-input"
        />
      </div>
      <div>
        <label class="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
          {{ t('admin.settings.webdavPassword') }}
        </label>
        <NInput
          v-model:value="dashboardStore.settings.webdav.password"
          type="password"
          show-password-on="click"
          autocomplete="new-password"
          :placeholder="t('admin.settings.webdavPasswordPlaceholder')"
          data-testid="webdav-pass-input"
        />
      </div>
      <div>
        <label class="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
          {{ t('admin.settings.webdavPrefix') }}
        </label>
        <NInput
          v-model:value="dashboardStore.settings.webdav.filenamePrefix"
          placeholder="uptimedge-backup"
          data-testid="webdav-prefix-input"
        />
      </div>
      <div>
        <label class="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
          {{ t('admin.settings.webdavMaxBackups') }}
        </label>
        <NInputNumber
          v-model:value="dashboardStore.settings.webdav.maxBackups"
          :min="0"
          :max="100"
          :precision="0"
          class="w-full"
          data-testid="webdav-max-input"
        />
      </div>
      <div class="sm:col-span-2">
        <label class="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
          {{ t('admin.settings.webdavAutoInterval') }}
        </label>
        <NSelect
          v-model:value="dashboardStore.settings.webdav.autoBackupIntervalHours"
          :options="scheduleOptions"
          data-testid="webdav-auto-select"
        />
      </div>
    </div>

    <div
      v-if="dashboardStore.secretKeys.length > 0"
      class="mt-3 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400"
    >
      <span>{{ t('admin.monitorForm.availableSecrets') }}</span>
      <NTag
        v-for="k in dashboardStore.secretKeys"
        :key="k"
        size="small"
        class="font-mono"
        :bordered="false"
      >
        ${{ '{' + k + '}' }}
      </NTag>
    </div>

    <div
      v-if="dashboardStore.settings.webdav.lastBackupStatus"
      class="mt-3 break-words rounded-lg px-3 py-2 text-xs"
      :class="
        dashboardStore.settings.webdav.lastBackupStatus === 'ok'
          ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
          : 'bg-red-500/10 text-red-700 dark:text-red-300'
      "
      data-testid="webdav-last-status"
    >
      {{
        dashboardStore.settings.webdav.lastBackupStatus === 'ok'
          ? t('admin.settings.webdavLastBackupOk', {
              time: formatDateTime(dashboardStore.settings.webdav.lastBackupAt, locale),
              detail: dashboardStore.settings.webdav.lastBackupMessage,
            })
          : t('admin.settings.webdavLastBackupError', {
              detail: dashboardStore.settings.webdav.lastBackupMessage,
            })
      }}
    </div>

    <div class="mt-4 flex flex-wrap items-center gap-2">
      <NButton
        secondary
        :loading="webdavStore.testing"
        :disabled="!dashboardStore.settings.webdav.url.trim()"
        data-testid="webdav-test-btn"
        @click="handleTest"
      >
        <template #icon><Plug class="h-4 w-4" /></template>
        {{ t('admin.settings.webdavTest') }}
      </NButton>
      <NButton
        secondary
        :loading="webdavStore.saving"
        data-testid="webdav-save-btn"
        @click="handleSave"
      >
        <template #icon><Check class="h-4 w-4" /></template>
        {{ t('admin.settings.webdavSave') }}
      </NButton>
      <NButton
        type="primary"
        :loading="webdavStore.backingUp"
        :disabled="!dashboardStore.settings.webdav.url.trim()"
        data-testid="webdav-push-btn"
        @click="handlePush"
      >
        <template #icon><CloudUpload class="h-4 w-4" /></template>
        {{ t('admin.settings.webdavBackupNow') }}
      </NButton>
      <NButton
        secondary
        class="sm:ml-auto"
        :loading="webdavStore.loadingFiles"
        :disabled="!dashboardStore.settings.webdav.url.trim()"
        data-testid="webdav-list-btn"
        @click="handleFetchFiles"
      >
        <template #icon><RefreshCw class="h-4 w-4" /></template>
        {{ t('admin.settings.webdavListFiles') }}
      </NButton>
    </div>

    <div
      v-if="webdavStore.filesLoaded"
      class="mt-4 border-t border-slate-200/70 pt-4 dark:border-white/10"
    >
      <div class="mb-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
        {{ t('admin.settings.webdavRemoteFiles') }}
      </div>
      <div
        v-if="webdavStore.files.length === 0"
        class="rounded-lg border border-dashed border-slate-200 px-3 py-4 text-center text-xs text-slate-400 dark:border-white/10"
      >
        {{ t('admin.settings.webdavNoFiles') }}
      </div>
      <div
        v-else
        class="divide-y divide-slate-200/70 rounded-lg border border-slate-200/70 dark:divide-white/10 dark:border-white/10"
      >
        <div
          v-for="file in webdavStore.files"
          :key="file.name"
          data-testid="webdav-file-row"
          class="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
        >
          <div class="min-w-0 flex-1">
            <div class="truncate font-mono font-medium text-slate-800 dark:text-slate-100">
              {{ file.name }}
            </div>
            <div class="tabular-nums mt-0.5 text-[11px] text-slate-400">
              <span>{{ formatBytes(file.size) }}</span>
              <span v-if="file.lastModified">
                · {{ formatDateTime(file.lastModified, locale) }}
              </span>
            </div>
          </div>
          <div class="flex shrink-0 items-center gap-1.5">
            <NButton
              size="tiny"
              secondary
              :loading="webdavStore.restoringFile === file.name"
              data-testid="webdav-restore-btn"
              @click="handleRestore(file.name)"
            >
              <template #icon><CloudDownload class="h-3.5 w-3.5" /></template>
              {{ t('admin.settings.webdavRestore') }}
            </NButton>
            <NButton
              size="tiny"
              secondary
              type="error"
              :loading="webdavStore.deletingFile === file.name"
              :aria-label="t('admin.delete')"
              data-testid="webdav-delete-btn"
              @click="handleDeleteFile(file.name)"
            >
              <Trash2 class="h-3.5 w-3.5" />
            </NButton>
          </div>
        </div>
      </div>
    </div>
  </NCard>
</template>
