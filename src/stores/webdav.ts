import { ref } from 'vue'
import { defineStore } from 'pinia'
import type { WebDavBackupConfig, WebDavBackupFile } from '@shared/types'
import {
  ApiError,
  deleteWebDavBackup,
  listWebDavBackups,
  pushWebDavBackup,
  restoreWebDavBackup,
  saveWebDavConfig,
  testWebDavConnection,
} from '@/api'
import { useDashboardStore } from './dashboard'

export const useWebDavStore = defineStore('webdav', () => {
  const dashboardStore = useDashboardStore()

  const saving = ref(false)
  const testing = ref(false)
  const backingUp = ref(false)
  const loadingFiles = ref(false)
  const restoringFile = ref<string | null>(null)
  const deletingFile = ref<string | null>(null)
  const files = ref<WebDavBackupFile[]>([])
  const filesLoaded = ref(false)

  async function saveConfig(): Promise<WebDavBackupConfig> {
    saving.value = true
    try {
      const data = await saveWebDavConfig(dashboardStore.settings.webdav)
      dashboardStore.settings.webdav = data.webdav
      return data.webdav
    } finally {
      saving.value = false
    }
  }

  async function testConnection(): Promise<{ status: number; message: string }> {
    testing.value = true
    try {
      const data = await testWebDavConnection(dashboardStore.settings.webdav)
      if (!data.ok) {
        throw new Error(data.message || `HTTP ${data.status}`)
      }
      return { status: data.status ?? 200, message: data.message }
    } finally {
      testing.value = false
    }
  }

  async function fetchFiles(): Promise<WebDavBackupFile[]> {
    loadingFiles.value = true
    try {
      const data = await listWebDavBackups(dashboardStore.settings.webdav)
      files.value = data.files ?? []
      filesLoaded.value = true
      return files.value
    } finally {
      loadingFiles.value = false
    }
  }

  async function pushBackup(): Promise<{ filename: string; size: number; prunedCount: number }> {
    backingUp.value = true
    try {
      const data = await pushWebDavBackup(dashboardStore.settings.webdav, true)
      if (data.webdav) {
        dashboardStore.settings.webdav = data.webdav
      }
      if (!data.ok) {
        throw new Error('WebDAV backup failed')
      }
      if (filesLoaded.value) {
        await fetchFiles().catch(() => undefined)
      }
      return {
        filename: data.filename,
        size: data.size,
        prunedCount: data.prunedCount,
      }
    } catch (err: unknown) {
      if (
        err instanceof ApiError &&
        err.body &&
        typeof err.body === 'object' &&
        'webdav' in err.body &&
        err.body.webdav
      ) {
        dashboardStore.settings.webdav = err.body.webdav as WebDavBackupConfig
      }
      throw err
    } finally {
      backingUp.value = false
    }
  }

  async function restoreBackup(filename: string) {
    restoringFile.value = filename
    try {
      const data = await restoreWebDavBackup(filename, dashboardStore.settings.webdav)
      if (!data.ok) {
        throw new Error('WebDAV restore failed')
      }
      await dashboardStore.loadDashboard()
    } finally {
      restoringFile.value = null
    }
  }

  async function deleteRemoteFile(filename: string) {
    deletingFile.value = filename
    try {
      const data = await deleteWebDavBackup(filename, dashboardStore.settings.webdav)
      if (!data.ok) {
        throw new Error('WebDAV delete failed')
      }
      files.value = files.value.filter((f) => f.name !== filename)
    } finally {
      deletingFile.value = null
    }
  }

  function reset() {
    saving.value = false
    testing.value = false
    backingUp.value = false
    loadingFiles.value = false
    restoringFile.value = null
    deletingFile.value = null
    files.value = []
    filesLoaded.value = false
  }

  return {
    saving,
    testing,
    backingUp,
    loadingFiles,
    restoringFile,
    deletingFile,
    files,
    filesLoaded,
    saveConfig,
    testConnection,
    fetchFiles,
    pushBackup,
    restoreBackup,
    deleteRemoteFile,
    reset,
  }
})
