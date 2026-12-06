<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import type { PublicSiteInfoResponse } from '@shared/types'
import LandingPageView from '@/views/LandingPageView.vue'
import StatusPageView from '@/views/StatusPageView.vue'

const hasEmbedHash = ref(Boolean(window.location.hash.replace(/^#/, '')))
const site = ref<PublicSiteInfoResponse | null>(null)
const loading = ref(!hasEmbedHash.value)

function onHashChange() {
  hasEmbedHash.value = Boolean(window.location.hash.replace(/^#/, ''))
}

onMounted(async () => {
  window.addEventListener('hashchange', onHashChange)
  if (hasEmbedHash.value) return
  try {
    const resp = await fetch('/api/site', { credentials: 'same-origin' })
    if (resp.ok) {
      site.value = (await resp.json()) as PublicSiteInfoResponse
    } else {
      site.value = {
        homePageMode: 'landing',
        defaultStatusPageSlug: 'default',
        publicStatusPages: [],
      }
    }
  } catch {
    site.value = {
      homePageMode: 'landing',
      defaultStatusPageSlug: 'default',
      publicStatusPages: [],
    }
  } finally {
    loading.value = false
  }
})

onUnmounted(() => {
  window.removeEventListener('hashchange', onHashChange)
})
</script>

<template>
  <StatusPageView v-if="hasEmbedHash" />
  <div v-else-if="loading" class="flex min-h-screen items-center justify-center">
    <div class="h-6 w-6 animate-spin rounded-full border-2 border-emerald-500 border-t-transparent" />
  </div>
  <StatusPageView v-else-if="site?.homePageMode === 'status'" />
  <LandingPageView v-else-if="site" :site="site" />
</template>
