<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { AlertCircle, CheckCircle2, ChevronDown, Play } from '@lucide/vue'
import {
  NAlert,
  NAutoComplete,
  NButton,
  NCheckbox,
  NDrawer,
  NDrawerContent,
  NForm,
  NFormItem,
  NInput,
  NInputNumber,
  NSelect,
  NTabPane,
  NTabs,
} from 'naive-ui'
import type {
  CheckExecutionResult,
  MonitorConfigExtra,
  MonitorRecord,
  MonitorType,
  NotificationChannel,
} from '@shared/types'
import { DEFAULT_INTERVAL_SEC, validateIntervalSec } from '@shared/interval'
import { createMonitor, testMonitor, updateMonitor } from '@/api'
import IntervalPicker from '@/components/admin/IntervalPicker.vue'
import MonitorAdvancedFields from '@/components/admin/monitor-form/MonitorAdvancedFields.vue'
import MonitorProtocolFields from '@/components/admin/monitor-form/MonitorProtocolFields.vue'
import { useAdminFeedback } from '@/composables/useAdminFeedback'
import { useEscapeDismiss } from '@/composables/useEscapeDismiss'
import { useViewport } from '@/composables/useViewport'

const props = defineProps<{
  open: boolean
  monitor: MonitorRecord | null
  channels: NotificationChannel[]
  defaultNotificationChannelIds?: string[]
  secretKeys: string[]
  groups?: string[]
}>()

const emit = defineEmits<{
  close: []
  saved: [monitor: MonitorRecord]
}>()

const { t } = useI18n()
const toast = useAdminFeedback()
const { viewportWidth } = useViewport()
const groupEscape = useEscapeDismiss('.group-ac-menu')

const activeTab = ref('basic')

const TYPES = computed<{ value: MonitorType; label: string }[]>(() => [
  { value: 'http', label: t('admin.monitorForm.typeHttp') },
  { value: 'tcp', label: t('admin.monitorForm.typeTcp') },
  { value: 'dns', label: t('admin.monitorForm.typeDns') },
  { value: 'push', label: t('admin.monitorForm.typePush') },
])

const NOTIFICATION_NONE_VALUE = '__none__'

const channelOptions = computed(() => [
  { label: t('admin.monitorForm.notificationNone'), value: NOTIFICATION_NONE_VALUE },
  ...props.channels.map((c) => ({
    label: c.active ? `${c.name} (${c.type})` : `${c.name} (${c.type}) · ${t('common.disabled')}`,
    value: c.id,
  })),
])

const globalDefaultChannels = computed(() => {
  const idSet = new Set(props.defaultNotificationChannelIds ?? [])
  return props.channels.filter((c) => idSet.has(c.id))
})

const globalDefaultChannelNamesText = computed(() =>
  globalDefaultChannels.value
    .map((c) => (c.active ? c.name : `${c.name} (${t('common.disabled')})`))
    .join(', ')
)

const notificationPlaceholder = computed(() => {
  if (globalDefaultChannels.value.length > 0) {
    return t('admin.monitorForm.notificationFollowGlobalPlaceholder', {
      channels: globalDefaultChannelNamesText.value,
    })
  }
  return t('admin.monitorForm.notificationChannelsPlaceholder')
})

const id = ref('')
const name = ref('')
const type = ref<MonitorType>('http')
const active = ref(true)
const groupName = ref('')
const groupOptions = computed(() => {
  const all = props.groups ?? []
  const q = groupName.value.trim().toLowerCase()
  if (!q || all.some((g) => g.toLowerCase() === q)) {
    return all.map((g) => ({ label: g, value: g }))
  }
  return all.filter((g) => g.toLowerCase().includes(q)).map((g) => ({ label: g, value: g }))
})

const intervalSec = ref(DEFAULT_INTERVAL_SEC)
const timeoutMs = ref(10000)
const maxRetries = ref(1)
const target = ref('')
const pushToken = ref('')

// Extra config fields
const method = ref<'GET' | 'POST' | 'PUT' | 'PATCH' | 'HEAD' | 'OPTIONS'>('GET')
const expectedCodesStr = ref('')
const headerRows = ref<{ key: string; value: string }[]>([])
const body = ref('')
const keyword = ref('')
const forbiddenKeyword = ref('')
const jsonPath = ref('')
const jsonExpected = ref('')
const followRedirects = ref(true)

