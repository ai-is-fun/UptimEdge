<script setup lang="ts">
import { computed, watchEffect } from 'vue'
import { RouterView, useRoute } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { NConfigProvider, darkTheme, enUS, zhCN, type GlobalThemeOverrides } from 'naive-ui'
import { useTheme } from '@/composables/useTheme'

const route = useRoute()
const { t, locale } = useI18n()
const { isDark } = useTheme()

const naiveTheme = computed(() => (isDark.value ? darkTheme : null))
const naiveLocale = computed(() => (locale.value === 'zh-CN' ? zhCN : enUS))

const themeOverrides = computed<GlobalThemeOverrides>(() => ({
  common: {
    primaryColor: isDark.value ? '#10b981' : '#059669',
    primaryColorHover: isDark.value ? '#34d399' : '#047857',
    primaryColorPressed: '#047857',
    primaryColorSuppl: '#10b981',
    borderRadius: '8px',
    fontFamily:
      "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, 'Noto Sans SC', sans-serif",
    ...(isDark.value
      ? {
          bodyColor: '#0b0f17',
          cardColor: '#111827',
          modalColor: '#111827',
          popoverColor: '#111827',
        }
      : {}),
  },
  Card: {
    borderRadius: '14px',
  },
  Layout: isDark.value
    ? {
        color: '#0b0f17',
        headerColor: '#0f1623',
        siderColor: '#0f1623',
      }
    : {
        color: '#f8fafc',
        headerColor: '#ffffff',
        siderColor: '#ffffff',
      },
}))

// Status pages set their own title once loaded; other routes get a localized one.
watchEffect(() => {
  const name = String(route.name ?? '')
  if (name === 'incidents' || name === 'status-incidents') {
    document.title = t('meta.incidents')
  } else if (name.startsWith('admin')) {
    document.title = t('meta.admin')
  }
})
</script>

<template>
  <NConfigProvider :theme="naiveTheme" :locale="naiveLocale" :theme-overrides="themeOverrides">
    <RouterView />
  </NConfigProvider>
</template>
