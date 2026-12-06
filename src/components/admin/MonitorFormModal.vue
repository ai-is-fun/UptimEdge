<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { Plus, Trash2, Play, CheckCircle2, AlertCircle, Copy } from 'lucide-vue-next'
import type {
  CheckExecutionResult,
  MonitorConfigExtra,
  MonitorRecord,
  MonitorType,
  NotificationChannel,
} from '@shared/types'
import { useToast } from '@/composables/useToast'
import ModalDialog from '@/components/ModalDialog.vue'

const props = defineProps<{
  open: boolean
  monitor: MonitorRecord | null
  channels: NotificationChannel[]
  secretKeys: string[]
}>()

const emit = defineEmits<{
  close: []
  saved: [monitor: MonitorRecord]
}>()

const { t } = useI18n()
const toast = useToast()

const TYPES: { value: MonitorType; label: string }[] = [
  { value: 'http', label: 'HTTP(S)' },
  { value: 'tcp', label: 'TCP Port' },
  { value: 'dns', label: 'DNS (DoH)' },
  { value: 'push', label: 'Push Heartbeat' },
]

const INTERVAL_OPTIONS = [
  { value: 60, label: '1 min (60s)' },
  { value: 120, label: '2 min' },
  { value: 300, label: '5 min' },
  { value: 600, label: '10 min' },
  { value: 900, label: '15 min' },
  { value: 1800, label: '30 min' },
  { value: 3600, label: '1 hour' },
]

const id = ref('')
const name = ref('')
const type = ref<MonitorType>('http')
const active = ref(true)
const groupName = ref('')
const intervalSec = ref(60)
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
      intervalSec.value = 60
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

function toggleChannel(chId: string) {
  if (selectedChannelIds.value.includes(chId)) {
    selectedChannelIds.value = selectedChannelIds.value.filter((x) => x !== chId)
  } else {
    selectedChannelIds.value = [...selectedChannelIds.value, chId]
  }
}

