<script setup lang="ts">
import { computed } from 'vue'
import {
  NConfigProvider,
  NDialogProvider,
  NMessageProvider,
  darkTheme,
  dateEnUS,
  dateZhCN,
  enUS,
  zhCN,
  type GlobalThemeOverrides,
} from 'naive-ui'
import { useI18n } from 'vue-i18n'
import { useTheme } from '@/composables/useTheme'
import AdminConsole from '@/views/admin/AdminConsole.vue'

const { locale } = useI18n()
const { isDark } = useTheme()

const naiveTheme = computed(() => (isDark.value ? darkTheme : null))
const naiveLocale = computed(() => (locale.value === 'zh-CN' ? zhCN : enUS))
const naiveDateLocale = computed(() => (locale.value === 'zh-CN' ? dateZhCN : dateEnUS))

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
</script>

<template>
  <NConfigProvider
    :theme="naiveTheme"
    :locale="naiveLocale"
    :date-locale="naiveDateLocale"
    :theme-overrides="themeOverrides"
  >
    <NMessageProvider placement="top-right">
      <NDialogProvider>
        <AdminConsole />
      </NDialogProvider>
    </NMessageProvider>
  </NConfigProvider>
</template>
