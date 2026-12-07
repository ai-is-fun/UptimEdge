import { createI18n } from 'vue-i18n'
import en from './locales/en.json' with { type: 'json' }
import zhCN from './locales/zh-CN.json' with { type: 'json' }

export type SupportedLocale = 'zh-CN' | 'en'

export const SUPPORTED_LOCALES: ReadonlyArray<{
  code: SupportedLocale
  label: string
  shortLabel: string
}> = [
  { code: 'zh-CN', label: '简体中文', shortLabel: '中文' },
  { code: 'en', label: 'English', shortLabel: 'EN' },
]

export const LOCALE_STORAGE_KEY = 'ue_locale'
const LEGACY_LOCALE_STORAGE_KEY = 'uf_locale'

function detectBrowserLocale(): SupportedLocale {
  if (typeof navigator !== 'undefined') {
    const lang = navigator.language || navigator.languages?.[0] || ''
    if (lang.trim().toLowerCase().startsWith('zh')) {
      return 'zh-CN'
    }
  }
  return 'en'
}

export function normalizeLocale(
  raw: string | null | undefined,
  fallback?: SupportedLocale
): SupportedLocale {
  if (typeof raw === 'string') {
    const normalized = raw.trim().toLowerCase()
    if (normalized.startsWith('zh')) {
      return 'zh-CN'
    }
    if (normalized === 'en' || normalized.startsWith('en-') || normalized.startsWith('en_')) {
      return 'en'
    }
  }
  return fallback ?? detectBrowserLocale()
}

function readStoredLocale(): string | null {
  if (typeof localStorage === 'undefined') return null
  try {
    return (
      localStorage.getItem(LOCALE_STORAGE_KEY) ?? localStorage.getItem(LEGACY_LOCALE_STORAGE_KEY)
    )
  } catch {
    return null
  }
}

function writeStoredLocale(code: SupportedLocale): void {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(LOCALE_STORAGE_KEY, code)
    localStorage.removeItem(LEGACY_LOCALE_STORAGE_KEY)
  } catch {
    // Ignore storage errors (private mode / restricted environments)
  }
}

function syncDocumentLang(code: SupportedLocale): void {
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.lang = code
  }
}

export function detectInitialLocale(): SupportedLocale {
  const saved = readStoredLocale()
  if (saved !== null) {
    const normalized = normalizeLocale(saved)
    if (normalized !== saved) {
      writeStoredLocale(normalized)
    }
    return normalized
  }
  return detectBrowserLocale()
}

const initialLocale = detectInitialLocale()

export const i18n = createI18n({
  legacy: false,
  locale: initialLocale,
  fallbackLocale: 'en',
  messages: {
    en,
    'zh-CN': zhCN,
  },
})

syncDocumentLang(initialLocale)

export function setLocale(code: string): SupportedLocale {
  const normalized = normalizeLocale(code)
  i18n.global.locale.value = normalized
  writeStoredLocale(normalized)
  syncDocumentLang(normalized)
  return normalized
}