function buildPayload() {
  formError.value = ''
  if (!name.value.trim()) {
    formError.value = 'Monitor name is required.'
    return null
  }
  if (type.value !== 'push' && !target.value.trim()) {
    formError.value = 'Target is required.'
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

  if ((type.value === 'http' || type.value === 'tcp') && checkProxy.value.trim()) {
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
    intervalSec: Number(intervalSec.value) || 60,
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
  <ModalDialog
    :open="open"
    :title="monitor ? t('admin.editMonitor') : t('admin.newMonitor')"
    max-width="46rem"
    @close="emit('close')"
  >
    <div class="space-y-4">
      <!-- Type Selector -->
      <div>
        <label class="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-300">
          Monitor Type
        </label>
        <div class="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <button
            v-for="item in TYPES"
            :key="item.value"
            type="button"
            class="cursor-pointer rounded-xl border px-3 py-2 text-xs font-semibold transition"
            :class="
              type === item.value
                ? 'border-emerald-500 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                : 'border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-white/10 dark:text-slate-300 dark:hover:bg-white/10'
            "
            @click="type = item.value"
          >
            {{ item.label }}
          </button>
        </div>
      </div>

      <!-- Name & Group -->
      <div class="grid gap-3 sm:grid-cols-2">
        <div>
          <label class="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
            Friendly Name *
          </label>
          <input v-model="name" type="text" class="input-base" placeholder="Production API" />
        </div>
        <div>
          <label class="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
            Group (optional)
          </label>
          <input v-model="groupName" type="text" class="input-base" placeholder="Core Services" />
        </div>
      </div>

      <!-- Target per type -->
      <div v-if="type === 'http'" class="grid gap-3 sm:grid-cols-4">
        <div>
          <label class="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
            Method
          </label>
          <select v-model="method" class="input-base">
            <option value="GET">GET</option>
            <option value="POST">POST</option>
            <option value="PUT">PUT</option>
            <option value="PATCH">PATCH</option>
            <option value="HEAD">HEAD</option>
            <option value="OPTIONS">OPTIONS</option>
          </select>
        </div>
        <div class="sm:col-span-3">
          <label class="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
            URL * (supports ${SECRET})
          </label>
          <input
            v-model="target"
            type="text"
            class="input-base font-mono"
            placeholder="https://api.example.com/health"
          />
        </div>
      </div>

      <div v-else-if="type === 'tcp'">
        <label class="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
          Host &amp; Port * (`host:port`)
        </label>
        <input v-model="target" type="text" class="input-base font-mono" placeholder="1.1.1.1:443" />
      </div>

      <div v-else-if="type === 'dns'" class="grid gap-3 sm:grid-cols-3">
        <div class="sm:col-span-2">
          <label class="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
            Hostname *
          </label>
          <input v-model="target" type="text" class="input-base font-mono" placeholder="example.com" />
        </div>
        <div>
          <label class="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
            Record Type
          </label>
          <select v-model="dnsRecordType" class="input-base">
            <option value="A">A</option>
            <option value="AAAA">AAAA</option>
            <option value="CNAME">CNAME</option>
            <option value="MX">MX</option>
            <option value="TXT">TXT</option>
            <option value="NS">NS</option>
          </select>
        </div>
        <div class="sm:col-span-2">
          <label class="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
            Expected Record Value (optional substring match)
          </label>
          <input v-model="dnsExpected" type="text" class="input-base font-mono" placeholder="93.184.216.34" />
        </div>
        <div>
          <label class="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
            DoH Resolver (optional)
          </label>
          <input
            v-model="dohUrl"
            type="text"
            class="input-base font-mono"
            placeholder="https://cloudflare-dns.com/dns-query"
          />
        </div>
      </div>

      <div v-else-if="type === 'push'" class="rounded-xl bg-slate-50 p-3.5 text-xs dark:bg-white/[0.04]">
        <div class="font-semibold text-slate-800 dark:text-slate-200">
          Passive Heartbeat / Cron Job Monitor
        </div>
        <p class="mt-1 text-slate-500 dark:text-slate-400">
          A unique push token URL is generated automatically on save. Your internal script or server
          pings it on schedule; if missed beyond the interval, UptimEdge marks it DOWN and alerts you.
        </p>
        <div v-if="pushEndpointPreview" class="mt-2.5 flex items-center gap-2">
          <input
            :value="pushEndpointPreview"
            readonly
            class="input-base font-mono text-xs"
          />
          <button type="button" class="btn-secondary shrink-0" @click="copyPushUrl">
            <Copy class="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <!-- Scheduling & Retries -->
      <div class="grid gap-3 sm:grid-cols-3">
        <div>
          <label class="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
            Heartbeat Interval
          </label>
          <select v-model.number="intervalSec" class="input-base">
            <option v-for="opt in INTERVAL_OPTIONS" :key="opt.value" :value="opt.value">
              {{ opt.label }}
            </option>
          </select>
        </div>
        <div>
          <label class="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
            Retries Before DOWN
          </label>
          <input v-model.number="maxRetries" type="number" min="0" max="10" class="input-base" />
        </div>
        <div v-if="type !== 'push'">
          <label class="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
            Timeout (ms)
          </label>
          <input v-model.number="timeoutMs" type="number" min="1000" max="60000" class="input-base" />
        </div>
      </div>

      <!-- HTTP Advanced -->
      <template v-if="type === 'http'">
        <div class="grid gap-3 sm:grid-cols-3">
          <div>
            <label class="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
              Expected Codes (empty = 2xx)
            </label>
            <input v-model="expectedCodesStr" type="text" class="input-base" placeholder="200, 204" />
          </div>
          <div>
            <label class="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
              Required Keyword
            </label>
            <input v-model="keyword" type="text" class="input-base" placeholder="healthy" />
          </div>
          <div>
            <label class="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
              Forbidden Keyword
            </label>
            <input v-model="forbiddenKeyword" type="text" class="input-base" placeholder="error" />
          </div>
        </div>

        <div class="grid gap-3 sm:grid-cols-2">
          <div>
            <label class="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
              JSON Path Assertion (optional, e.g. `data.status`)
            </label>
            <input v-model="jsonPath" type="text" class="input-base font-mono" placeholder="status" />
          </div>
          <div>
            <label class="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
              Expected JSON Value
            </label>
            <input v-model="jsonExpected" type="text" class="input-base font-mono" placeholder="ok" />
          </div>
        </div>

        <div>
          <div class="mb-1 flex items-center justify-between">
            <label class="text-xs font-medium text-slate-600 dark:text-slate-300">
              Custom Headers (supports ${SECRET})
            </label>
            <button
              type="button"
              class="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 hover:underline dark:text-emerald-400"
              @click="headerRows.push({ key: '', value: '' })"
            >
              <Plus class="h-3.5 w-3.5" /> Add Header
            </button>
          </div>
          <div v-if="headerRows.length > 0" class="space-y-2">
            <div v-for="(row, idx) in headerRows" :key="idx" class="flex items-center gap-2">
              <input v-model="row.key" type="text" class="input-base" placeholder="Authorization" />
              <input v-model="row.value" type="text" class="input-base font-mono" placeholder="Bearer ${API_TOKEN}" />
              <button
                type="button"
                class="rounded-lg p-2 text-slate-400 hover:bg-red-500/10 hover:text-red-500"
                @click="headerRows.splice(idx, 1)"
              >
                <Trash2 class="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>

        <div v-if="['POST', 'PUT', 'PATCH'].includes(method)">
          <label class="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
            Request Body
          </label>
          <textarea v-model="body" rows="2" class="input-base font-mono text-xs" />
        </div>
      </template>

      <!-- Geo Proxy -->
      <div v-if="type === 'http' || type === 'tcp'" class="grid gap-3 sm:grid-cols-2">
        <div>
          <label class="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
            Geo Check Proxy (optional: `worker://weur`, `globalping://...`)
          </label>
          <input v-model="checkProxy" type="text" class="input-base font-mono" placeholder="worker://weur" />
        </div>
        <div class="flex items-end pb-2">
          <label class="flex cursor-pointer items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
            <input v-model="checkProxyFallback" type="checkbox" class="rounded" />
            <span>Fallback to local edge check if proxy errors</span>
          </label>
        </div>
      </div>

      <!-- Display options -->
      <div class="grid gap-3 sm:grid-cols-2">
        <div>
          <label class="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
            Public Clickable Link (optional)
          </label>
          <input v-model="publicUrl" type="url" class="input-base" placeholder="https://example.com" />
        </div>
        <div>
          <label class="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
            Description / Tooltip (optional)
          </label>
          <input v-model="description" type="text" class="input-base" placeholder="Main edge API" />
        </div>
      </div>

      <!-- Notification Channel Binding -->
      <div v-if="channels.length > 0">
        <label class="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-300">
          Notification Channels
        </label>
        <div class="flex flex-wrap gap-2">
          <button
            v-for="ch in channels"
            :key="ch.id"
            type="button"
            class="cursor-pointer rounded-lg border px-2.5 py-1 text-xs font-medium transition"
            :class="
              selectedChannelIds.includes(ch.id)
                ? 'border-emerald-500 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                : 'border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-white/10 dark:text-slate-300 dark:hover:bg-white/10'
            "
            @click="toggleChannel(ch.id)"
          >
            {{ ch.name }} ({{ ch.type }})
          </button>
        </div>
      </div>

      <div class="flex flex-wrap items-center gap-5 pt-1 text-xs text-slate-700 dark:text-slate-300">
        <label class="flex cursor-pointer items-center gap-2">
          <input v-model="active" type="checkbox" class="rounded" />
          <span>Active</span>
        </label>
        <label v-if="type === 'http'" class="flex cursor-pointer items-center gap-2">
          <input v-model="followRedirects" type="checkbox" class="rounded" />
          <span>Follow Redirects</span>
        </label>
        <label class="flex cursor-pointer items-center gap-2">
          <input v-model="hideLatencyChart" type="checkbox" class="rounded" />
          <span>Hide Chart on Public Page</span>
        </label>
      </div>

      <div v-if="secretKeys.length > 0" class="text-[11px] text-slate-400">
        Available Secrets:
        <code v-for="k in secretKeys" :key="k" class="ml-1 rounded bg-slate-100 px-1 py-0.5 dark:bg-white/10">
          ${{ '{' + k + '}' }}
        </code>
      </div>

      <!-- Dry-run Result -->
      <div
        v-if="testResult"
        class="flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs"
        :class="
          testResult.up
            ? 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-500/30 dark:bg-emerald-950/35 dark:text-emerald-200'
            : 'border-red-200 bg-red-50 text-red-900 dark:border-red-500/30 dark:bg-red-950/35 dark:text-red-200'
        "
      >
        <CheckCircle2 v-if="testResult.up" class="mt-0.5 h-4 w-4 shrink-0" />
        <AlertCircle v-else class="mt-0.5 h-4 w-4 shrink-0" />
        <div>
          <div class="font-semibold">
            {{ testResult.up ? 'UP' : 'DOWN' }} · {{ testResult.ping }}ms · {{ testResult.location }}
          </div>
          <div class="mt-0.5 font-mono opacity-90">{{ testResult.msg }}</div>
        </div>
      </div>

      <p v-if="formError" class="text-xs font-medium text-red-600 dark:text-red-400">
        {{ formError }}
      </p>
    </div>

    <template #footer>
      <button
        v-if="type !== 'push'"
        type="button"
        class="btn-secondary mr-auto"
        :disabled="testing"
        @click="runDryTest"
      >
        <Play class="h-3.5 w-3.5" />
        <span>{{ testing ? t('admin.testing') : t('admin.test') }}</span>
      </button>
      <button type="button" class="btn-secondary" @click="emit('close')">
        {{ t('admin.cancel') }}
      </button>
      <button type="button" class="btn-primary" :disabled="saving" @click="handleSave">
        {{ t('admin.save') }}
      </button>
    </template>
  </ModalDialog>
</template>
