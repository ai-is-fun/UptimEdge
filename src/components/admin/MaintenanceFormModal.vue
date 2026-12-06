<script setup lang="ts">
import { ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { MaintenanceRecord, MonitorRecord, StatusPageRecord } from '@shared/types'
import ModalDialog from '@/components/ModalDialog.vue'

const props = defineProps<{
  open: boolean
  maintenance: MaintenanceRecord | null
  monitors: MonitorRecord[]
  statusPages: StatusPageRecord[]
}>()

const emit = defineEmits<{
  close: []
  saved: [maintenance: MaintenanceRecord]
}>()

const { t } = useI18n()

const title = ref('')
const body = ref('')
const startLocal = ref('')
const endLocal = ref('')
const color = ref<MaintenanceRecord['color']>('amber')
const statusPageSlug = ref('')
const monitorIds = ref<string[]>([])

const saving = ref(false)
const formError = ref('')

function toDatetimeLocal(unixSec?: number | null): string {
  if (!unixSec) return ''
  const d = new Date(unixSec * 1000)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

watch(
  () => [props.open, props.maintenance] as const,
  ([isOpen, m]) => {
    if (!isOpen) return
    formError.value = ''
    if (m) {
      title.value = m.title
      body.value = m.body
      startLocal.value = toDatetimeLocal(m.startAt)
      endLocal.value = toDatetimeLocal(m.endAt)
      color.value = m.color
      statusPageSlug.value = m.statusPageSlug
      monitorIds.value = [...m.monitorIds]
    } else {
      title.value = ''
      body.value = ''
      startLocal.value = toDatetimeLocal(Math.floor(Date.now() / 1000))
      endLocal.value = ''
      color.value = 'amber'
      statusPageSlug.value = ''
      monitorIds.value = []
    }
  },
  { immediate: true }
)

function toggleMonitor(id: string) {
  if (monitorIds.value.includes(id)) {
    monitorIds.value = monitorIds.value.filter((x) => x !== id)
  } else {
    monitorIds.value = [...monitorIds.value, id]
  }
}

async function handleSave() {
  formError.value = ''
  if (!title.value.trim() || !body.value.trim() || !startLocal.value) {
    formError.value = 'Title, description, and start time are required.'
    return
  }
  const startAt = Math.floor(new Date(startLocal.value).getTime() / 1000)
  const endAt = endLocal.value ? Math.floor(new Date(endLocal.value).getTime() / 1000) : null
  if (!Number.isFinite(startAt)) {
    formError.value = 'Invalid start time.'
    return
  }

  saving.value = true
  try {
    const isEdit = Boolean(props.maintenance)
    const endpoint = isEdit
      ? `/api/admin/maintenances/${encodeURIComponent(props.maintenance!.id)}`
      : '/api/admin/maintenances'
    const resp = await fetch(endpoint, {
      method: isEdit ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({
        title: title.value.trim(),
        body: body.value.trim(),
        statusPageSlug: statusPageSlug.value,
        monitorIds: monitorIds.value,
        startAt,
        endAt,
        color: color.value,
      }),
    })
    const data = (await resp.json()) as { maintenance?: MaintenanceRecord; error?: string }
    if (!resp.ok || !data.maintenance) {
      formError.value = data.error || `HTTP ${resp.status}`
      return
    }
    emit('saved', data.maintenance)
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <ModalDialog
    :open="open"
    :title="maintenance ? 'Edit Maintenance' : 'Schedule Maintenance'"
    max-width="40rem"
    @close="emit('close')"
  >
    <div class="space-y-4">
      <div class="grid gap-3 sm:grid-cols-3">
        <div class="sm:col-span-2">
          <label class="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
            Title *
          </label>
          <input v-model="title" type="text" class="input-base" placeholder="Database Maintenance" />
        </div>
        <div>
          <label class="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
            Color
          </label>
          <select v-model="color" class="input-base">
            <option value="amber">Amber</option>
            <option value="blue">Blue</option>
            <option value="red">Red</option>
            <option value="emerald">Emerald</option>
            <option value="slate">Slate</option>
          </select>
        </div>
      </div>

      <div class="grid gap-3 sm:grid-cols-2">
        <div>
          <label class="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
            Start Time *
          </label>
          <input v-model="startLocal" type="datetime-local" class="input-base" />
        </div>
        <div>
          <label class="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
            End Time (empty = ongoing)
          </label>
          <input v-model="endLocal" type="datetime-local" class="input-base" />
        </div>
      </div>

      <div>
        <label class="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
          Status Page Scope
        </label>
        <select v-model="statusPageSlug" class="input-base">
          <option value="">All Status Pages</option>
          <option v-for="sp in statusPages" :key="sp.slug" :value="sp.slug">
            {{ sp.title }} (/status/{{ sp.slug }})
          </option>
        </select>
      </div>

      <div>
        <label class="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
          Description *
        </label>
        <textarea v-model="body" rows="3" class="input-base" placeholder="Details of the maintenance..." />
      </div>

      <div v-if="monitors.length > 0">
        <label class="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-300">
          Affected Monitors (alerts paused &amp; marked MAINTENANCE during window)
        </label>
        <div class="flex flex-wrap gap-1.5">
          <button
            v-for="m in monitors"
            :key="m.id"
            type="button"
            class="cursor-pointer rounded-lg border px-2.5 py-1 text-xs font-medium transition"
            :class="
              monitorIds.includes(m.id)
                ? 'border-emerald-500 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                : 'border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-white/10 dark:text-slate-300 dark:hover:bg-white/10'
            "
            @click="toggleMonitor(m.id)"
          >
            {{ m.name }}
          </button>
        </div>
      </div>

      <p v-if="formError" class="text-xs font-medium text-red-600 dark:text-red-400">
        {{ formError }}
      </p>
    </div>

    <template #footer>
      <button type="button" class="btn-secondary" @click="emit('close')">
        {{ t('admin.cancel') }}
      </button>
      <button type="button" class="btn-primary" :disabled="saving" @click="handleSave">
        {{ t('admin.save') }}
      </button>
    </template>
  </ModalDialog>
</template>