const dnsRecordType = ref<'A' | 'AAAA' | 'CNAME' | 'MX' | 'TXT' | 'NS'>('A')
const dnsExpected = ref('')
const dohUrl = ref('')

const checkProxy = ref('')
const checkProxyFallback = ref(false)
const description = ref('')
const publicUrl = ref('')
const hideLatencyChart = ref(false)

const selectedChannelIds = ref<string[]>([])

const notificationHint = computed(() => {
  if (selectedChannelIds.value.includes(NOTIFICATION_NONE_VALUE)) {
    return t('admin.monitorForm.notificationHintDisabled')
  }
  if (selectedChannelIds.value.length > 0) {
    return t('admin.monitorForm.notificationHintOverride')
  }
  if (globalDefaultChannels.value.length > 0) {
    return t('admin.monitorForm.notificationHintFollowGlobal', {
      channels: globalDefaultChannelNamesText.value,
    })
  }
  return t('admin.monitorForm.notificationHintNoGlobal')
})

function onNotificationChannelsUpdate(rawValues: Array<string | number>) {
  const nextValues = rawValues.map(String)
  const prevHadNone = selectedChannelIds.value.includes(NOTIFICATION_NONE_VALUE)
  const nextHasNone = nextValues.includes(NOTIFICATION_NONE_VALUE)

  if (nextHasNone && !prevHadNone) {
    selectedChannelIds.value = [NOTIFICATION_NONE_VALUE]
  } else if (prevHadNone && nextHasNone && nextValues.length > 1) {
    selectedChannelIds.value = nextValues.filter((v) => v !== NOTIFICATION_NONE_VALUE)
  } else {
    selectedChannelIds.value = nextValues.filter(
      (v) => v !== NOTIFICATION_NONE_VALUE || nextValues.length === 1
    )
  }
}

const saving = ref(false)
const testing = ref(false)
const formError = ref('')
const testResult = ref<CheckExecutionResult | null>(null)

watch(
  () => [props.open, props.monitor] as const,
  ([isOpen, mon]) => {
    if (!isOpen) return
    formError.value = ''
    testResult.value = null
    activeTab.value = 'basic'

    if (mon) {
      id.value = mon.id
      name.value = mon.name
      type.value = mon.type
      active.value = mon.active
      groupName.value = mon.groupName
      intervalSec.value = mon.intervalSec
      timeoutMs.value = mon.timeoutMs
      maxRetries.value = mon.maxRetries
      target.value = mon.target
      pushToken.value = mon.pushToken || ''

      method.value = mon.config.method || 'GET'
      expectedCodesStr.value = mon.config.expectedCodes?.join(', ') || ''
      headerRows.value = Object.entries(mon.config.headers ?? {}).map(([k, v]) => ({
        key: k,
        value: v,
      }))
      body.value = mon.config.body || ''
      keyword.value = mon.config.keyword || ''
      forbiddenKeyword.value = mon.config.forbiddenKeyword || ''
      jsonPath.value = mon.config.jsonPath || ''
      jsonExpected.value = mon.config.jsonExpected || ''
      followRedirects.value = mon.config.followRedirects !== false

      dnsRecordType.value = mon.config.dnsRecordType || 'A'
      dnsExpected.value = mon.config.dnsExpected || ''
      dohUrl.value = mon.config.dohUrl || ''

      checkProxy.value = mon.config.checkProxy || ''
      checkProxyFallback.value = Boolean(mon.config.checkProxyFallback)
      description.value = mon.config.description || ''
      publicUrl.value = mon.config.url || ''
      hideLatencyChart.value = Boolean(mon.config.hideLatencyChart)
      selectedChannelIds.value = mon.notificationDisabled
        ? [NOTIFICATION_NONE_VALUE]
        : [...mon.notificationChannelIds]
    } else {
      id.value = ''
      name.value = ''
      type.value = 'http'
      active.value = true
      groupName.value = ''
      intervalSec.value = DEFAULT_INTERVAL_SEC
      timeoutMs.value = 10000
      maxRetries.value = 1
      target.value = 'https://'
      pushToken.value = ''

      method.value = 'GET'
      expectedCodesStr.value = ''
      headerRows.value = []
      body.value = ''
      keyword.value = ''
      forbiddenKeyword.value = ''
      jsonPath.value = ''
      jsonExpected.value = ''
      followRedirects.value = true

      dnsRecordType.value = 'A'
      dnsExpected.value = ''
      dohUrl.value = ''

      checkProxy.value = ''
      checkProxyFallback.value = false
      description.value = ''
      publicUrl.value = ''
      hideLatencyChart.value = false
      selectedChannelIds.value = []
    }
  },
  { immediate: true }
)

