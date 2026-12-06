<script setup lang="ts">
import { watchEffect } from 'vue'
import { RouterView, useRoute } from 'vue-router'
import { useI18n } from 'vue-i18n'

const route = useRoute()
const { t } = useI18n()

// Status pages set their own title once loaded; other routes get a localized one.
watchEffect(() => {
  if (route.name === 'incidents') document.title = t('meta.incidents')
  else if (route.name === 'admin') document.title = t('meta.admin')
})
</script>

<template>
  <RouterView />
</template>
