<script setup lang="ts">
import { ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { Plus, Trash2 } from 'lucide-vue-next'
import type {
  MonitorRecord,
  StatusPageGroup,
  StatusPageLink,
  StatusPageRecord,
} from '@shared/types'
import ModalDialog from '@/components/ModalDialog.vue'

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
  groups.value.push({ name: `Group ${groups.value.length + 1}`, monitorIds: [] })
}

function toggleMonitorInGroup(groupIdx: number, monitorId: string) {
  const g = groups.value[groupIdx]
  if (!g) return
  if (g.monitorIds.includes(monitorId)) {
    g.monitorIds = g.monitorIds.filter((id) => id !== monitorId)
  } else {
    g.monitorIds.push(monitorId)
  }
}

async function handleSave() {
  formError.value = ''
  const cleanSlug = slug.value.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '-')
  if (!cleanSlug || !title.value.trim()) {
    formError.value = 'Slug and Title are required.'
    return
  }

  saving.value = true
  try {
    const isEdit = Boolean(props.statusPage)
    const endpoint = isEdit
      ? `/api/admin/status-pages/${encodeURIComponent(props.statusPage!.slug)}`
      : '/api/admin/status-pages'
    const resp = await fetch(endpoint, {
      method: isEdit ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({
        slug: cleanSlug,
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
      }),
    })
    const data = (await resp.json()) as { statusPage?: StatusPageRecord; error?: string }
    if (!resp.ok || !data.statusPage) {
      formError.value = data.error || `HTTP ${resp.status}`
      return
    }
    emit('saved', data.statusPage)
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <ModalDialog
    :open="open"
    :title="statusPage ? `Edit Status Page: /status/${statusPage.slug}` : 'New Status Page'"
    max-width="46rem"
    @close="emit('close')"
  >
    <div class="space-y-4">
      <div class="grid gap-3 sm:grid-cols-2">
        <div>
          <label class="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
            Slug * (`/status/&lt;slug&gt;`)
          </label>
          <input
            v-model="slug"
            type="text"
            class="input-base font-mono"
            :disabled="Boolean(statusPage)"
            placeholder="public"
          />
        </div>
        <div>
          <label class="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
            Page Title *
          </label>
          <input v-model="title" type="text" class="input-base" placeholder="Acme Status" />
        </div>
      </div>

      <div>
        <label class="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
          Description
        </label>
        <input
          v-model="description"
          type="text"
          class="input-base"
          placeholder="Real-time operational status and uptime history."
        />
      </div>

      <div class="grid gap-3 sm:grid-cols-2">
        <div>
          <label class="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
            Custom Logo URL (optional)
          </label>
          <input v-model="logoUrl" type="text" class="input-base" placeholder="https://.../logo.svg" />
        </div>
        <div>
          <label class="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
            Page Password (optional, overrides SITE_PASSWORD)
          </label>
          <input
            v-model="password"
            type="text"
            class="input-base font-mono"
            placeholder="Leave empty for public"
          />
        </div>
      </div>

      <!-- Monitor Groups -->
      <div>
        <div class="mb-1.5 flex items-center justify-between">
          <div>
            <label class="text-xs font-medium text-slate-600 dark:text-slate-300">
              Monitor Groups (leave empty to display all active monitors automatically)
            </label>
          </div>
          <button
            type="button"
            class="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 hover:underline dark:text-emerald-400"
            @click="addGroup"
          >
            <Plus class="h-3.5 w-3.5" /> Add Group
          </button>
        </div>

        <div v-if="groups.length > 0" class="space-y-3">
          <div
            v-for="(g, gIdx) in groups"
            :key="gIdx"
            class="rounded-xl border border-slate-200 p-3 dark:border-white/10"
          >
            <div class="mb-2 flex items-center gap-2">
              <input v-model="g.name" type="text" class="input-base" placeholder="Group name" />
              <button
                type="button"
                class="rounded-lg p-2 text-slate-400 hover:bg-red-500/10 hover:text-red-500"
                @click="groups.splice(gIdx, 1)"
              >
                <Trash2 class="h-4 w-4" />
              </button>
            </div>
            <div class="flex flex-wrap gap-1.5">
              <button
                v-for="mon in monitors"
                :key="mon.id"
                type="button"
                class="cursor-pointer rounded-lg border px-2 py-1 text-xs transition"
                :class="
                  g.monitorIds.includes(mon.id)
                    ? 'border-emerald-500 bg-emerald-500/12 font-medium text-emerald-700 dark:text-emerald-300'
                    : 'border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-white/10 dark:text-slate-300 dark:hover:bg-white/10'
                "
                @click="toggleMonitorInGroup(gIdx, mon.id)"
              >
                {{ mon.name }}
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- Header Links -->
      <div>
        <div class="mb-1.5 flex items-center justify-between">
          <label class="text-xs font-medium text-slate-600 dark:text-slate-300">
            Navigation Links
          </label>
          <button
            type="button"
            class="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 hover:underline dark:text-emerald-400"
            @click="links.push({ label: '', url: '', highlight: false })"
          >
            <Plus class="h-3.5 w-3.5" /> Add Link
          </button>
        </div>
        <div v-if="links.length > 0" class="space-y-2">
          <div v-for="(item, idx) in links" :key="idx" class="flex items-center gap-2">
            <input v-model="item.label" type="text" class="input-base" placeholder="GitHub" />
            <input v-model="item.url" type="text" class="input-base" placeholder="https://github.com/..." />
            <label class="flex shrink-0 items-center gap-1 text-xs">
              <input v-model="item.highlight" type="checkbox" class="rounded" />
              <span>Accent</span>
            </label>
            <button
              type="button"
              class="rounded-lg p-2 text-slate-400 hover:bg-red-500/10 hover:text-red-500"
              @click="links.splice(idx, 1)"
            >
              <Trash2 class="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      <div>
        <label class="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
          Custom Footer HTML (optional)
        </label>
        <textarea v-model="customFooter" rows="2" class="input-base font-mono text-xs" />
      </div>

      <div class="flex flex-wrap items-center gap-5 text-xs text-slate-700 dark:text-slate-300">
        <label class="flex cursor-pointer items-center gap-2">
          <input v-model="published" type="checkbox" class="rounded" />
          <span>Published</span>
        </label>
        <label class="flex cursor-pointer items-center gap-2">
          <input v-model="isDefault" type="checkbox" class="rounded" />
          <span>Set as Default Homepage (`/`)</span>
        </label>
        <label class="flex cursor-pointer items-center gap-2">
          <input v-model="badgeAuthExempt" type="checkbox" class="rounded" />
          <span>Allow Public `/api/badge`</span>
        </label>
        <label class="flex cursor-pointer items-center gap-2">
          <input v-model="showPoweredBy" type="checkbox" class="rounded" />
          <span>Show Powered By</span>
        </label>
      </div>

      <p v-if="formError" class="text-xs font-medium text-red-600 dark:text-red-400">
        {{ formError }}
      </p>
    </div>

    <template #footer>
      <button type="button" class="btn-secondary" @click="emit('close')">
        {{ t('admin.cancel') }}
      </button>
      <button type="button" class="btn-primary" :disabled="saving" @click="handleSave">
        {{ t('admin.save') }}
      </button>
    </template>
  </ModalDialog>
</template>