const pushEndpointPreview = computed(() => {
  if (!pushToken.value) return ''
  return `${window.location.origin}/api/push/${pushToken.value}?status=up&msg=OK&ping=`
})

function buildPayload() {
  formError.value = ''
  if (!name.value.trim()) {
    formError.value = t('admin.monitorForm.nameRequired')
    return null
  }
  if (type.value !== 'push' && !target.value.trim()) {
    formError.value = t('admin.monitorForm.targetRequired')
    return null
  }

  const intervalCheck = validateIntervalSec(intervalSec.value)
  if (!intervalCheck.ok) {
    formError.value = t('admin.monitorForm.invalidInterval')
    activeTab.value = 'basic'
    return null
  }

  const config: MonitorConfigExtra = {}
  if (type.value === 'http') {
    config.method = method.value
    config.followRedirects = followRedirects.value
    if (expectedCodesStr.value.trim()) {
      const codes = expectedCodesStr.value
        .split(',')
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isInteger(n) && n >= 100 && n <= 599)
      if (codes.length > 0) config.expectedCodes = codes
    }
    const headers: Record<string, string> = {}
    for (const row of headerRows.value) {
      if (row.key.trim()) headers[row.key.trim()] = row.value
    }
    if (Object.keys(headers).length > 0) config.headers = headers
    if (body.value) config.body = body.value
    if (keyword.value) config.keyword = keyword.value
    if (forbiddenKeyword.value) config.forbiddenKeyword = forbiddenKeyword.value
    if (jsonPath.value.trim()) {
      config.jsonPath = jsonPath.value.trim()
      if (jsonExpected.value !== '') config.jsonExpected = jsonExpected.value
    }
  } else if (type.value === 'dns') {
    config.dnsRecordType = dnsRecordType.value
    if (dnsExpected.value.trim()) config.dnsExpected = dnsExpected.value.trim()
    if (dohUrl.value.trim()) config.dohUrl = dohUrl.value.trim()
  }

  if (type.value !== 'push' && checkProxy.value.trim()) {
    config.checkProxy = checkProxy.value.trim()
    config.checkProxyFallback = checkProxyFallback.value
  }
  if (description.value.trim()) config.description = description.value.trim()
  if (publicUrl.value.trim()) config.url = publicUrl.value.trim()
  if (hideLatencyChart.value) config.hideLatencyChart = true

  const notificationDisabled = selectedChannelIds.value.includes(NOTIFICATION_NONE_VALUE)
  const notificationChannelIds = notificationDisabled
    ? []
    : selectedChannelIds.value.filter((v) => v !== NOTIFICATION_NONE_VALUE)

  return {
    id: id.value.trim() || undefined,
    name: name.value.trim(),
    type: type.value,
    active: active.value,
    groupName: groupName.value.trim(),
    intervalSec: intervalCheck.value,
    timeoutMs: Number(timeoutMs.value) || 10000,
    maxRetries: Number(maxRetries.value ?? 1),
    target: type.value === 'push' ? '' : target.value.trim(),
    pushToken: type.value === 'push' ? pushToken.value.trim() || undefined : null,
    config,
    notificationChannelIds,
    notificationDisabled,
  }
}

async function runDryTest() {
  const payload = buildPayload()
  if (!payload) return
  testing.value = true
  testResult.value = null
  try {
    const data = await testMonitor(payload)
    testResult.value = data.result
  } catch (e: unknown) {
    formError.value = e instanceof Error ? e.message : String(e)
  } finally {
    testing.value = false
  }
}

