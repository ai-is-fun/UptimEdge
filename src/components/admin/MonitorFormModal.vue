<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { Plus, Trash2, Play, CheckCircle2, AlertCircle, Copy, ChevronDown } from '@lucide/vue'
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
  NTag,
} from 'naive-ui'
import type {
  CheckExecutionResult,
  MonitorConfigExtra,
  MonitorRecord,
  MonitorType,
  NotificationChannel,
} from '@shared/types'
import { DEFAULT_INTERVAL_SEC, validateIntervalSec } from '@shared/interval'
import { useAdminFeedback } from '@/composables/useAdminFeedback'
import IntervalPicker from '@/components/admin/IntervalPicker.vue'

const props = defineProps<{
  open: boolean
  monitor: MonitorRecord | null
  channels: NotificationChannel[]
  secretKeys: string[]
  groups?: string[]
}>()

const emit = defineEmits<{
  close: []
  saved: [monitor: MonitorRecord]
}>()

const { t } = useI18n()
const toast = useAdminFeedback()
const activeTab = ref('basic')
const viewportWidth = ref(typeof window !== 'undefined' ? window.innerWidth : 1280)

function onResize() {
  viewportWidth.value = window.innerWidth
}

onMounted(() => window.addEventListener('resize', onResize))
onUnmounted(() => window.removeEventListener('resize', onResize))

const TYPES = computed<{ value: MonitorType; label: string }[]>(() => [
  { value: 'http', label: t('admin.monitorForm.typeHttp') },
  { value: 'tcp', label: t('admin.monitorForm.typeTcp') },
  { value: 'dns', label: t('admin.monitorForm.typeDns') },
  { value: 'push', label: t('admin.monitorForm.typePush') },
])

const METHOD_OPTIONS = ['GET', 'POST', 'PUT', 'PATCH', 'HEAD', 'OPTIONS'].map((m) => ({ label: m, value: m }))
const DNS_TYPE_OPTIONS = ['A', 'AAAA', 'CNAME', 'MX', 'TXT', 'NS'].map((m) => ({ label: m, value: m }))
const channelOptions = computed(() =>
  props.channels.map((c) => ({ label: `${c.name} (${c.type})`, value: c.id }))
)

const id = ref('')
const name = ref('')
const type = ref<MonitorType>('http')
const active = ref(true)
const groupName = ref('')
const groupFocused = ref(false)
const groupDropdownDismissed = ref(false)
const groupOptions = computed(() => {
  const all = props.groups ?? []
  const q = groupName.value.trim().toLowerCase()
  if (!q || all.some((g) => g.toLowerCase() === q)) {
    return all.map((g) => ({ label: g, value: g }))
  }
  return all.filter((g) => g.toLowerCase().includes(q)).map((g) => ({ label: g, value: g }))
})
function onGroupKeydown(e: KeyboardEvent) {
  if (
    e.key === 'Escape' &&
    groupFocused.value &&
    !groupDropdownDismissed.value &&
    document.querySelector('.group-ac-menu')
  ) {
    e.stopPropagation()
    e.preventDefault()
    groupDropdownDismissed.value = true
  }
}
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
const geoProxyFocused = ref(false)
const geoProxyDropdownDismissed = ref(false)
const geoProxyPresets = computed(() => [
  { label: t('admin.monitorForm.geoRegionApac'), value: 'worker://apac' },
  { label: t('admin.monitorForm.geoRegionWnam'), value: 'worker://wnam' },
  { label: t('admin.monitorForm.geoRegionEnam'), value: 'worker://enam' },
  { label: t('admin.monitorForm.geoRegionWeur'), value: 'worker://weur' },
  { label: t('admin.monitorForm.geoRegionEeur'), value: 'worker://eeur' },
  { label: t('admin.monitorForm.geoRegionOc'), value: 'worker://oc' },
  { label: t('admin.monitorForm.geoRegionSam'), value: 'worker://sam' },
  { label: t('admin.monitorForm.geoRegionAfr'), value: 'worker://afr' },
  { label: t('admin.monitorForm.geoRegionMe'), value: 'worker://me' },
])
const geoProxyOptions = computed(() => {
  const all = geoProxyPresets.value
  const q = checkProxy.value.trim().toLowerCase()
  if (!q || all.some((p) => p.value.toLowerCase() === q)) {
    return all
  }
  return all.filter(
    (p) => p.label.toLowerCase().includes(q) || p.value.toLowerCase().includes(q)
  )
})
function onGeoProxyKeydown(e: KeyboardEvent) {
  if (
    e.key === 'Escape' &&
    geoProxyFocused.value &&
    !geoProxyDropdownDismissed.value &&
    document.querySelector('.geo-proxy-ac-menu')
  ) {
    e.stopPropagation()
    e.preventDefault()
    geoProxyDropdownDismissed.value = true
  }
}
function onGeoProxyUpdate(v: string | null) {
  geoProxyDropdownDismissed.value = false
  if (!v) {
    checkProxy.value = ''
    return
  }
  const matched = geoProxyPresets.value.find((p) => p.label === v)
  checkProxy.value = matched ? matched.value : v
}
function onGeoProxySelect(v: string | number) {
  geoProxyDropdownDismissed.value = true
  checkProxy.value = String(v)
}
const checkProxyFallback = ref(false)
const description = ref('')
const publicUrl = ref('')
const hideLatencyChart = ref(false)

