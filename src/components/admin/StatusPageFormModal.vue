<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { Plus, Trash2, FolderPlus } from '@lucide/vue'
import type {
  MonitorRecord,
  StatusPageGroup,
  StatusPageLink,
  StatusPageRecord,
} from '@shared/types'
import {
  NAlert,
  NButton,
  NCheckbox,
  NForm,
  NFormItem,
  NInput,
  NSelect,
  NTabPane,
  NTabs,
} from 'naive-ui'
import { createStatusPage, updateStatusPage } from '@/api'
import AdminModal from '@/components/admin/AdminModal.vue'

const props = defineProps<{
  open: boolean
  statusPage: StatusPageRecord | null
  monitors: MonitorRecord[]
}>()

const emit = defineEmits<{
  close: []
  saved: [page: StatusPageRecord]
}>()

const { t } = useI18n()
const activeTab = ref('basic')
const importGroupValue = ref<string | null>(null)
const monitorOptions = computed(() =>
  props.monitors.map((m) => ({
    label: m.groupName ? `${m.groupName} / ${m.name}` : m.name,
    value: m.id,
  }))
)

const availableMonitorGroups = computed(() => {
  const byKey = new Map<string, { key: string; name: string; monitorIds: string[] }>()
  for (const m of props.monitors) {
    const rawGroup = m.groupName.trim()
    const key = rawGroup || '__ungrouped__'
    const name = rawGroup || t('admin.monitors.ungrouped')
    const existing = byKey.get(key)
    if (existing) {
      existing.monitorIds.push(m.id)
    } else {
      byKey.set(key, { key, name, monitorIds: [m.id] })
    }
  }
  return Array.from(byKey.values()).map((entry) => ({
    ...entry,
    count: entry.monitorIds.length,
  }))
})

const importGroupOptions = computed(() =>
  availableMonitorGroups.value.map((g) => ({
    label: `${g.name} (${g.count})`,
    value: g.key,
  }))
)

const slug = ref('')
const title = ref('')
const description = ref('')
const logoUrl = ref('')
const faviconUrl = ref('')
const customFooter = ref('')
const published = ref(true)
const isDefault = ref(false)
const password = ref('')
const badgeAuthExempt = ref(true)
const showPoweredBy = ref(true)
const links = ref<StatusPageLink[]>([])
const groups = ref<StatusPageGroup[]>([])

const saving = ref(false)
const formError = ref('')

watch(
  () => [props.open, props.statusPage] as const,
  ([isOpen, page]) => {
    if (!isOpen) return
    formError.value = ''
    activeTab.value = 'basic'
    importGroupValue.value = null
    if (page) {
      slug.value = page.slug
      title.value = page.title
      description.value = page.description
      logoUrl.value = page.logoUrl
      faviconUrl.value = page.faviconUrl
      customFooter.value = page.customFooter
      published.value = page.published
      isDefault.value = page.isDefault
      password.value = page.password
      badgeAuthExempt.value = page.badgeAuthExempt
      showPoweredBy.value = page.showPoweredBy
      links.value = page.links.map((l) => ({ ...l }))
      groups.value = page.groups.map((g) => ({ name: g.name, monitorIds: [...g.monitorIds] }))
    } else {
      slug.value = ''
      title.value = ''
      description.value = ''
      logoUrl.value = ''
      faviconUrl.value = ''
      customFooter.value = ''
      published.value = true
      isDefault.value = false
      password.value = ''
      badgeAuthExempt.value = true
      showPoweredBy.value = true
      links.value = []
      groups.value = []
    }
  },
  { immediate: true }
)

function addGroup() {
  groups.value.push({
    name: t('admin.statusPageForm.defaultGroupName', { index: groups.value.length + 1 }),
    monitorIds: [],
  })
}

function importMonitorGroup(groupKey: string | null) {
  if (!groupKey) return
  const found = availableMonitorGroups.value.find((g) => g.key === groupKey)
  if (!found) {
    importGroupValue.value = null
    return
  }
  const existing = groups.value.find(
    (g) => g.name.trim().toLowerCase() === found.name.trim().toLowerCase()
  )
  if (existing) {
    existing.monitorIds = Array.from(new Set([...existing.monitorIds, ...found.monitorIds]))
  } else {
    groups.value.push({ name: found.name, monitorIds: [...found.monitorIds] })
  }
  importGroupValue.value = null
}

function importAllMonitorGroups() {
  for (const g of availableMonitorGroups.value) {
    importMonitorGroup(g.key)
  }
}

