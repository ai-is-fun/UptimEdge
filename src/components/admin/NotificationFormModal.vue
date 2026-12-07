<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { Send, CheckCircle2, AlertCircle } from '@lucide/vue'
import type {
  NotificationChannel,
  NotificationChannelConfig,
  NotificationChannelType,
} from '@shared/types'
import { NAlert, NButton, NCheckbox, NForm, NFormItem, NInput, NSelect, NTag } from 'naive-ui'
import AdminModal from '@/components/admin/AdminModal.vue'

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

const CHANNEL_TYPES = computed<{ value: NotificationChannelType; label: string }[]>(() => [
  { value: 'telegram', label: t('admin.notificationForm.platformTelegram') },
  { value: 'discord', label: t('admin.notificationForm.platformDiscord') },
  { value: 'feishu', label: t('admin.notificationForm.platformFeishu') },
  { value: 'dingtalk', label: t('admin.notificationForm.platformDingtalk') },
  { value: 'wecom', label: t('admin.notificationForm.platformWecom') },
  { value: 'slack', label: t('admin.notificationForm.platformSlack') },
  { value: 'bark', label: t('admin.notificationForm.platformBark') },
  { value: 'webhook', label: t('admin.notificationForm.platformWebhook') },
])
const METHOD_OPTIONS = ['POST', 'GET', 'PUT', 'PATCH'].map((m) => ({ label: m, value: m }))
const ENCODING_OPTIONS = computed(() => [
  { label: t('admin.notificationForm.encodingJson'), value: 'json' },
  { label: t('admin.notificationForm.encodingForm'), value: 'x-www-form-urlencoded' },
  { label: t('admin.notificationForm.encodingQuery'), value: 'param' },
])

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
    formError.value = t('admin.notificationForm.nameRequired')
    return null
  }
  const config: NotificationChannelConfig = {}
  if (type.value === 'telegram') {
    if (!botToken.value.trim() || !chatId.value.trim()) {
      formError.value = t('admin.notificationForm.telegramRequired')
      return null
    }
    config.botToken = botToken.value.trim()
    config.chatId = chatId.value.trim()
  } else if (type.value === 'bark') {
    if (!deviceKey.value.trim()) {
      formError.value = t('admin.notificationForm.barkKeyRequired')
      return null
    }
    config.serverUrl = serverUrl.value.trim() || 'https://api.day.app'
    config.deviceKey = deviceKey.value.trim()
  } else if (type.value === 'webhook') {
    if (!customUrl.value.trim()) {
      formError.value = t('admin.notificationForm.webhookUrlRequired')
      return null
    }
    try {
      config.payload = JSON.parse(customPayloadStr.value || '{}')
    } catch {
      formError.value = t('admin.notificationForm.invalidJsonPayload')
      return null
    }
    config.url = customUrl.value.trim()
    config.method = customMethod.value
    config.payloadType = customPayloadType.value
  } else {
    if (!webhookUrl.value.trim()) {
      formError.value = t('admin.notificationForm.webhookUrlRequired')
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
      testResult.value = { ok: true, text: t('admin.notificationForm.delivered', { status: data.result?.status ?? 200 }) }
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
  <AdminModal
    :open="open"
    :title="channel ? t('admin.notificationForm.editTitle') : t('admin.notificationForm.newTitle')"
    max-width="40rem"
    @close="emit('close')"
  >
    <NForm label-placement="top" size="small" :show-feedback="false" @submit.prevent>
      <div class="space-y-4">
        <div class="grid gap-3 sm:grid-cols-2">
          <NFormItem :label="t('admin.notificationForm.channelName') + ' *'">
            <NInput v-model:value="name" :placeholder="t('admin.notificationForm.channelNamePlaceholder')" />
          </NFormItem>
          <NFormItem :label="t('admin.notificationForm.platform')">
            <NSelect v-model:value="type" :options="CHANNEL_TYPES" />
          </NFormItem>
        </div>

        <div v-if="type === 'telegram'" class="grid gap-3 sm:grid-cols-2">
          <NFormItem :label="t('admin.notificationForm.botToken') + ' *'">
            <NInput v-model:value="botToken" placeholder="${TG_BOT_TOKEN}" />
          </NFormItem>
          <NFormItem :label="t('admin.notificationForm.chatId') + ' *'">
            <NInput v-model:value="chatId" placeholder="-1001234567890" />
          </NFormItem>
          <p class="text-[11px] text-slate-400 sm:col-span-2">{{ t('admin.notificationForm.botTokenHint') }}</p>
        </div>

        <div v-else-if="type === 'bark'" class="grid gap-3 sm:grid-cols-2">
          <NFormItem :label="t('admin.notificationForm.barkServerUrl')">
            <NInput v-model:value="serverUrl" placeholder="https://api.day.app" />
          </NFormItem>
          <NFormItem :label="t('admin.notificationForm.deviceKey') + ' *'">
            <NInput v-model:value="deviceKey" placeholder="${BARK_KEY}" />
          </NFormItem>
        </div>

        <template v-else-if="type === 'webhook'">
          <NFormItem :label="t('admin.notificationForm.url') + ' *'">
            <NInput v-model:value="customUrl" placeholder="https://..." />
          </NFormItem>
          <div class="grid gap-3 sm:grid-cols-2">
            <NFormItem :label="t('admin.notificationForm.method')">
              <NSelect v-model:value="customMethod" :options="METHOD_OPTIONS" />
            </NFormItem>
            <NFormItem :label="t('admin.notificationForm.encoding')">
              <NSelect v-model:value="customPayloadType" :options="ENCODING_OPTIONS" />
            </NFormItem>
          </div>
          <NFormItem :label="t('admin.notificationForm.payloadJson')">
            <NInput v-model:value="customPayloadStr" type="textarea" :autosize="{ minRows: 4, maxRows: 10 }" />
          </NFormItem>
          <p class="text-[11px] text-slate-400">
            {{ t('admin.notificationForm.payloadJsonHint') }} $MSG, $TITLE, $MONITOR_NAME, $STATUS, $REASON, $PING, $LOCATION, $TIME
          </p>
        </template>

        <div v-else>
          <NFormItem :label="t('admin.notificationForm.webhookUrl') + ' *'">
            <NInput v-model:value="webhookUrl" placeholder="https://..." />
          </NFormItem>
          <p class="mt-1 text-[11px] text-slate-400">{{ t('admin.notificationForm.webhookUrlHint') }}</p>
        </div>

        <div class="flex flex-col gap-2">
          <NCheckbox v-model:checked="active">{{ t('admin.notificationForm.active') }}</NCheckbox>
          <NCheckbox v-model:checked="isDefault">{{ t('admin.notificationForm.autoEnableNew') }}</NCheckbox>
        </div>

        <div v-if="secretKeys.length > 0" class="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400">
          <span>{{ t('admin.notificationForm.availableSecrets') }}</span>
          <NTag v-for="k in secretKeys" :key="k" size="small" :bordered="false">
            ${{ '{' + k + '}' }}
          </NTag>
        </div>

        <NAlert v-if="testResult" :type="testResult.ok ? 'success' : 'error'" :show-icon="false">
          <div class="flex items-start gap-2 text-xs">
            <CheckCircle2 v-if="testResult.ok" class="mt-0.5 h-4 w-4 shrink-0" />
            <AlertCircle v-else class="mt-0.5 h-4 w-4 shrink-0" />
            <span class="break-all">{{ testResult.text }}</span>
          </div>
        </NAlert>

        <NAlert v-if="formError" type="error" :show-icon="false">{{ formError }}</NAlert>
      </div>
    </NForm>

    <template #footer>
      <NButton secondary :loading="testing" class="mr-auto" @click="sendTest">
        <template #icon><Send class="h-3.5 w-3.5" /></template>
        {{ testing ? t('admin.testing') : t('admin.notificationForm.sendTest') }}
      </NButton>
      <NButton @click="emit('close')">{{ t('admin.cancel') }}</NButton>
      <NButton type="primary" :loading="saving" @click="handleSave">{{ t('admin.save') }}</NButton>
    </template>
  </AdminModal>
</template>
