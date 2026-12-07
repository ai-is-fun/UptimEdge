<script setup lang="ts">
import { defineAsyncComponent, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { ExternalLink, Plus, Trash2 } from '@lucide/vue'
import type { StatusPageRecord } from '@shared/types'
import { NButton, NCard, NEmpty, NTag } from 'naive-ui'
import { useAdminFeedback } from '@/composables/useAdminFeedback'
import { useDashboardStore } from '@/stores'

const StatusPageFormModal = defineAsyncComponent(
  () => import('@/components/admin/StatusPageFormModal.vue')
)

const { t } = useI18n()
const toast = useAdminFeedback()
const dashboardStore = useDashboardStore()

const modalOpen = ref(false)
const editingPage = ref<StatusPageRecord | null>(null)

function openCreate() {
  editingPage.value = null
  modalOpen.value = true
}

function openEdit(page: StatusPageRecord) {
  editingPage.value = page
  modalOpen.value = true
}

async function onSaved(page: StatusPageRecord) {
  modalOpen.value = false
  toast.success(t('admin.toast.savedPage', { slug: page.slug }))
  await dashboardStore.loadDashboard({ silent: true })
}

async function removePage(page: StatusPageRecord) {
  if (
    !(await toast.confirm({
      title: t('admin.confirm.deletePageTitle'),
      content: t('admin.confirm.deletePage', { slug: page.slug }),
      positiveText: t('admin.delete'),
    }))
  ) {
    return
  }
  try {
    await dashboardStore.removeStatusPage(page.slug)
    toast.success(t('admin.toast.deletedPage'))
  } catch (e: unknown) {
    toast.error(e instanceof Error ? e.message : t('admin.toast.deletePageFailed'))
  }
}
</script>

<template>
  <div class="space-y-4">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div class="min-w-0">
        <h2 class="text-lg font-bold">{{ t('admin.tabs.statusPages') }}</h2>
        <p class="text-xs text-slate-500 dark:text-slate-400">
          {{ t('admin.statusPages.subtitle') }}
        </p>
      </div>
      <NButton type="primary" @click="openCreate">
        <template #icon><Plus class="h-4 w-4" /></template>
        {{ t('admin.statusPages.newPage') }}
      </NButton>
    </div>

    <NCard v-if="dashboardStore.statusPages.length === 0" :bordered="true">
      <NEmpty :description="t('admin.statusPages.empty')" />
    </NCard>

    <div v-else class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <NCard v-for="sp in dashboardStore.statusPages" :key="sp.slug" size="small" :bordered="true">
        <div class="flex items-start justify-between gap-2">
          <h3 class="min-w-0 break-words font-bold">{{ sp.title }}</h3>
          <div class="flex shrink-0 flex-wrap items-center justify-end gap-1">
            <NTag v-if="sp.isDefault" size="small" round type="success" :bordered="false">
              {{ t('admin.statusPages.defaultBadge') }}
            </NTag>
            <NTag v-if="sp.password" size="small" round type="warning" :bordered="false">
              {{ t('admin.statusPages.lockedBadge') }}
            </NTag>
            <NTag v-if="!sp.published" size="small" round :bordered="false">
              {{ t('admin.statusPages.draftBadge') }}
            </NTag>
          </div>
        </div>
        <div class="mt-1 break-all font-mono text-xs text-slate-500">/s/{{ sp.slug }}</div>
        <p
          v-if="sp.description"
          class="mt-2 line-clamp-2 text-xs text-slate-500 dark:text-slate-400"
        >
          {{ sp.description }}
        </p>
        <div class="mt-3 text-xs text-slate-400">
          {{
            sp.groups.length > 0
              ? t(
                  'admin.statusPages.customGroupsCount',
                  { count: sp.groups.length },
                  sp.groups.length
                )
              : t('admin.statusPages.allActiveMonitors')
          }}
        </div>
        <template #action>
          <div class="flex items-center justify-between gap-2">
            <RouterLink
              :to="`/s/${sp.slug}`"
              class="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 hover:underline dark:text-emerald-400"
            >
              <span>{{ t('admin.statusPages.openPage') }}</span>
              <ExternalLink class="h-3 w-3" />
            </RouterLink>
            <div class="flex items-center gap-1.5">
              <NButton size="tiny" secondary @click="openEdit(sp)">
                {{ t('admin.edit') }}
              </NButton>
              <NButton
                v-if="dashboardStore.statusPages.length > 1"
                size="tiny"
                secondary
                type="error"
                :aria-label="t('admin.delete')"
                @click="removePage(sp)"
              >
                <Trash2 class="h-3.5 w-3.5" />
              </NButton>
            </div>
          </div>
        </template>
      </NCard>
    </div>

    <StatusPageFormModal
      v-if="modalOpen"
      :open="modalOpen"
      :status-page="editingPage"
      :monitors="dashboardStore.monitors"
      @close="modalOpen = false"
      @saved="onSaved"
    />
  </div>
</template>
