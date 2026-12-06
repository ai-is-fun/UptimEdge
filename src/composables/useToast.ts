import { ref } from 'vue'

export type ToastItem = {
  id: number
  type: 'success' | 'error' | 'info'
  message: string
}

const toasts = ref<ToastItem[]>([])
let nextId = 1

export function useToast() {
  function push(message: string, type: ToastItem['type'] = 'info', duration = 3500) {
    const id = nextId++
    toasts.value.push({ id, type, message })
    setTimeout(() => {
      remove(id)
    }, duration)
  }

  function remove(id: number) {
    toasts.value = toasts.value.filter((t) => t.id !== id)
  }

  return {
    toasts,
    success: (msg: string) => push(msg, 'success'),
    error: (msg: string) => push(msg, 'error', 5000),
    info: (msg: string) => push(msg, 'info'),
    remove,
  }
}
