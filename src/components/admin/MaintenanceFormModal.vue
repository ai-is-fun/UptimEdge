<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { MaintenanceRecord, MonitorRecord, StatusPageRecord } from '@shared/types'
import { NAlert, NButton, NDatePicker, NForm, NFormItem, NInput, NSelect } from 'naive-ui'
import AdminModal from '@/components/admin/AdminModal.vue'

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
const startMs = ref<number | null>(null)
const endMs = ref<number | null>(null)
const color = ref<MaintenanceRecord['color']>('amber')
const statusPageSlug = ref('')
const monitorIds = ref<string[]>([])

const saving = ref(false)
const formError = ref('')

const colorOptions = computed(() => [
  { label: t('admin.maintenanceForm.colorAmber'), value: 'amber' },
  { label: t('admin.maintenanceForm.colorBlue'), value: 'blue' },
  { label: t('admin.maintenanceForm.colorRed'), value: 'red' },
  { label: t('admin.maintenanceForm.colorEmerald'), value: 'emerald' },
  { label: t('admin.maintenanceForm.colorSlate'), value: 'slate' },
])
const pageOptions = computed(() => [
  { label: t('admin.maintenanceForm.allStatusPages'), value: '' },
  ...props.statusPages.map((sp) => ({ label: `${sp.title} (/status/${sp.slug})`, value: sp.slug })),
])
const monitorOptions = computed(() => props.monitors.map((m) => ({ label: m.name, value: m.id })))

watch(
  () => [props.open, props.maintenance] as const,
  ([isOpen, m]) => {
    if (!isOpen) return
    formError.value = ''
    if (m) {
      title.value = m.title
      body.value = m.body
      startMs.value = m.startAt * 1000
      endMs.value = m.endAt ? m.endAt * 1000 : null
      color.value = m.color
      statusPageSlug.value = m.statusPageSlug
      monitorIds.value = [...m.monitorIds]
    } else {
      title.value = ''
      body.value = ''
      startMs.value = Date.now()
      endMs.value = null
      color.value = 'amber'
      statusPageSlug.value = ''
      monitorIds.value = []
    }
  },
  { immediate: true }
)

async function handleSave() {
  formError.value = ''
  if (!title.value.trim() || !body.value.trim() || startMs.value === null) {
    formError.value = t('admin.maintenanceForm.requiredFieldsWithBody')
    return
  }
  const startAt = Math.floor(startMs.value / 1000)
  const endAt = endMs.value !== null ? Math.floor(endMs.value / 1000) : null
  if (!Number.isFinite(startAt)) {
    formError.value = t('admin.maintenanceForm.invalidStartTime')
    return
  }
  if (endAt !== null && endAt <= startAt) {
    formError.value = t('admin.maintenanceForm.endBeforeStart')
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
  <AdminModal
    :open="open"
    :title="maintenance ? t('admin.maintenanceForm.editTitle') : t('admin.maintenanceForm.newTitle')"
    max-width="40rem"
    @close="emit('close')"
  >
    <NForm label-placement="top" size="small" :show-feedback="false" @submit.prevent>
      <div class="space-y-4">
        <div class="grid gap-3 sm:grid-cols-3">
          <NFormItem :label="t('admin.maintenanceForm.title') + ' *'" class="sm:col-span-2">
            <NInput v-model:value="title" :placeholder="t('admin.maintenanceForm.titlePlaceholder')" />
          </NFormItem>
          <NFormItem :label="t('admin.maintenanceForm.color')">
            <NSelect v-model:value="color" :options="colorOptions" />
          </NFormItem>
        </div>

        <div class="grid gap-3 sm:grid-cols-2">
          <NFormItem :label="t('admin.maintenanceForm.startTime') + ' *'">
            <NDatePicker
              v-model:value="startMs"
              type="datetime"
              class="w-full"
              :placeholder="t('admin.maintenanceForm.startTimePlaceholder')"
            />
          </NFormItem>
          <NFormItem :label="t('admin.maintenanceForm.endTime')">
            <NDatePicker
              v-model:value="endMs"
              type="datetime"
              clearable
              class="w-full"
              :placeholder="t('admin.maintenanceForm.endTimePlaceholder')"
            />
          </NFormItem>
        </div>

        <NFormItem :label="t('admin.maintenanceForm.statusPageScope')">
          <NSelect v-model:value="statusPageSlug" :options="pageOptions" />
        </NFormItem>

        <NFormItem :label="t('admin.maintenanceForm.description') + ' *'">
          <NInput
            v-model:value="body"
            type="textarea"
            :autosize="{ minRows: 3, maxRows: 8 }"
            :placeholder="t('admin.maintenanceForm.descriptionPlaceholder')"
          />
        </NFormItem>

        <div v-if="monitors.length > 0">
          <NFormItem :label="t('admin.maintenanceForm.affectedMonitors')">
            <NSelect
              v-model:value="monitorIds"
              multiple
              filterable
              :options="monitorOptions"
              :placeholder="t('admin.maintenanceForm.affectedMonitorsPlaceholder')"
            />
          </NFormItem>
          <p class="mt-1 text-[11px] text-slate-400">{{ t('admin.maintenanceForm.affectedMonitorsHint') }}</p>
        </div>

        <NAlert v-if="formError" type="error" :show-icon="false">{{ formError }}</NAlert>
      </div>
    </NForm>

    <template #footer>
      <NButton @click="emit('close')">{{ t('admin.cancel') }}</NButton>
      <NButton type="primary" :loading="saving" @click="handleSave">{{ t('admin.save') }}</NButton>
    </template>
  </AdminModal>
</template>
