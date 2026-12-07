import { computed, ref } from 'vue'

const viewportWidth = ref(typeof window !== 'undefined' ? window.innerWidth : 1280)
const hasFineHover = ref(
  typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(hover: hover) and (pointer: fine)').matches
    : true
)

let listenerBound = false

function updateViewport() {
  if (typeof window === 'undefined') return
  viewportWidth.value = window.innerWidth
  if (typeof window.matchMedia === 'function') {
    hasFineHover.value = window.matchMedia('(hover: hover) and (pointer: fine)').matches
  }
}

export function useViewport() {
  if (!listenerBound && typeof window !== 'undefined') {
    listenerBound = true
    window.addEventListener('resize', updateViewport, { passive: true })
  }

  const isSmUp = computed(() => viewportWidth.value >= 640)
  const isMdUp = computed(() => viewportWidth.value >= 768)
  const isDesktop = computed(() => viewportWidth.value >= 1024)
  const allowHoverQuickActions = computed(() => isDesktop.value && hasFineHover.value)

  return {
    viewportWidth,
    isSmUp,
    isMdUp,
    isDesktop,
    hasFineHover,
    allowHoverQuickActions,
  }
}
