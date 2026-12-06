<script setup lang="ts">
import { ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { Send, CheckCircle2, AlertCircle } from 'lucide-vue-next'
import type {
  NotificationChannel,
  NotificationChannelConfig,
  NotificationChannelType,
} from '@shared/types'
import ModalDialog from '@/components/ModalDialog.vue'

const props = defineProps<{
  open: boolean
  channel: NotificationChannel | null
  secretKeys: string[]
}>()

const emit = defineEmits<{
  close: []
  saved: [channel: NotificationChannel]
}>()

const { t } = useI18n()

const CHANNEL_TYPES: { value: NotificationChannelType; label: string }[] = [
  { value: 'telegram', label: 'Telegram' },
  { value: 'discord', label: 'Discord' },
  { value: 'feishu', label: '飞书 / Feishu' },
  { value: 'dingtalk', label: '钉钉 / DingTalk' },
  { value: 'wecom', label: '企业微信 / WeCom' },
  { value: 'slack', label: 'Slack' },
  { value: 'bark', label: 'Bark' },
  { value: 'webhook', label: 'Custom Webhook' },
]

const name = ref('')
const type = ref<NotificationChannelType>('telegram')
const active = ref(true)
const isDefault = ref(true)

const botToken = ref('')
const chatId = ref('')
const webhookUrl = ref('')
const serverUrl = ref('https://api.day.app')
const deviceKey = ref('')

// Custom webhook
const customUrl = ref('')
const customMethod = ref<'GET' | 'POST' | 'PUT' | 'PATCH'>('POST')
const customPayloadType = ref<'json' | 'x-www-form-urlencoded' | 'param'>('json')
const customPayloadStr = ref('{\n  "text": "$MSG"\n}')

const saving = ref(false)
const testing = ref(false)
const formError = ref('')
const testResult = ref<{ ok: boolean; text: string } | null>(null)

watch(
  () => [props.open, props.channel] as const,
  ([isOpen, ch]) => {
    if (!isOpen) return
    formError.value = ''
    testResult.value = null
    if (ch) {
      name.value = ch.name
      type.value = ch.type
      active.value = ch.active
      isDefault.value = ch.isDefault
      botToken.value = ch.config.botToken || ''
      chatId.value = ch.config.chatId || ''
      webhookUrl.value = ch.config.webhookUrl || ''
      serverUrl.value = ch.config.serverUrl || 'https://api.day.app'
      deviceKey.value = ch.config.deviceKey || ''
      customUrl.value = ch.config.url || ''
      customMethod.value = ch.config.method || 'POST'
      customPayloadType.value = ch.config.payloadType || 'json'
      customPayloadStr.value = JSON.stringify(ch.config.payload ?? { text: '$MSG' }, null, 2)
    } else {
      name.value = ''
      type.value = 'telegram'
      active.value = true
      isDefault.value = true
      botToken.value = ''
      chatId.value = ''
      webhookUrl.value = ''
      serverUrl.value = 'https://api.day.app'
      deviceKey.value = ''
      customUrl.value = ''
      customMethod.value = 'POST'
      customPayloadType.value = 'json'
      customPayloadStr.value = JSON.stringify({ text: '$MSG' }, null, 2)
    }
  },
  { immediate: true }
)

function buildPayload(): NotificationChannel | null {
  formError.value = ''
  if (!name.value.trim()) {
    formError.value = 'Channel name is required.'
    return null
  }
  const config: NotificationChannelConfig = {}
  if (type.value === 'telegram') {
    if (!botToken.value.trim() || !chatId.value.trim()) {
      formError.value = 'Bot Token and Chat ID are required.'
      return null
    }
    config.botToken = botToken.value.trim()
    config.chatId = chatId.value.trim()
  } else if (type.value === 'bark') {
    if (!deviceKey.value.trim()) {
      formError.value = 'Bark Device Key is required.'
      return null
    }
    config.serverUrl = serverUrl.value.trim() || 'https://api.day.app'
    config.deviceKey = deviceKey.value.trim()
  } else if (type.value === 'webhook') {
    if (!customUrl.value.trim()) {
      formError.value = 'Webhook URL is required.'
      return null
    }
    try {
      config.payload = JSON.parse(customPayloadStr.value || '{}')
    } catch {
      formError.value = 'Custom payload must be valid JSON.'
      return null
    }
    config.url = customUrl.value.trim()
    config.method = customMethod.value
    config.payloadType = customPayloadType.value
  } else {
    if (!webhookUrl.value.trim()) {
      formError.value = 'Webhook URL is required.'
      return null
    }
    config.webhookUrl = webhookUrl.value.trim()
  }

  return {
    id: props.channel?.id || '',
    name: name.value.trim(),
    type: type.value,
    active: active.value,
    isDefault: isDefault.value,
    config,
    createdAt: props.channel?.createdAt || 0,
  }
}

async function sendTest() {
  const ch = buildPayload()
  if (!ch) return
  testing.value = true
  testResult.value = null
  try {
    const resp = await fetch('/api/admin/notifications/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ channel: ch }),
    })
    const data = (await resp.json()) as {
      ok?: boolean
      result?: { status?: number; error?: string }
      error?: string
    }
    if (data.ok) {
      testResult.value = { ok: true, text: `Delivered (HTTP ${data.result?.status ?? 200})` }
    } else {
      testResult.value = { ok: false, text: data.result?.error || data.error || `HTTP ${resp.status}` }
    }
  } catch (e: unknown) {
    testResult.value = { ok: false, text: e instanceof Error ? e.message : String(e) }
  } finally {
    testing.value = false
  }
}

