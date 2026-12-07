<script setup lang="ts">
import { NModal } from 'naive-ui'

withDefaults(
  defineProps<{
    open: boolean
    title: string
    maxWidth?: string
  }>(),
  { maxWidth: '36rem' }
)

const emit = defineEmits<{ close: [] }>()
</script>

<template>
  <NModal
    :show="open"
    preset="card"
    :title="title"
    :style="{ width: 'min(' + maxWidth + ', calc(100vw - 1.5rem))' }"
    :segmented="{ content: true, footer: 'soft' }"
    :mask-closable="false"
    :auto-focus="false"
    size="small"
    @update:show="(v: boolean) => !v && emit('close')"
  >
    <div class="max-h-[70dvh] overflow-y-auto overflow-x-hidden pr-1">
      <slot />
    </div>
    <template v-if="$slots.footer" #footer>
      <div class="flex flex-wrap items-center justify-end gap-2">
        <slot name="footer" />
      </div>
    </template>
  </NModal>
</template>
