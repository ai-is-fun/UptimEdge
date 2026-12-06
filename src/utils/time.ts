import { i18n } from '../i18n/index.ts'

function resolveLocale(locale?: string): string {
  if (locale && locale.trim()) {
    return locale.trim()
  }
  return String(i18n.global.locale.value || 'en')
}

export function formatDuration(totalSeconds: number, locale?: string): string {
  const safeSeconds = Number.isFinite(totalSeconds) ? totalSeconds : 0
  const sec = Math.max(0, Math.round(safeSeconds))
  const isZh = resolveLocale(locale).toLowerCase().startsWith('zh')

  if (sec < 60) {
    return isZh ? `${sec} 秒` : `${sec}s`
  }

  const days = Math.floor(sec / 86400)
  const hours = Math.floor((sec % 86400) / 3600)
  const minutes = Math.floor((sec % 3600) / 60)
  const seconds = sec % 60

  const parts: string[] = []
  if (days > 0) parts.push(isZh ? `${days} 天` : `${days}d`)
  if (hours > 0) parts.push(isZh ? `${hours} 小时` : `${hours}h`)
  if (minutes > 0) parts.push(isZh ? `${minutes} 分钟` : `${minutes}m`)
  if (days === 0 && hours === 0 && seconds > 0) parts.push(isZh ? `${seconds} 秒` : `${seconds}s`)

  return parts.join(' ')
}

export function formatDateTime(value: number | string, locale?: string): string {
  if (typeof value === 'number' && !Number.isFinite(value)) {
    return String(value)
  }
  const date = typeof value === 'number' ? new Date(value * 1000) : new Date(value)
  if (Number.isNaN(date.getTime())) return String(value)
  return date.toLocaleString(resolveLocale(locale))
}

export function formatShortTime(ms: number, locale?: string): string {
  if (!Number.isFinite(ms)) return ''
  const d = new Date(ms)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleTimeString(resolveLocale(locale), {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}
