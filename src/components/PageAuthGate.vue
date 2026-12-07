<script setup lang="ts">
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Lock, ArrowRight } from '@lucide/vue'
import { NAlert, NButton, NCard, NInput } from 'naive-ui'

const props = defineProps<{
  slug: string
  title?: string
}>()

const emit = defineEmits<{
  unlocked: []
}>()

const { t } = useI18n()
const password = ref('')
const submitting = ref(false)
const errorMsg = ref('')

async function submit() {
  if (!password.value) return
  submitting.value = true
  errorMsg.value = ''
  try {
    const resp = await fetch(`/api/status/${encodeURIComponent(props.slug)}/unlock`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ password: password.value }),
    })
    if (!resp.ok) {
      errorMsg.value = t('auth.invalidPassword')
      return
    }
    password.value = ''
    emit('unlocked')
  } catch {
    errorMsg.value = t('auth.invalidPassword')
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <div class="mx-auto flex min-h-[70vh] max-w-md items-center justify-center px-3 sm:px-4">
    <NCard class="w-full" :bordered="true" content-style="padding: 1.5rem">
      <div
        class="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-slate-100 text-slate-700 dark:bg-white/10 dark:text-slate-200"
      >
        <Lock class="h-5 w-5" />
      </div>
      <h1 class="text-center text-lg font-semibold text-slate-900 dark:text-slate-100">
        {{ title || t('auth.pageLockedTitle') }}
      </h1>
      <p class="mt-1.5 text-center text-sm text-slate-500 dark:text-slate-400">
        {{ t('auth.pageLockedDesc') }}
      </p>

      <form class="mt-6 space-y-3" @submit.prevent="submit">
        <NInput
          v-model:value="password"
          type="password"
          show-password-on="click"
          autocomplete="current-password"
          :placeholder="t('auth.passwordPlaceholder')"
          :status="errorMsg ? 'error' : undefined"
        />
        <NAlert v-if="errorMsg" type="error" :show-icon="false">{{ errorMsg }}</NAlert>
        <NButton type="primary" attr-type="submit" block :loading="submitting" :disabled="!password">
          <template #icon><ArrowRight class="h-4 w-4" /></template>
          {{ t('auth.unlock') }}
        </NButton>
      </form>
    </NCard>
  </div>
</template>
