import { ref } from 'vue'

export function useEscapeDismiss(menuSelector: string) {
  const focused = ref(false)
  const dismissed = ref(false)

  function onFocus() {
    focused.value = true
    dismissed.value = false
  }

  function onBlur() {
    focused.value = false
    dismissed.value = false
  }

  function onMousedown() {
    dismissed.value = false
  }

  function onKeydown(e: KeyboardEvent) {
    if (
      e.key === 'Escape' &&
      focused.value &&
      !dismissed.value &&
      typeof document !== 'undefined' &&
      document.querySelector(menuSelector)
    ) {
      e.stopPropagation()
      e.preventDefault()
      dismissed.value = true
    }
  }

  return {
    focused,
    dismissed,
    onFocus,
    onBlur,
    onMousedown,
    onKeydown,
  }
}
