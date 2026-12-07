<script setup lang="ts">
import { onMounted } from 'vue'
import { RouterLink } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { Activity, ArrowRight, Bell, Cloud, ExternalLink, Globe, Layers, Zap } from '@lucide/vue'
import { NButton, NCard, NTag } from 'naive-ui'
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
        <NCard :bordered="true" class="relative overflow-hidden">
          <div class="p-1 sm:p-4">
            <NTag
              round
              :bordered="false"
              type="success"
              size="small"
              style="
                max-width: 100%;
                height: auto;
                min-height: 22px;
                padding-top: 3px;
                padding-bottom: 3px;
              "
            >
              <span
                class="inline-flex items-center gap-2 whitespace-normal text-left font-medium leading-snug"
              >
                <span class="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" />
                <span>{{ t('landing.badge') }}</span>
              </span>
            </NTag>

            <h1
              class="mt-4 text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl dark:text-slate-100"
            >
              Uptim<span class="text-emerald-600 dark:text-emerald-400">Edge</span>
            </h1>
            <p
              class="mt-3 max-w-2xl text-sm leading-relaxed text-slate-600 sm:text-base dark:text-slate-300"
            >
              {{ t('landing.subtitle') }}
            </p>

            <div class="mt-6 flex flex-wrap items-center gap-3">
              <NButton
                tag="a"
                href="https://github.com/ai-is-fun/UptimEdge"
                target="_blank"
                rel="noopener noreferrer"
                type="primary"
              >
                <template #icon>
                  <svg viewBox="0 0 24 24" class="h-4 w-4 fill-current" aria-hidden="true">
                    <path
                      d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.57.11.78-.25.78-.55 0-.27-.01-1.17-.02-2.12-3.2.7-3.88-1.36-3.88-1.36-.52-1.33-1.28-1.68-1.28-1.68-1.04-.71.08-.7.08-.7 1.15.08 1.76 1.18 1.76 1.18 1.02 1.76 2.69 1.25 3.35.95.1-.74.4-1.25.73-1.54-2.55-.29-5.24-1.28-5.24-5.68 0-1.26.45-2.28 1.18-3.09-.12-.29-.51-1.46.11-3.05 0 0 .97-.31 3.16 1.18a10.95 10.95 0 0 1 5.76 0c2.19-1.49 3.16-1.18 3.16-1.18.62 1.59.23 2.76.11 3.05.74.81 1.18 1.83 1.18 3.09 0 4.41-2.69 5.38-5.26 5.67.41.35.78 1.05.78 2.13 0 1.54-.01 2.78-.01 3.16 0 .31.21.67.79.55A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z"
                    />
                  </svg>
                </template>
                <span>{{ t('landing.githubCta') }}</span>
                <ExternalLink class="ml-1.5 h-3.5 w-3.5 opacity-80" />
              </NButton>

              <RouterLink
                v-if="site.defaultStatusPageSlug"
                :to="`/s/${site.defaultStatusPageSlug}`"
                custom
                v-slot="{ href, navigate }"
              >
                <NButton
                  tag="a"
                  :href="href"
                  secondary
                  data-testid="landing-default-status-link"
                  @click="navigate"
                >
                  <span>{{ t('landing.viewStatusCta') }}</span>
                  <ArrowRight class="ml-1.5 h-4 w-4" />
                </NButton>
              </RouterLink>
            </div>
          </div>
        </NCard>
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
            class="group block h-full"
          >
            <NCard
              size="small"
              :bordered="true"
              hoverable
              class="h-full"
              content-style="display:flex;flex-direction:column;justify-content:space-between;height:100%"
            >
              <div>
                <div class="flex items-start justify-between gap-2">
                  <h3
                    class="min-w-0 break-words font-semibold text-slate-900 group-hover:text-emerald-600 dark:text-slate-100 dark:group-hover:text-emerald-400"
                  >
                    {{ sp.title }}
                  </h3>
                  <NTag
                    v-if="sp.isDefault"
                    size="tiny"
                    round
                    :bordered="false"
                    type="success"
                    style="flex-shrink: 0"
                  >
                    {{ t('landing.defaultPageBadge') }}
                  </NTag>
                </div>
                <div class="mt-1.5">
                  <NTag size="tiny" :bordered="false" class="font-mono"> /s/{{ sp.slug }} </NTag>
                </div>
                <p
                  v-if="sp.description"
                  class="mt-2 line-clamp-2 text-xs text-slate-500 dark:text-slate-400"
                >
                  {{ sp.description }}
                </p>
              </div>
              <div
                class="mt-3 flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400"
              >
                <span>{{ t('landing.openStatusPage') }}</span>
                <ArrowRight class="h-3.5 w-3.5 transition group-hover:translate-x-0.5" />
              </div>
            </NCard>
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
          <NCard size="small" :bordered="true">
            <div
              class="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/12 text-emerald-600 dark:text-emerald-400"
            >
              <Activity class="h-4.5 w-4.5" />
            </div>
            <h3 class="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
              {{ t('landing.features.protocolsTitle') }}
            </h3>
            <p class="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              {{ t('landing.features.protocolsDesc') }}
            </p>
          </NCard>

          <NCard size="small" :bordered="true">
            <div
              class="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/12 text-emerald-600 dark:text-emerald-400"
            >
              <Globe class="h-4.5 w-4.5" />
            </div>
            <h3 class="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
              {{ t('landing.features.regionsTitle') }}
            </h3>
            <p class="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              {{ t('landing.features.regionsDesc') }}
            </p>
          </NCard>

          <NCard size="small" :bordered="true">
            <div
              class="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/12 text-emerald-600 dark:text-emerald-400"
            >
              <Layers class="h-4.5 w-4.5" />
            </div>
            <h3 class="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
              {{ t('landing.features.statusPagesTitle') }}
            </h3>
            <p class="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              {{ t('landing.features.statusPagesDesc') }}
            </p>
          </NCard>

          <NCard size="small" :bordered="true">
            <div
              class="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/12 text-emerald-600 dark:text-emerald-400"
            >
              <Bell class="h-4.5 w-4.5" />
            </div>
            <h3 class="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
              {{ t('landing.features.alertsTitle') }}
            </h3>
            <p class="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              {{ t('landing.features.alertsDesc') }}
            </p>
          </NCard>

          <NCard size="small" :bordered="true">
            <div
              class="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/12 text-emerald-600 dark:text-emerald-400"
            >
              <Zap class="h-4.5 w-4.5" />
            </div>
            <h3 class="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
              {{ t('landing.features.dashboardTitle') }}
            </h3>
            <p class="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              {{ t('landing.features.dashboardDesc') }}
            </p>
          </NCard>

          <NCard size="small" :bordered="true">
            <div
              class="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/12 text-emerald-600 dark:text-emerald-400"
            >
              <Cloud class="h-4.5 w-4.5" />
            </div>
            <h3 class="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
              {{ t('landing.features.backupTitle') }}
            </h3>
            <p class="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              {{ t('landing.features.backupDesc') }}
            </p>
          </NCard>
        </div>
      </section>

      <!-- Quick Start / Open Source -->
      <section class="mx-auto max-w-5xl px-3 pb-6 sm:px-4">
        <NCard :bordered="true">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 class="text-base font-bold text-slate-900 dark:text-slate-100">
                {{ t('landing.quickStartTitle') }}
              </h2>
              <p class="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {{ t('landing.quickStartSubtitle') }}
              </p>
            </div>
            <NButton
              tag="a"
              text
              type="primary"
              size="tiny"
              href="https://github.com/ai-is-fun/UptimEdge#readme"
              target="_blank"
              rel="noopener noreferrer"
            >
              <span>{{ t('landing.docsCta') }}</span>
              <ExternalLink class="ml-1 h-3.5 w-3.5" />
            </NButton>
          </div>

          <div class="mt-4 grid gap-3 sm:grid-cols-3">
            <NCard embedded size="small" :bordered="true">
              <div class="text-xs font-semibold text-emerald-600 dark:text-emerald-400">01</div>
              <div class="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
                {{ t('landing.steps.step1Title') }}
              </div>
              <p class="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {{ t('landing.steps.step1Desc') }}
              </p>
            </NCard>

            <NCard embedded size="small" :bordered="true">
              <div class="text-xs font-semibold text-emerald-600 dark:text-emerald-400">02</div>
              <div class="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
                {{ t('landing.steps.step2Title') }}
              </div>
              <p class="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {{ t('landing.steps.step2Desc') }}
              </p>
            </NCard>

            <NCard embedded size="small" :bordered="true">
              <div class="text-xs font-semibold text-emerald-600 dark:text-emerald-400">03</div>
              <div class="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
                {{ t('landing.steps.step3Title') }}
              </div>
              <p class="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {{ t('landing.steps.step3Desc') }}
              </p>
            </NCard>
          </div>
        </NCard>
      </section>
    </main>

    <AppFooter :show-powered-by="true" />
  </div>
</template>
