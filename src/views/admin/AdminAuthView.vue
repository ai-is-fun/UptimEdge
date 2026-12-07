<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { KeyRound, Lock, RefreshCw, ShieldAlert } from '@lucide/vue'
import { NAlert, NButton, NCard, NInput, NSpin } from 'naive-ui'
import { useAuthStore } from '@/stores'

const { t } = useI18n()
const authStore = useAuthStore()
const password = ref('')

const displayError = computed(() => {
  if (authStore.loginErrorCode === 'invalid_password') return t('auth.invalidPassword')
  if (authStore.loginErrorCode === 'not_configured') return t('admin.loginNotConfigured')
  if (authStore.loginErrorCode === 'unknown') {
    return authStore.loginError || t('admin.toast.operationFailed')
  }
  return ''
})

async function onSubmit() {
  if (!password.value) return
  const ok = await authStore.login(password.value)
  if (ok) {
    password.value = ''
  }
}
</script>

<template>
  <div v-if="authStore.checking" class="flex flex-1 items-center justify-center">
    <NSpin size="large" />
  </div>

  <!-- Onboarding: ADMIN_PASSWORD not configured -->
  <div
    v-else-if="!authStore.configured"
    class="mx-auto my-auto w-full max-w-lg px-3 py-8 sm:px-4 sm:py-12"
  >
    <NCard class="w-full" :bordered="true" content-style="padding: 1.75rem">
      <div
        class="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-amber-500/12 text-amber-600 dark:text-amber-400"
      >
        <ShieldAlert class="h-6 w-6" />
      </div>
      <h1 class="text-center text-lg font-bold">{{ t('admin.notConfiguredTitle') }}</h1>
      <p class="mt-2 text-center text-sm leading-relaxed text-slate-500 dark:text-slate-400">
        {{ t('admin.notConfiguredDesc') }}
      </p>
      <div
        class="mt-5 break-words rounded-xl bg-slate-50 p-4 font-mono text-xs text-slate-700 dark:bg-white/[0.04] dark:text-slate-300"
      >
        <div>{{ t('admin.onboarding.step1') }}</div>
        <div class="mt-1">→ {{ t('admin.onboarding.step2') }}</div>
        <div class="mt-1">→ {{ t('admin.onboarding.step3') }}</div>
        <div class="mt-1 text-emerald-600 dark:text-emerald-400">
          → {{ t('admin.onboarding.step4') }}
        </div>
      </div>
      <NButton type="primary" block class="mt-5" @click="authStore.checkStatus()">
        <template #icon><RefreshCw class="h-4 w-4" /></template>
        {{ t('admin.onboarding.checkAgain') }}
      </NButton>
    </NCard>
  </div>

  <!-- Login Screen -->
  <div v-else class="mx-auto my-auto w-full max-w-md px-4 py-12">
    <NCard class="w-full" :bordered="true" content-style="padding: 1.75rem">
      <div
        class="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-500/12 text-emerald-600 dark:text-emerald-400"
      >
        <Lock class="h-5 w-5" />
      </div>
      <h1 class="text-center text-lg font-bold">{{ t('admin.loginTitle') }}</h1>
      <p class="mt-1.5 text-center text-sm text-slate-500 dark:text-slate-400">
        {{ t('admin.loginDesc') }}
      </p>

      <form class="mt-6 space-y-3" @submit.prevent="onSubmit">
        <NInput
          v-model:value="password"
          type="password"
          show-password-on="click"
          autocomplete="current-password"
          :placeholder="t('admin.passwordPlaceholder')"
          :status="displayError ? 'error' : undefined"
        />
        <NAlert v-if="displayError" type="error" :show-icon="false">{{ displayError }}</NAlert>
        <NButton
          type="primary"
          attr-type="submit"
          block
          :loading="authStore.loggingIn"
          :disabled="!password"
        >
          <template #icon><KeyRound class="h-4 w-4" /></template>
          {{ t('admin.signIn') }}
        </NButton>
      </form>
    </NCard>
  </div>
</template>
