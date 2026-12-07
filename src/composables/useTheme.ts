import { ref, watchEffect } from 'vue'

export type ThemeMode = 'auto' | 'light' | 'dark'

const STORAGE_KEY = 'ue_theme_mode'
const LEGACY_STORAGE_KEY = 'uf_theme_mode'

function readInitialThemeMode(): ThemeMode {
  if (typeof localStorage === 'undefined') return 'auto'
  try {
    const raw = localStorage.getItem(STORAGE_KEY) ?? localStorage.getItem(LEGACY_STORAGE_KEY)
    return raw === 'auto' || raw === 'light' || raw === 'dark' ? raw : 'auto'
  } catch {
    return 'auto'
  }
}

const themeMode = ref<ThemeMode>(readInitialThemeMode())
const isDark = ref(false)

let mediaQuery: MediaQueryList | null = null

function applyTheme() {
  if (typeof window === 'undefined') return
  if (!mediaQuery) {
    mediaQuery = window.matchMedia('(prefers-color-scheme: dark)')
    mediaQuery.addEventListener('change', () => {
      if (themeMode.value === 'auto') applyTheme()
    })
  }
  const dark = themeMode.value === 'dark' || (themeMode.value === 'auto' && mediaQuery.matches)
  isDark.value = dark
  document.documentElement.classList.toggle('dark', dark)
}

watchEffect(() => {
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(STORAGE_KEY, themeMode.value)
      localStorage.removeItem(LEGACY_STORAGE_KEY)
    } catch {
      // Ignore storage errors
    }
  }
  applyTheme()
})

export function useTheme() {
  function cycleTheme() {
    const order: ThemeMode[] = ['auto', 'light', 'dark']
    const nextIdx = (order.indexOf(themeMode.value) + 1) % order.length
    themeMode.value = order[nextIdx]
  }

  return {
    themeMode,
    isDark,
    cycleTheme,
  }
}
