<script setup lang="ts">
import { onMounted } from 'vue'
import { RouterLink } from 'vue-router'
import { useI18n } from 'vue-i18n'
import {
  Activity,
  ArrowRight,
  Bell,
  Cloud,
  ExternalLink,
  Globe,
  Layers,
  Zap,
} from '@lucide/vue'
import type { PublicSiteInfoResponse } from '@shared/types'
import AppHeader from '@/components/AppHeader.vue'
import AppFooter from '@/components/AppFooter.vue'

defineProps<{
  site: PublicSiteInfoResponse
}>()

const { t } = useI18n()

onMounted(() => {
  document.title = 'UptimEdge'
})
</script>

<template>
  <div class="flex min-h-screen flex-col">
    <AppHeader :show-incidents="false" :show-refresh="false" />

    <main class="flex-1">
      <!-- Hero -->
      <section class="mx-auto max-w-5xl px-3 pb-8 pt-8 sm:px-4 sm:pb-10 sm:pt-16">
        <div class="surface-card relative overflow-hidden rounded-2xl p-5 sm:p-10">
          <div class="inline-flex items-center gap-2 rounded-full bg-emerald-500/12 px-3 py-1 text-xs font-medium text-emerald-700 dark:text-emerald-300">
            <span class="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            <span>{{ t('landing.badge') }}</span>
          </div>

          <h1 class="mt-4 text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl dark:text-slate-100">
            Uptim<span class="text-emerald-600 dark:text-emerald-400">Edge</span>
          </h1>
          <p class="mt-3 max-w-2xl text-sm leading-relaxed text-slate-600 sm:text-base dark:text-slate-300">
            {{ t('landing.subtitle') }}
          </p>

          <div class="mt-6 flex flex-wrap items-center gap-3">
            <a
              href="https://github.com/ai-is-fun/UptimEdge"
              target="_blank"
              rel="noopener noreferrer"
              class="btn-primary"
            >
              <svg viewBox="0 0 24 24" class="h-4 w-4 fill-current" aria-hidden="true">
                <path
                  d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.57.11.78-.25.78-.55 0-.27-.01-1.17-.02-2.12-3.2.7-3.88-1.36-3.88-1.36-.52-1.33-1.28-1.68-1.28-1.68-1.04-.71.08-.7.08-.7 1.15.08 1.76 1.18 1.76 1.18 1.02 1.76 2.69 1.25 3.35.95.1-.74.4-1.25.73-1.54-2.55-.29-5.24-1.28-5.24-5.68 0-1.26.45-2.28 1.18-3.09-.12-.29-.51-1.46.11-3.05 0 0 .97-.31 3.16 1.18a10.95 10.95 0 0 1 5.76 0c2.19-1.49 3.16-1.18 3.16-1.18.62 1.59.23 2.76.11 3.05.74.81 1.18 1.83 1.18 3.09 0 4.41-2.69 5.38-5.26 5.67.41.35.78 1.05.78 2.13 0 1.54-.01 2.78-.01 3.16 0 .31.21.67.79.55A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z"
                />
              </svg>
              <span>{{ t('landing.githubCta') }}</span>
              <ExternalLink class="h-3.5 w-3.5 opacity-80" />
            </a>

            <RouterLink
              v-if="site.defaultStatusPageSlug"
              :to="`/s/${site.defaultStatusPageSlug}`"
              class="btn-secondary"
              data-testid="landing-default-status-link"
            >
              <span>{{ t('landing.viewStatusCta') }}</span>
              <ArrowRight class="h-4 w-4" />
            </RouterLink>
          </div>
        </div>
      </section>

      <!-- Public Status Pages -->
      <section
        v-if="site.publicStatusPages.length > 0"
        class="mx-auto max-w-5xl px-3 pb-10 sm:px-4"
        data-testid="landing-status-pages"
      >
        <div class="mb-4 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <h2 class="text-base font-bold text-slate-900 dark:text-slate-100">
            {{ t('landing.statusPagesTitle') }}
          </h2>
          <span class="text-xs text-slate-400">{{ t('landing.statusPagesSubtitle') }}</span>
        </div>

        <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <RouterLink
            v-for="sp in site.publicStatusPages"
            :key="sp.slug"
            :to="`/s/${sp.slug}`"
            data-testid="landing-status-card"
            class="surface-card group flex flex-col justify-between rounded-2xl p-4 transition hover:border-emerald-500/40"
          >
            <div>
              <div class="flex items-start justify-between gap-2">
                <h3 class="min-w-0 break-words font-semibold text-slate-900 group-hover:text-emerald-600 dark:text-slate-100 dark:group-hover:text-emerald-400">
                  {{ sp.title }}
                </h3>
                <span
                  v-if="sp.isDefault"
                  class="shrink-0 rounded-full bg-emerald-500/12 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300"
                >
                  {{ t('landing.defaultPageBadge') }}
                </span>
              </div>
              <div class="mt-1.5 inline-block rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-500 dark:bg-white/10 dark:text-slate-300">
                /s/{{ sp.slug }}
              </div>
              <p v-if="sp.description" class="mt-2 line-clamp-2 text-xs text-slate-500 dark:text-slate-400">
                {{ sp.description }}
              </p>
            </div>
            <div class="mt-3 flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400">
              <span>{{ t('landing.openStatusPage') }}</span>
              <ArrowRight class="h-3.5 w-3.5 transition group-hover:translate-x-0.5" />
            </div>
          </RouterLink>
        </div>
      </section>

      <!-- Core Features -->
      <section class="mx-auto max-w-5xl px-3 pb-10 sm:px-4">
        <div class="mb-4">
          <h2 class="text-base font-bold text-slate-900 dark:text-slate-100">
            {{ t('landing.featuresTitle') }}
          </h2>
          <p class="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {{ t('landing.featuresSubtitle') }}
          </p>
        </div>

        <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div class="surface-card rounded-2xl p-4 sm:p-5">
            <div class="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
              <Activity class="h-4.5 w-4.5" />
            </div>
            <h3 class="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
              {{ t('landing.features.protocolsTitle') }}
            </h3>
            <p class="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              {{ t('landing.features.protocolsDesc') }}
            </p>
          </div>

          <div class="surface-card rounded-2xl p-4 sm:p-5">
            <div class="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
              <Globe class="h-4.5 w-4.5" />
            </div>
            <h3 class="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
              {{ t('landing.features.regionsTitle') }}
            </h3>
            <p class="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              {{ t('landing.features.regionsDesc') }}
            </p>
          </div>

          <div class="surface-card rounded-2xl p-4 sm:p-5">
            <div class="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
              <Layers class="h-4.5 w-4.5" />
            </div>
            <h3 class="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
              {{ t('landing.features.statusPagesTitle') }}
            </h3>
            <p class="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              {{ t('landing.features.statusPagesDesc') }}
            </p>
          </div>

          <div class="surface-card rounded-2xl p-4 sm:p-5">
            <div class="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
              <Bell class="h-4.5 w-4.5" />
            </div>
            <h3 class="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
              {{ t('landing.features.alertsTitle') }}
            </h3>
            <p class="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              {{ t('landing.features.alertsDesc') }}
            </p>
          </div>

          <div class="surface-card rounded-2xl p-4 sm:p-5">
            <div class="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
              <Zap class="h-4.5 w-4.5" />
            </div>
            <h3 class="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
              {{ t('landing.features.dashboardTitle') }}
            </h3>
            <p class="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              {{ t('landing.features.dashboardDesc') }}
            </p>
          </div>

          <div class="surface-card rounded-2xl p-4 sm:p-5">
            <div class="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
              <Cloud class="h-4.5 w-4.5" />
            </div>
            <h3 class="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
              {{ t('landing.features.backupTitle') }}
            </h3>
            <p class="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              {{ t('landing.features.backupDesc') }}
            </p>
          </div>
        </div>
      </section>

      <!-- Quick Start / Open Source -->
      <section class="mx-auto max-w-5xl px-3 pb-6 sm:px-4">
        <div class="surface-card rounded-2xl p-5 sm:p-6">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 class="text-base font-bold text-slate-900 dark:text-slate-100">
                {{ t('landing.quickStartTitle') }}
              </h2>
              <p class="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {{ t('landing.quickStartSubtitle') }}
              </p>
            </div>
            <a
              href="https://github.com/ai-is-fun/UptimEdge#readme"
              target="_blank"
              rel="noopener noreferrer"
              class="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 hover:underline dark:text-emerald-400"
            >
              <span>{{ t('landing.docsCta') }}</span>
              <ExternalLink class="h-3.5 w-3.5" />
            </a>
          </div>

          <div class="mt-4 grid gap-3 sm:grid-cols-3">
            <div class="rounded-xl border border-slate-200/80 p-3.5 dark:border-white/10">
              <div class="text-xs font-semibold text-emerald-600 dark:text-emerald-400">01</div>
              <div class="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
                {{ t('landing.steps.step1Title') }}
              </div>
              <p class="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {{ t('landing.steps.step1Desc') }}
              </p>
            </div>

            <div class="rounded-xl border border-slate-200/80 p-3.5 dark:border-white/10">
              <div class="text-xs font-semibold text-emerald-600 dark:text-emerald-400">02</div>
              <div class="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
                {{ t('landing.steps.step2Title') }}
              </div>
              <p class="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {{ t('landing.steps.step2Desc') }}
              </p>
            </div>

            <div class="rounded-xl border border-slate-200/80 p-3.5 dark:border-white/10">
              <div class="text-xs font-semibold text-emerald-600 dark:text-emerald-400">03</div>
              <div class="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
                {{ t('landing.steps.step3Title') }}
              </div>
              <p class="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {{ t('landing.steps.step3Desc') }}
              </p>
            </div>
          </div>
        </div>
      </section>
    </main>

    <AppFooter :show-powered-by="true" />
  </div>
</template>