async function handleSave() {
  formError.value = ''
  const cleanSlug = slug.value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '-')
  if (!cleanSlug || !title.value.trim()) {
    formError.value = t('admin.statusPageForm.slugAndTitleRequired')
    return
  }

  saving.value = true
  try {
    const basePayload = {
      title: title.value.trim(),
      description: description.value.trim(),
      logoUrl: logoUrl.value.trim(),
      faviconUrl: faviconUrl.value.trim(),
      customFooter: customFooter.value.trim(),
      published: published.value,
      isDefault: isDefault.value,
      password: password.value,
      badgeAuthExempt: badgeAuthExempt.value,
      showPoweredBy: showPoweredBy.value,
      links: links.value.filter((l) => l.label.trim() && l.url.trim()),
      groups: groups.value
        .filter((g) => g.name.trim())
        .map((g) => ({ name: g.name.trim(), monitorIds: g.monitorIds })),
    }
    const data = props.statusPage
      ? await updateStatusPage(props.statusPage.slug, basePayload)
      : await createStatusPage({ slug: cleanSlug, ...basePayload })
    emit('saved', data.statusPage)
  } catch (e: unknown) {
    formError.value = e instanceof Error ? e.message : String(e)
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <AdminModal
    :open="open"
    :title="
      statusPage
        ? t('admin.statusPageForm.editTitle', { slug: statusPage.slug })
        : t('admin.statusPageForm.newTitle')
    "
    max-width="44rem"
    @close="emit('close')"
  >
    <NForm label-placement="top" size="small" :show-feedback="false" @submit.prevent>
      <NTabs v-model:value="activeTab" type="line" size="small" animated>
        <NTabPane name="basic" :tab="t('admin.statusPageForm.tabBasic')">
          <div class="space-y-4 pt-1">
            <div class="grid gap-3 sm:grid-cols-2">
              <NFormItem :label="t('admin.statusPageForm.slug') + ' *'">
                <div class="w-full">
                  <NInput
                    v-model:value="slug"
                    :disabled="Boolean(statusPage)"
                    :placeholder="t('admin.statusPageForm.slugPlaceholder')"
                  />
                  <p class="mt-1 text-[11px] text-slate-400">
                    {{
                      statusPage
                        ? t('admin.statusPageForm.slugReadonlyHint')
                        : t('admin.statusPageForm.slugHint')
                    }}
                  </p>
                </div>
              </NFormItem>
              <NFormItem :label="t('admin.statusPageForm.pageTitle') + ' *'">
                <NInput
                  v-model:value="title"
                  :placeholder="t('admin.statusPageForm.pageTitlePlaceholder')"
                />
              </NFormItem>
            </div>
            <NFormItem :label="t('admin.statusPageForm.description')">
              <NInput
                v-model:value="description"
                :placeholder="t('admin.statusPageForm.descriptionPlaceholder')"
              />
            </NFormItem>
            <div class="grid gap-3 sm:grid-cols-2">
              <NFormItem :label="t('admin.statusPageForm.logoUrl')">
                <NInput
                  v-model:value="logoUrl"
                  :placeholder="t('admin.statusPageForm.logoUrlPlaceholder')"
                />
              </NFormItem>
              <NFormItem :label="t('admin.statusPageForm.faviconUrl')">
                <NInput v-model:value="faviconUrl" placeholder="https://example.com/favicon.ico" />
              </NFormItem>
            </div>
            <NFormItem :label="t('admin.statusPageForm.pagePassword')">
              <NInput
                v-model:value="password"
                type="password"
                show-password-on="click"
                :placeholder="t('admin.statusPageForm.pagePasswordPlaceholder')"
              />
            </NFormItem>
            <div class="flex flex-col gap-2">
              <NCheckbox v-model:checked="published">{{
                t('admin.statusPageForm.published')
              }}</NCheckbox>
              <NCheckbox v-model:checked="isDefault">{{
                t('admin.statusPageForm.setAsDefault')
              }}</NCheckbox>
            </div>
          </div>
        </NTabPane>

        <NTabPane name="groups" :tab="t('admin.statusPageForm.tabGroups')">
          <div class="space-y-3 pt-1">
            <div class="flex items-center justify-between gap-2">
              <p class="text-[11px] text-slate-400">
                {{ t('admin.statusPageForm.monitorGroupsHint') }}
              </p>
              <NButton size="tiny" text type="primary" class="shrink-0" @click="addGroup">
                <Plus class="mr-1 h-3.5 w-3.5" /> {{ t('admin.statusPageForm.addGroup') }}
              </NButton>
            </div>
            <div
              v-if="availableMonitorGroups.length > 0"
              class="flex flex-col gap-2 rounded-xl border border-slate-200/70 bg-slate-50/70 p-2.5 sm:flex-row sm:items-center dark:border-white/10 dark:bg-white/[0.03]"
            >
              <div class="min-w-0 flex-1">
                <NSelect
                  v-model:value="importGroupValue"
                  filterable
                  clearable
                  size="small"
                  :options="importGroupOptions"
                  :placeholder="t('admin.statusPageForm.importGroupPlaceholder')"
                  data-testid="status-page-import-group-select"
                  @update:value="importMonitorGroup"
                />
              </div>
              <NButton
                size="small"
                secondary
                data-testid="status-page-import-all-groups-btn"
                @click="importAllMonitorGroups"
              >
                <template #icon><FolderPlus class="h-3.5 w-3.5" /></template>
                {{ t('admin.statusPageForm.importAllGroups') }}
              </NButton>
            </div>
            <div
              v-for="(g, gi) in groups"
              :key="gi"
              class="space-y-2 rounded-xl border border-slate-200/80 p-3 dark:border-white/10"
            >
              <div class="flex items-center gap-2">
                <NInput
                  v-model:value="g.name"
                  :placeholder="t('admin.statusPageForm.groupNamePlaceholder')"
                />
                <NButton
                  size="small"
                  quaternary
                  type="error"
                  :aria-label="t('admin.delete')"
                  @click="groups.splice(gi, 1)"
                >
                  <Trash2 class="h-4 w-4" />
                </NButton>
              </div>
              <NSelect
                v-model:value="g.monitorIds"
                multiple
                filterable
                :options="monitorOptions"
                :placeholder="t('admin.statusPageForm.selectMonitorsPlaceholder')"
              />
            </div>
          </div>
        </NTabPane>

        <NTabPane name="links" :tab="t('admin.statusPageForm.tabLinksFooter')">
          <div class="space-y-4 pt-1">
            <div>
              <div class="mb-2 flex items-center justify-between">
                <span class="text-xs font-medium text-slate-600 dark:text-slate-300">{{
                  t('admin.statusPageForm.navLinks')
                }}</span>
                <NButton
                  size="tiny"
                  text
                  type="primary"
                  @click="links.push({ label: '', url: '', highlight: false })"
                >
                  <Plus class="mr-1 h-3.5 w-3.5" /> {{ t('admin.statusPageForm.addLink') }}
                </NButton>
              </div>
              <div class="space-y-2">
                <div
                  v-for="(l, li) in links"
                  :key="li"
                  class="flex flex-col gap-2 rounded-lg border border-slate-200/70 p-2.5 sm:flex-row sm:items-center sm:border-0 sm:p-0 dark:border-white/10"
                >
                  <div class="flex items-center gap-2">
                    <NInput
                      v-model:value="l.label"
                      class="flex-1 sm:!w-40 sm:flex-none"
                      :placeholder="t('admin.statusPageForm.linkLabelPlaceholder')"
                    />
                    <span class="sm:hidden">
                      <NButton
                        size="small"
                        quaternary
                        type="error"
                        :aria-label="t('admin.delete')"
                        @click="links.splice(li, 1)"
                      >
                        <Trash2 class="h-4 w-4" />
                      </NButton>
                    </span>
                  </div>
                  <NInput
                    v-model:value="l.url"
                    class="min-w-0 flex-1"
                    :placeholder="t('admin.statusPageForm.linkUrlPlaceholder')"
                  />
                  <div class="flex items-center justify-between gap-2 sm:shrink-0">
                    <NCheckbox v-model:checked="l.highlight">{{
                      t('admin.statusPageForm.linkHighlight')
                    }}</NCheckbox>
                    <span class="hidden sm:inline-flex">
                      <NButton
                        size="small"
                        quaternary
                        type="error"
                        :aria-label="t('admin.delete')"
                        @click="links.splice(li, 1)"
                      >
                        <Trash2 class="h-4 w-4" />
                      </NButton>
                    </span>
                  </div>
                </div>
              </div>
            </div>
            <NFormItem :label="t('admin.statusPageForm.customFooter')">
              <NInput
                v-model:value="customFooter"
                :placeholder="t('admin.statusPageForm.customFooterPlaceholder')"
              />
            </NFormItem>
            <div class="flex flex-col gap-2">
              <NCheckbox v-model:checked="badgeAuthExempt">{{
                t('admin.statusPageForm.allowPublicBadge')
              }}</NCheckbox>
              <NCheckbox v-model:checked="showPoweredBy">{{
                t('admin.statusPageForm.showPoweredBy')
              }}</NCheckbox>
            </div>
          </div>
        </NTabPane>
      </NTabs>

      <NAlert v-if="formError" class="mt-4" type="error" :show-icon="false">{{ formError }}</NAlert>
    </NForm>

    <template #footer>
      <NButton @click="emit('close')">{{ t('admin.cancel') }}</NButton>
      <NButton type="primary" :loading="saving" @click="handleSave">{{ t('admin.save') }}</NButton>
    </template>
  </AdminModal>
</template>
