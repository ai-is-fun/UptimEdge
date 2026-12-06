import { createI18n } from 'vue-i18n'
import en from './locales/en.json'
import zhCN from './locales/zh-CN.json'
import zhTW from './locales/zh-TW.json'
import deDE from './locales/de-DE.json'
import frFR from './locales/fr-FR.json'

export const SUPPORTED_LOCALES = [
  { code: 'en', label: 'English' },
  { code: 'zh-CN', label: '简体中文' },
  { code: 'zh-TW', label: '繁體中文' },
  { code: 'de-DE', label: 'Deutsch' },
  { code: 'fr-FR', label: 'Français' },
] as const

const STORAGE_KEY = 'uf_locale'

function detectInitialLocale(): string {
  if (typeof localStorage !== 'undefined') {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (saved && SUPPORTED_LOCALES.some((l) => l.code === saved)) {
      return saved
    }
  }
  if (typeof navigator !== 'undefined') {
    const lang = navigator.language || 'en'
    if (lang.startsWith('zh')) {
      return lang.includes('TW') || lang.includes('HK') || lang.includes('Hant')
        ? 'zh-TW'
        : 'zh-CN'
    }
    if (lang.startsWith('de')) return 'de-DE'
    if (lang.startsWith('fr')) return 'fr-FR'
  }
  return 'en'
}

export const i18n = createI18n({
  legacy: false,
  locale: detectInitialLocale(),
  fallbackLocale: 'en',
  messages: {
    en,
    'zh-CN': zhCN,
    'zh-TW': zhTW,
    'de-DE': deDE,
    'fr-FR': frFR,
  },
})

export function setLocale(code: string) {
  i18n.global.locale.value = code as any
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem(STORAGE_KEY, code)
  }
}
