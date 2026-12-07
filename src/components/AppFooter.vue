<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { sanitizeFooterHtml } from '@/utils/sanitize'

const { t } = useI18n()

const props = withDefaults(
  defineProps<{
    customFooter?: string
    showPoweredBy?: boolean
  }>(),
  {
    customFooter: '',
    showPoweredBy: true,
  }
)

const safeCustomFooter = computed(() => sanitizeFooterHtml(props.customFooter))
</script>

<template>
  <footer
    v-if="safeCustomFooter || showPoweredBy"
    class="mt-14 border-t border-slate-200/75 py-6 dark:border-white/10"
  >
    <div class="mx-auto max-w-5xl px-4 text-center text-xs text-slate-500 dark:text-slate-400">
      <div v-if="safeCustomFooter" v-html="safeCustomFooter" />
      <p v-else>
        {{ t('footer.poweredByPrefix') }}
        <a
          href="https://github.com/ai-is-fun/UptimEdge"
          target="_blank"
          rel="noopener noreferrer"
          class="font-medium text-slate-700 underline decoration-slate-300 underline-offset-2 hover:text-emerald-600 dark:text-slate-300 dark:decoration-slate-600 dark:hover:text-emerald-400"
        >
          UptimEdge
        </a>
        <template v-if="t('footer.poweredBySuffix')"> {{ t('footer.poweredBySuffix') }}</template>
      </p>
    </div>
  </footer>
</template>
