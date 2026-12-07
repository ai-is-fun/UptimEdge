<script setup lang="ts">
import { computed } from 'vue'
import {
  NConfigProvider,
  NDialogProvider,
  NMessageProvider,
  dateEnUS,
  dateZhCN,
} from 'naive-ui'
import { useI18n } from 'vue-i18n'
import AdminConsole from '@/views/admin/AdminConsole.vue'

const { locale } = useI18n()
const naiveDateLocale = computed(() => (locale.value === 'zh-CN' ? dateZhCN : dateEnUS))
</script>

<template>
  <NConfigProvider :date-locale="naiveDateLocale">
    <NMessageProvider placement="top-right">
      <NDialogProvider>
        <AdminConsole />
      </NDialogProvider>
    </NMessageProvider>
  </NConfigProvider>
</template>