async function handleSave() {
  const ch = buildPayload()
  if (!ch) return
  saving.value = true
  try {
    const isEdit = Boolean(props.channel)
    const endpoint = isEdit
      ? `/api/admin/notifications/${encodeURIComponent(props.channel!.id)}`
      : '/api/admin/notifications'
    const resp = await fetch(endpoint, {
      method: isEdit ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify(ch),
    })
    const data = (await resp.json()) as { channel?: NotificationChannel; error?: string }
    if (!resp.ok || !data.channel) {
      formError.value = data.error || `HTTP ${resp.status}`
      return
    }
    emit('saved', data.channel)
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <ModalDialog
    :open="open"
    :title="channel ? 'Edit Notification Channel' : 'New Notification Channel'"
    max-width="40rem"
    @close="emit('close')"
  >
    <div class="space-y-4">
      <div class="grid gap-3 sm:grid-cols-2">
        <div>
          <label class="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
            Channel Name *
          </label>
          <input v-model="name" type="text" class="input-base" placeholder="Ops Telegram" />
        </div>
        <div>
          <label class="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
            Platform
          </label>
          <select v-model="type" class="input-base">
            <option v-for="ct in CHANNEL_TYPES" :key="ct.value" :value="ct.value">
              {{ ct.label }}
            </option>
          </select>
        </div>
      </div>

      <!-- Telegram -->
      <div v-if="type === 'telegram'" class="grid gap-3 sm:grid-cols-2">
        <div>
          <label class="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
            Bot Token * (supports ${TG_BOT_TOKEN})
          </label>
          <input v-model="botToken" type="text" class="input-base font-mono" placeholder="${TG_BOT_TOKEN}" />
        </div>
        <div>
          <label class="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
            Chat ID *
          </label>
          <input v-model="chatId" type="text" class="input-base font-mono" placeholder="-1001234567890" />
        </div>
      </div>

      <!-- Bark -->
      <div v-else-if="type === 'bark'" class="grid gap-3 sm:grid-cols-2">
        <div>
          <label class="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
            Bark Server URL
          </label>
          <input v-model="serverUrl" type="text" class="input-base font-mono" placeholder="https://api.day.app" />
        </div>
        <div>
          <label class="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
            Device Key *
          </label>
          <input v-model="deviceKey" type="text" class="input-base font-mono" placeholder="${BARK_KEY}" />
        </div>
      </div>

      <!-- Custom Webhook -->
      <template v-else-if="type === 'webhook'">
        <div>
          <label class="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
            URL *
          </label>
          <input v-model="customUrl" type="text" class="input-base font-mono" placeholder="https://..." />
        </div>
        <div class="grid gap-3 sm:grid-cols-2">
          <div>
            <label class="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
              Method
            </label>
            <select v-model="customMethod" class="input-base">
              <option value="POST">POST</option>
              <option value="GET">GET</option>
              <option value="PUT">PUT</option>
              <option value="PATCH">PATCH</option>
            </select>
          </div>
          <div>
            <label class="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
              Encoding
            </label>
            <select v-model="customPayloadType" class="input-base">
              <option value="json">JSON</option>
              <option value="x-www-form-urlencoded">Form URL-encoded</option>
              <option value="param">Query params</option>
            </select>
          </div>
        </div>
        <div>
          <label class="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
            Payload JSON ($MSG, $TITLE, $MONITOR_NAME, $STATUS, $REASON, $PING, $LOCATION, $TIME)
          </label>
          <textarea v-model="customPayloadStr" rows="5" class="input-base font-mono text-xs" />
        </div>
      </template>

      <!-- Standard Webhook URL platforms -->
      <div v-else>
        <label class="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
          Webhook URL * (supports ${SECRET})
        </label>
        <input v-model="webhookUrl" type="text" class="input-base font-mono" placeholder="https://..." />
      </div>

      <div class="flex flex-wrap items-center gap-5 text-xs text-slate-700 dark:text-slate-300">
        <label class="flex cursor-pointer items-center gap-2">
          <input v-model="active" type="checkbox" class="rounded" />
          <span>Active</span>
        </label>
        <label class="flex cursor-pointer items-center gap-2">
          <input v-model="isDefault" type="checkbox" class="rounded" />
          <span>Auto-enable for new monitors</span>
        </label>
      </div>

      <div v-if="secretKeys.length > 0" class="text-[11px] text-slate-400">
        Available Secrets:
        <code v-for="k in secretKeys" :key="k" class="ml-1 rounded bg-slate-100 px-1 py-0.5 dark:bg-white/10">
          ${{ '{' + k + '}' }}
        </code>
      </div>

      <div
        v-if="testResult"
        class="flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs"
        :class="
          testResult.ok
            ? 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-500/30 dark:bg-emerald-950/35 dark:text-emerald-200'
            : 'border-red-200 bg-red-50 text-red-900 dark:border-red-500/30 dark:bg-red-950/35 dark:text-red-200'
        "
      >
        <CheckCircle2 v-if="testResult.ok" class="mt-0.5 h-4 w-4 shrink-0" />
        <AlertCircle v-else class="mt-0.5 h-4 w-4 shrink-0" />
        <span class="break-all">{{ testResult.text }}</span>
      </div>

      <p v-if="formError" class="text-xs font-medium text-red-600 dark:text-red-400">
        {{ formError }}
      </p>
    </div>

    <template #footer>
      <button type="button" class="btn-secondary mr-auto" :disabled="testing" @click="sendTest">
        <Send class="h-3.5 w-3.5" />
        <span>{{ testing ? t('admin.testing') : 'Send Test' }}</span>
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
