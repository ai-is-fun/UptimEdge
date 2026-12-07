<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { ChevronDown, Plus, Trash2 } from '@lucide/vue'
import { NAutoComplete, NButton, NCheckbox, NFormItem, NInput, NTag } from 'naive-ui'
import type { MonitorType } from '@shared/types'
import { useEscapeDismiss } from '@/composables/useEscapeDismiss'

defineProps<{
  type: MonitorType
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'HEAD' | 'OPTIONS'
  secretKeys: string[]
}>()

const expectedCodesStr = defineModel<string>('expectedCodesStr', { required: true })
const keyword = defineModel<string>('keyword', { required: true })
const forbiddenKeyword = defineModel<string>('forbiddenKeyword', { required: true })
const jsonPath = defineModel<string>('jsonPath', { required: true })
const jsonExpected = defineModel<string>('jsonExpected', { required: true })
const headerRows = defineModel<Array<{ key: string; value: string }>>('headerRows', {
  required: true,
})
const body = defineModel<string>('body', { required: true })
const followRedirects = defineModel<boolean>('followRedirects', { required: true })
const checkProxy = defineModel<string>('checkProxy', { required: true })
const checkProxyFallback = defineModel<boolean>('checkProxyFallback', { required: true })

const { t } = useI18n()
const geoEscape = useEscapeDismiss('.geo-proxy-ac-menu')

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
  return all.filter((p) => p.label.toLowerCase().includes(q) || p.value.toLowerCase().includes(q))
})

function onGeoProxyUpdate(v: string | null) {
  geoEscape.dismissed.value = false
  if (!v) {
    checkProxy.value = ''
    return
  }
  const matched = geoProxyPresets.value.find((p) => p.label === v)
  checkProxy.value = matched ? matched.value : v
}

function onGeoProxySelect(v: string | number) {
  geoEscape.dismissed.value = true
  checkProxy.value = String(v)
}

function addHeaderRow() {
  headerRows.value = [...headerRows.value, { key: '', value: '' }]
}

function removeHeaderRow(idx: number) {
  headerRows.value = headerRows.value.filter((_, i) => i !== idx)
}
</script>

<template>
  <div class="space-y-4 pt-1">
    <template v-if="type === 'http'">
      <div class="grid gap-3 sm:grid-cols-3">
        <NFormItem :label="t('admin.monitorForm.expectedCodes')">
          <NInput
            v-model:value="expectedCodesStr"
            :placeholder="t('admin.monitorForm.expectedCodesPlaceholder')"
          />
        </NFormItem>
        <NFormItem :label="t('admin.monitorForm.requiredKeyword')">
          <NInput
            v-model:value="keyword"
            :placeholder="t('admin.monitorForm.requiredKeywordPlaceholder')"
          />
        </NFormItem>
        <NFormItem :label="t('admin.monitorForm.forbiddenKeyword')">
          <NInput
            v-model:value="forbiddenKeyword"
            :placeholder="t('admin.monitorForm.forbiddenKeywordPlaceholder')"
          />
        </NFormItem>
      </div>
      <div class="grid gap-3 sm:grid-cols-2">
        <NFormItem :label="t('admin.monitorForm.jsonPath')">
          <NInput
            v-model:value="jsonPath"
            :placeholder="t('admin.monitorForm.jsonPathPlaceholder')"
          />
        </NFormItem>
        <NFormItem :label="t('admin.monitorForm.expectedJsonValue')">
          <NInput
            v-model:value="jsonExpected"
            :placeholder="t('admin.monitorForm.expectedJsonPlaceholder')"
          />
        </NFormItem>
      </div>

      <div>
        <div class="mb-1 flex items-center justify-between">
          <span class="text-xs font-medium text-slate-600 dark:text-slate-300">
            {{ t('admin.monitorForm.customHeaders') }}
          </span>
          <NButton size="tiny" text type="primary" @click="addHeaderRow">
            <Plus class="mr-1 h-3.5 w-3.5" /> {{ t('admin.monitorForm.addHeader') }}
          </NButton>
        </div>
        <p class="mb-2 text-[11px] text-slate-400">
          {{ t('admin.monitorForm.customHeadersHint') }}
        </p>
        <div v-if="headerRows.length > 0" class="space-y-2">
          <div
            v-for="(row, idx) in headerRows"
            :key="idx"
            class="flex flex-col gap-2 rounded-lg border border-slate-200/70 p-2 sm:flex-row sm:items-center sm:border-0 sm:p-0 dark:border-white/10"
          >
            <div class="flex items-center gap-2 sm:flex-1">
              <NInput
                v-model:value="row.key"
                class="flex-1"
                :placeholder="t('admin.monitorForm.headerKeyPlaceholder')"
              />
              <span class="sm:hidden">
                <NButton
                  size="small"
                  quaternary
                  type="error"
                  :aria-label="t('admin.delete')"
                  @click="removeHeaderRow(idx)"
                >
                  <Trash2 class="h-4 w-4" />
                </NButton>
              </span>
            </div>
            <NInput
              v-model:value="row.value"
              class="sm:flex-1"
              :placeholder="t('admin.monitorForm.headerValuePlaceholder')"
            />
            <span class="hidden sm:inline-flex">
              <NButton
                size="small"
                quaternary
                type="error"
                :aria-label="t('admin.delete')"
                @click="removeHeaderRow(idx)"
              >
                <Trash2 class="h-4 w-4" />
              </NButton>
            </span>
          </div>
        </div>
      </div>

      <NFormItem
        v-if="['POST', 'PUT', 'PATCH'].includes(method)"
        :label="t('admin.monitorForm.requestBody')"
      >
        <NInput
          v-model:value="body"
          type="textarea"
          :autosize="{ minRows: 2, maxRows: 8 }"
          :placeholder="t('admin.monitorForm.requestBodyPlaceholder')"
        />
      </NFormItem>

      <NCheckbox v-model:checked="followRedirects">
        {{ t('admin.monitorForm.followRedirects') }}
      </NCheckbox>
    </template>

    <template v-if="type !== 'push'">
      <NFormItem :label="t('admin.monitorForm.geoProxy')">
        <div class="w-full" @keydown="geoEscape.onKeydown" @mousedown="geoEscape.onMousedown">
          <NAutoComplete
            :value="checkProxy"
            :options="geoProxyOptions"
            :get-show="() => !geoEscape.dismissed.value && geoProxyOptions.length > 0"
            :menu-props="{ class: 'geo-proxy-ac-menu' }"
            blur-after-select
            clearable
            :placeholder="t('admin.monitorForm.geoProxyPlaceholder')"
            data-testid="geo-proxy-autocomplete"
            @update:value="onGeoProxyUpdate"
            @select="onGeoProxySelect"
            @focus="geoEscape.onFocus"
            @blur="geoEscape.onBlur"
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

    <div
      v-if="secretKeys.length > 0"
      class="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400"
    >
      <span>{{ t('admin.monitorForm.availableSecrets') }}</span>
      <NTag v-for="k in secretKeys" :key="k" size="small" :bordered="false">
        ${{ '{' + k + '}' }}
      </NTag>
    </div>
  </div>
</template>
