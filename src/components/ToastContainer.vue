<script setup lang="ts">
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-vue-next'
import { useToast } from '@/composables/useToast'

const { toasts, remove } = useToast()
</script>

<template>
  <div
    class="pointer-events-none fixed right-4 bottom-4 z-50 flex max-w-sm flex-col gap-2"
    aria-live="polite"
  >
    <TransitionGroup
      enter-active-class="transition duration-200 ease-out"
      enter-from-class="translate-y-2 opacity-0"
      enter-to-class="translate-y-0 opacity-100"
      leave-active-class="transition duration-150 ease-in"
      leave-from-class="opacity-100"
      leave-to-class="translate-y-1 opacity-0"
    >
      <div
        v-for="item in toasts"
        :key="item.id"
        class="surface-card pointer-events-auto flex items-start gap-2.5 rounded-xl px-3.5 py-2.5 text-sm shadow-lg"
      >
        <CheckCircle2
          v-if="item.type === 'success'"
          class="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400"
        />
        <AlertCircle
          v-else-if="item.type === 'error'"
          class="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-red-400"
        />
        <Info v-else class="mt-0.5 h-4 w-4 shrink-0 text-sky-600 dark:text-sky-400" />
        <span class="flex-1 leading-snug text-slate-800 dark:text-slate-100">{{
          item.message
        }}</span>
        <button
          type="button"
          class="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
          @click="remove(item.id)"
        >
          <X class="h-4 w-4" />
        </button>
      </div>
    </TransitionGroup>
  </div>
</template>