const selectedChannelIds = ref<string[]>([])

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
      selectedChannelIds.value = [...mon.notificationChannelIds]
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
      selectedChannelIds.value = props.channels.filter((c) => c.isDefault).map((c) => c.id)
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
    notificationChannelIds: selectedChannelIds.value,
  }
}

async function runDryTest() {
  const payload = buildPayload()
  if (!payload) return
  testing.value = true
  testResult.value = null
  try {
    const resp = await fetch('/api/admin/monitors/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify(payload),
    })
    const data = (await resp.json()) as { result?: CheckExecutionResult; error?: string }
    if (!resp.ok || !data.result) {
      formError.value = data.error || `HTTP ${resp.status}`
    } else {
      testResult.value = data.result
    }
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
    const isEdit = Boolean(props.monitor)
    const endpoint = isEdit
      ? `/api/admin/monitors/${encodeURIComponent(props.monitor!.id)}`
      : '/api/admin/monitors'
    const resp = await fetch(endpoint, {
      method: isEdit ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify(payload),
    })
    const data = (await resp.json()) as { monitor?: MonitorRecord; error?: string }
    if (!resp.ok || !data.monitor) {
      formError.value = data.error || `HTTP ${resp.status}`
      return
    }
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
      <NForm label-placement="top" size="small" :show-feedback="false" class="monitor-form" @submit.prevent>
        <NTabs v-model:value="activeTab" type="line" size="small" animated>
          <!-- Basic & Schedule -->
          <NTabPane name="basic" :tab="t('admin.monitorForm.tabBasic')">
            <div class="space-y-4 pt-1">
              <NFormItem :label="t('admin.monitorForm.monitorType')">
                <NSelect v-model:value="type" :options="TYPES" :virtual-scroll="false" />
              </NFormItem>

              <div class="grid gap-3 sm:grid-cols-2">
                <NFormItem :label="t('admin.monitorForm.friendlyName') + ' *'">
                  <NInput v-model:value="name" :placeholder="t('admin.monitorForm.friendlyNamePlaceholder')" />
                </NFormItem>
                <NFormItem :label="t('admin.monitorForm.group')">
                  <div class="w-full" @keydown="onGroupKeydown" @mousedown="groupDropdownDismissed = false">
                    <NAutoComplete
                      :value="groupName"
                      :options="groupOptions"
                      :get-show="() => !groupDropdownDismissed && groupOptions.length > 0"
                      :menu-props="{ class: 'group-ac-menu' }"
                      blur-after-select
                      clearable
                      :placeholder="t('admin.monitorForm.groupPlaceholder')"
                      data-testid="group-autocomplete"
                      @update:value="(v: string | null) => { groupDropdownDismissed = false; groupName = v ?? '' }"
                      @focus="groupFocused = true; groupDropdownDismissed = false"
                      @blur="groupFocused = false; groupDropdownDismissed = false"
                    >
                      <template #suffix>
                        <ChevronDown class="pointer-events-none h-3.5 w-3.5 text-slate-400" />
                      </template>
                    </NAutoComplete>
                  </div>
                </NFormItem>
              </div>

              <div v-if="type === 'http'" class="grid gap-3 sm:grid-cols-4">
                <NFormItem :label="t('admin.monitorForm.method')">
                  <NSelect v-model:value="method" :options="METHOD_OPTIONS" />
                </NFormItem>
                <NFormItem :label="t('admin.monitorForm.url') + ' *'" class="sm:col-span-3">
                  <NInput v-model:value="target" :placeholder="t('admin.monitorForm.urlPlaceholder')" />
                </NFormItem>
                <p class="text-[11px] text-slate-400 sm:col-span-4">{{ t('admin.monitorForm.urlHint') }}</p>
              </div>

              <NFormItem v-else-if="type === 'tcp'" :label="t('admin.monitorForm.hostPort') + ' *'">
                <NInput v-model:value="target" :placeholder="t('admin.monitorForm.hostPortPlaceholder')" />
              </NFormItem>

              <div v-else-if="type === 'dns'" class="grid gap-3 sm:grid-cols-3">
                <NFormItem :label="t('admin.monitorForm.hostname') + ' *'" class="sm:col-span-2">
                  <NInput v-model:value="target" :placeholder="t('admin.monitorForm.hostnamePlaceholder')" />
                </NFormItem>
                <NFormItem :label="t('admin.monitorForm.recordType')">
                  <NSelect v-model:value="dnsRecordType" :options="DNS_TYPE_OPTIONS" />
                </NFormItem>
                <NFormItem :label="t('admin.monitorForm.expectedRecordValue')" class="sm:col-span-2">
                  <NInput v-model:value="dnsExpected" :placeholder="t('admin.monitorForm.expectedRecordPlaceholder')" />
                </NFormItem>
                <NFormItem :label="t('admin.monitorForm.dohResolver')">
                  <NInput v-model:value="dohUrl" :placeholder="t('admin.monitorForm.dohResolverPlaceholder')" />
                </NFormItem>
              </div>

              <NAlert v-else-if="type === 'push'" type="info" :title="t('admin.monitorForm.pushTitle')" :bordered="false">
                <p>{{ t('admin.monitorForm.pushDesc') }}</p>
                <div v-if="pushEndpointPreview" class="mt-2 flex items-center gap-2">
                  <NInput :value="pushEndpointPreview" readonly size="small" />
                  <NButton size="small" secondary :aria-label="t('common.copy')" @click="copyPushUrl">
                    <Copy class="h-3.5 w-3.5" />
                  </NButton>
                </div>
              </NAlert>

              <div class="grid gap-3 sm:grid-cols-3">
                <NFormItem :label="t('admin.monitorForm.interval')" class="sm:col-span-3">
                  <IntervalPicker :key="`${open}-${monitor?.id ?? 'new'}`" v-model="intervalSec" class="w-full" />
                </NFormItem>
                <NFormItem :label="t('admin.monitorForm.retries')">
                  <NInputNumber v-model:value="maxRetries" :min="0" :max="10" :precision="0" class="w-full" />
                </NFormItem>
                <NFormItem v-if="type !== 'push'" :label="t('admin.monitorForm.timeoutMs')">
                  <NInputNumber v-model:value="timeoutMs" :min="1000" :max="60000" :step="1000" :precision="0" class="w-full" />
                </NFormItem>
              </div>
            </div>
          </NTabPane>

          <!-- Advanced -->
          <NTabPane name="advanced" :tab="t('admin.monitorForm.tabAdvanced')">
            <div class="space-y-4 pt-1">
              <template v-if="type === 'http'">
                <div class="grid gap-3 sm:grid-cols-3">
                  <NFormItem :label="t('admin.monitorForm.expectedCodes')">
                    <NInput v-model:value="expectedCodesStr" :placeholder="t('admin.monitorForm.expectedCodesPlaceholder')" />
                  </NFormItem>
                  <NFormItem :label="t('admin.monitorForm.requiredKeyword')">
                    <NInput v-model:value="keyword" :placeholder="t('admin.monitorForm.requiredKeywordPlaceholder')" />
                  </NFormItem>
                  <NFormItem :label="t('admin.monitorForm.forbiddenKeyword')">
                    <NInput v-model:value="forbiddenKeyword" :placeholder="t('admin.monitorForm.forbiddenKeywordPlaceholder')" />
                  </NFormItem>
                </div>
                <div class="grid gap-3 sm:grid-cols-2">
                  <NFormItem :label="t('admin.monitorForm.jsonPath')">
                    <NInput v-model:value="jsonPath" :placeholder="t('admin.monitorForm.jsonPathPlaceholder')" />
                  </NFormItem>
                  <NFormItem :label="t('admin.monitorForm.expectedJsonValue')">
                    <NInput v-model:value="jsonExpected" :placeholder="t('admin.monitorForm.expectedJsonPlaceholder')" />
                  </NFormItem>
                </div>

                <div>
                  <div class="mb-1 flex items-center justify-between">
                    <span class="text-xs font-medium text-slate-600 dark:text-slate-300">
                      {{ t('admin.monitorForm.customHeaders') }}
                    </span>
                    <NButton size="tiny" text type="primary" @click="headerRows.push({ key: '', value: '' })">
                      <Plus class="mr-1 h-3.5 w-3.5" /> {{ t('admin.monitorForm.addHeader') }}
                    </NButton>
                  </div>
                  <p class="mb-2 text-[11px] text-slate-400">{{ t('admin.monitorForm.customHeadersHint') }}</p>
                  <div v-if="headerRows.length > 0" class="space-y-2">
                    <div
                      v-for="(row, idx) in headerRows"
                      :key="idx"
                      class="flex flex-col gap-2 rounded-lg border border-slate-200/70 p-2 sm:flex-row sm:items-center sm:border-0 sm:p-0 dark:border-white/10"
                    >
                      <div class="flex items-center gap-2 sm:flex-1">
                        <NInput v-model:value="row.key" class="flex-1" :placeholder="t('admin.monitorForm.headerKeyPlaceholder')" />
                        <span class="sm:hidden">
                          <NButton size="small" quaternary type="error" :aria-label="t('admin.delete')" @click="headerRows.splice(idx, 1)">
                            <Trash2 class="h-4 w-4" />
                          </NButton>
                        </span>
                      </div>
                      <NInput v-model:value="row.value" class="sm:flex-1" :placeholder="t('admin.monitorForm.headerValuePlaceholder')" />
                      <span class="hidden sm:inline-flex">
                        <NButton size="small" quaternary type="error" :aria-label="t('admin.delete')" @click="headerRows.splice(idx, 1)">
                          <Trash2 class="h-4 w-4" />
                        </NButton>
                      </span>
                    </div>
                  </div>
                </div>

                <NFormItem v-if="['POST', 'PUT', 'PATCH'].includes(method)" :label="t('admin.monitorForm.requestBody')">
                  <NInput
                    v-model:value="body"
                    type="textarea"
                    :autosize="{ minRows: 2, maxRows: 8 }"
                    :placeholder="t('admin.monitorForm.requestBodyPlaceholder')"
                  />
                </NFormItem>

                <NCheckbox v-model:checked="followRedirects">{{ t('admin.monitorForm.followRedirects') }}</NCheckbox>
              </template>

              <template v-if="type !== 'push'">
                <NFormItem :label="t('admin.monitorForm.geoProxy')">
                  <div
                    class="w-full"
                    @keydown="onGeoProxyKeydown"
                    @mousedown="geoProxyDropdownDismissed = false"
                  >
                    <NAutoComplete
                      :value="checkProxy"
                      :options="geoProxyOptions"
                      :get-show="() => !geoProxyDropdownDismissed && geoProxyOptions.length > 0"
                      :menu-props="{ class: 'geo-proxy-ac-menu' }"
                      blur-after-select
                      clearable
                      :placeholder="t('admin.monitorForm.geoProxyPlaceholder')"
                      data-testid="geo-proxy-autocomplete"
                      @update:value="onGeoProxyUpdate"
                      @select="onGeoProxySelect"
                      @focus="geoProxyFocused = true; geoProxyDropdownDismissed = false"
                      @blur="geoProxyFocused = false; geoProxyDropdownDismissed = false"
                    >
                      <template #suffix>
                        <ChevronDown class="pointer-events-none h-3.5 w-3.5 text-slate-400" />
                      </template>
                    </NAutoComplete>
                  </div>
                </NFormItem>
                <p class="text-[11px] text-slate-400">{{ t('admin.monitorForm.geoProxyHint') }}</p>
                <NCheckbox v-model:checked="checkProxyFallback" data-testid="geo-proxy-fallback">
                  {{ t('admin.monitorForm.geoProxyFallbackLabel') }}
                </NCheckbox>
              </template>

              <p v-if="type === 'push'" class="py-6 text-center text-xs text-slate-400">
                {{ t('admin.monitorForm.noAdvanced') }}
              </p>

              <div v-if="secretKeys.length > 0" class="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400">
                <span>{{ t('admin.monitorForm.availableSecrets') }}</span>
                <NTag v-for="k in secretKeys" :key="k" size="small" :bordered="false">
                  ${{ '{' + k + '}' }}
                </NTag>
              </div>
            </div>
          </NTabPane>

          <!-- Notifications & Display -->
          <NTabPane name="display" :tab="t('admin.monitorForm.tabNotifyDisplay')">
            <div class="space-y-4 pt-1">
              <NFormItem :label="t('admin.monitorForm.notificationChannels')">
                <NSelect
                  v-model:value="selectedChannelIds"
                  multiple
                  :options="channelOptions"
                  :placeholder="t('admin.monitorForm.notificationChannelsPlaceholder')"
                />
              </NFormItem>
              <div class="grid gap-3 sm:grid-cols-2">
                <NFormItem :label="t('admin.monitorForm.publicUrl')">
                  <NInput v-model:value="publicUrl" :placeholder="t('admin.monitorForm.publicUrlPlaceholder')" />
                </NFormItem>
                <NFormItem :label="t('admin.monitorForm.description')">
                  <NInput v-model:value="description" :placeholder="t('admin.monitorForm.descriptionPlaceholder')" />
                </NFormItem>
              </div>
              <div class="flex flex-col gap-2">
                <NCheckbox v-model:checked="active">{{ t('admin.monitorForm.active') }}</NCheckbox>
                <NCheckbox v-model:checked="hideLatencyChart">{{ t('admin.monitorForm.hideChart') }}</NCheckbox>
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
                    ? t('admin.monitorForm.dryRunUp', { ping: testResult.ping, msg: testResult.msg })
                    : t('admin.monitorForm.dryRunDown', { ping: testResult.ping, msg: testResult.msg })
                }}
                <span v-if="testResult.location"> · {{ testResult.location }}</span>
              </div>
            </div>
          </div>
        </NAlert>

        <NAlert v-if="formError" class="mt-4" type="error" :show-icon="false">{{ formError }}</NAlert>
      </NForm>

      <template #footer>
        <div class="flex w-full flex-wrap items-center justify-end gap-2">
          <NButton v-if="type !== 'push'" secondary :loading="testing" class="mr-auto" @click="runDryTest">
            <template #icon><Play class="h-3.5 w-3.5" /></template>
            {{ testing ? t('admin.testing') : t('admin.test') }}
          </NButton>
          <NButton @click="emit('close')">{{ t('admin.cancel') }}</NButton>
          <NButton type="primary" :loading="saving" @click="handleSave">{{ t('admin.save') }}</NButton>
        </div>
      </template>
    </NDrawerContent>
  </NDrawer>
</template>
