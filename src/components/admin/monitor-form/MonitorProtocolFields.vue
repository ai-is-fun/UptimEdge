<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { Copy } from '@lucide/vue'
import { NAlert, NButton, NFormItem, NInput, NSelect } from 'naive-ui'
import type { MonitorType } from '@shared/types'

defineProps<{
  type: MonitorType
  pushEndpointPreview: string
}>()

const emit = defineEmits<{
  copyPushUrl: []
}>()

const method = defineModel<'GET' | 'POST' | 'PUT' | 'PATCH' | 'HEAD' | 'OPTIONS'>('method', {
  required: true,
})
const target = defineModel<string>('target', { required: true })
const dnsRecordType = defineModel<'A' | 'AAAA' | 'CNAME' | 'MX' | 'TXT' | 'NS'>('dnsRecordType', {
  required: true,
})
const dnsExpected = defineModel<string>('dnsExpected', { required: true })
const dohUrl = defineModel<string>('dohUrl', { required: true })

const { t } = useI18n()

const METHOD_OPTIONS = ['GET', 'POST', 'PUT', 'PATCH', 'HEAD', 'OPTIONS'].map((m) => ({
  label: m,
  value: m,
}))
const DNS_TYPE_OPTIONS = ['A', 'AAAA', 'CNAME', 'MX', 'TXT', 'NS'].map((m) => ({
  label: m,
  value: m,
}))
</script>

<template>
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
      <NInput
        v-model:value="dnsExpected"
        :placeholder="t('admin.monitorForm.expectedRecordPlaceholder')"
      />
    </NFormItem>
    <NFormItem :label="t('admin.monitorForm.dohResolver')">
      <NInput v-model:value="dohUrl" :placeholder="t('admin.monitorForm.dohResolverPlaceholder')" />
    </NFormItem>
  </div>

  <NAlert
    v-else-if="type === 'push'"
    type="info"
    :title="t('admin.monitorForm.pushTitle')"
    :bordered="false"
  >
    <p>{{ t('admin.monitorForm.pushDesc') }}</p>
    <div v-if="pushEndpointPreview" class="mt-2 flex items-center gap-2">
      <NInput :value="pushEndpointPreview" readonly size="small" />
      <NButton size="small" secondary :aria-label="t('common.copy')" @click="emit('copyPushUrl')">
        <Copy class="h-3.5 w-3.5" />
      </NButton>
    </div>
  </NAlert>
</template>