async function handleSave() {
  const payload = buildPayload()
  if (!payload) return
  saving.value = true
  try {
    const data = props.monitor
      ? await updateMonitor(props.monitor.id, payload)
      : await createMonitor(payload)
    emit('saved', data.monitor)
  } catch (e: unknown) {
    formError.value = e instanceof Error ? e.message : String(e)
  } finally {
    saving.value = false
  }
}

async function copyPushUrl() {
  if (!pushEndpointPreview.value) return
  await navigator.clipboard.writeText(pushEndpointPreview.value)
  toast.success(t('admin.copied'))
}
</script>

<template>
  <NDrawer
    :show="open"
    placement="right"
    :width="Math.min(640, viewportWidth)"
    :mask-closable="false"
    :auto-focus="false"
    @update:show="(v: boolean) => !v && emit('close')"
  >
    <NDrawerContent
      :title="monitor ? t('admin.editMonitor') : t('admin.newMonitor')"
      closable
      :native-scrollbar="false"
    >
      <NForm
        label-placement="top"
        size="small"
        :show-feedback="false"
        class="monitor-form"
        @submit.prevent
      >
        <NTabs v-model:value="activeTab" type="line" size="small" animated>
          <!-- Basic & Schedule -->
          <NTabPane name="basic" :tab="t('admin.monitorForm.tabBasic')">
            <div class="space-y-4 pt-1">
              <NFormItem :label="t('admin.monitorForm.monitorType')">
                <NSelect v-model:value="type" :options="TYPES" :virtual-scroll="false" />
              </NFormItem>

              <div class="grid gap-3 sm:grid-cols-2">
                <NFormItem :label="t('admin.monitorForm.friendlyName') + ' *'">
                  <NInput
                    v-model:value="name"
                    :placeholder="t('admin.monitorForm.friendlyNamePlaceholder')"
                  />
                </NFormItem>
                <NFormItem :label="t('admin.monitorForm.group')">
                  <div
                    class="w-full"
                    @keydown="groupEscape.onKeydown"
                    @mousedown="groupEscape.onMousedown"
                  >
                    <NAutoComplete
                      :value="groupName"
                      :options="groupOptions"
                      :get-show="() => !groupEscape.dismissed.value && groupOptions.length > 0"
                      :menu-props="{ class: 'group-ac-menu' }"
                      blur-after-select
                      clearable
                      :placeholder="t('admin.monitorForm.groupPlaceholder')"
                      data-testid="group-autocomplete"
                      @update:value="
                        (v: string | null) => {
                          groupEscape.dismissed.value = false
                          groupName = v ?? ''
                        }
                      "
                      @focus="groupEscape.onFocus"
                      @blur="groupEscape.onBlur"
                    >
                      <template #suffix>
                        <ChevronDown class="pointer-events-none h-3.5 w-3.5 text-slate-400" />
                      </template>
                    </NAutoComplete>
                  </div>
                </NFormItem>
              </div>

              <MonitorProtocolFields
                :type="type"
                :push-endpoint-preview="pushEndpointPreview"
                v-model:method="method"
                v-model:target="target"
                v-model:dns-record-type="dnsRecordType"
                v-model:dns-expected="dnsExpected"
                v-model:doh-url="dohUrl"
                @copy-push-url="copyPushUrl"
              />

              <div class="grid gap-3 sm:grid-cols-3">
                <NFormItem :label="t('admin.monitorForm.interval')" class="sm:col-span-3">
                  <IntervalPicker
                    :key="`${open}-${monitor?.id ?? 'new'}`"
                    v-model="intervalSec"
                    class="w-full"
                  />
                </NFormItem>
                <NFormItem :label="t('admin.monitorForm.retries')">
                  <NInputNumber
                    v-model:value="maxRetries"
                    :min="0"
                    :max="10"
                    :precision="0"
                    class="w-full"
                  />
                </NFormItem>
                <NFormItem v-if="type !== 'push'" :label="t('admin.monitorForm.timeoutMs')">
                  <NInputNumber
                    v-model:value="timeoutMs"
                    :min="1000"
                    :max="60000"
                    :step="1000"
                    :precision="0"
                    class="w-full"
                  />
                </NFormItem>
              </div>
            </div>
          </NTabPane>

          <!-- Advanced -->
          <NTabPane name="advanced" :tab="t('admin.monitorForm.tabAdvanced')">
            <MonitorAdvancedFields
              :type="type"
              :method="method"
              :secret-keys="secretKeys"
              v-model:expected-codes-str="expectedCodesStr"
              v-model:keyword="keyword"
              v-model:forbidden-keyword="forbiddenKeyword"
              v-model:json-path="jsonPath"
              v-model:json-expected="jsonExpected"
              v-model:header-rows="headerRows"
              v-model:body="body"
              v-model:follow-redirects="followRedirects"
              v-model:check-proxy="checkProxy"
              v-model:check-proxy-fallback="checkProxyFallback"
            />
          </NTabPane>

          <!-- Notifications & Display -->
          <NTabPane name="display" :tab="t('admin.monitorForm.tabNotifyDisplay')">
            <div class="space-y-4 pt-1">
              <div>
                <NFormItem :label="t('admin.monitorForm.notificationChannels')">
                  <NSelect
                    :value="selectedChannelIds"
                    multiple
                    clearable
                    :options="channelOptions"
                    :placeholder="notificationPlaceholder"
                    data-testid="monitor-notification-select"
                    @update:value="onNotificationChannelsUpdate"
                  />
                </NFormItem>
                <p class="mt-1.5 text-[11px] text-slate-400">
                  {{ notificationHint }}
                </p>
              </div>
              <div class="grid gap-3 sm:grid-cols-2">
                <NFormItem :label="t('admin.monitorForm.publicUrl')">
                  <NInput
                    v-model:value="publicUrl"
                    :placeholder="t('admin.monitorForm.publicUrlPlaceholder')"
                  />
                </NFormItem>
                <NFormItem :label="t('admin.monitorForm.description')">
                  <NInput
                    v-model:value="description"
                    :placeholder="t('admin.monitorForm.descriptionPlaceholder')"
                  />
                </NFormItem>
              </div>
              <div class="flex flex-col gap-2">
                <NCheckbox v-model:checked="active">{{ t('admin.monitorForm.active') }}</NCheckbox>
                <NCheckbox v-model:checked="hideLatencyChart">
                  {{ t('admin.monitorForm.hideChart') }}
                </NCheckbox>
              </div>
            </div>
          </NTabPane>
        </NTabs>

        <NAlert
          v-if="testResult"
          class="mt-4"
          :type="testResult.up ? 'success' : 'error'"
          :show-icon="false"
        >
          <div class="flex items-start gap-2.5 text-xs">
            <CheckCircle2 v-if="testResult.up" class="mt-0.5 h-4 w-4 shrink-0" />
            <AlertCircle v-else class="mt-0.5 h-4 w-4 shrink-0" />
            <div class="min-w-0 break-words">
              <div class="font-semibold">
                {{
                  testResult.up
                    ? t('admin.monitorForm.dryRunUp', {
                        ping: testResult.ping,
                        msg: testResult.msg,
                      })
                    : t('admin.monitorForm.dryRunDown', {
                        ping: testResult.ping,
                        msg: testResult.msg,
                      })
                }}
                <span v-if="testResult.location"> · {{ testResult.location }}</span>
              </div>
            </div>
          </div>
        </NAlert>

        <NAlert v-if="formError" class="mt-4" type="error" :show-icon="false">
          {{ formError }}
        </NAlert>
      </NForm>

      <template #footer>
        <div class="flex w-full flex-wrap items-center justify-end gap-2">
          <NButton
            v-if="type !== 'push'"
            secondary
            :loading="testing"
            class="mr-auto"
            @click="runDryTest"
          >
            <template #icon><Play class="h-3.5 w-3.5" /></template>
            {{ testing ? t('admin.testing') : t('admin.test') }}
          </NButton>
          <NButton @click="emit('close')">{{ t('admin.cancel') }}</NButton>
          <NButton type="primary" :loading="saving" @click="handleSave">
            {{ t('admin.save') }}
          </NButton>
        </div>
      </template>
    </NDrawerContent>
  </NDrawer>
</template>
