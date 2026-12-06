export function formatDuration(totalSeconds: number, locale = 'en'): string {
  const sec = Math.max(0, Math.round(totalSeconds))
  const isZh = locale.toLowerCase().startsWith('zh')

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

export function formatDateTime(value: number | string): string {
  const date = typeof value === 'number' ? new Date(value * 1000) : new Date(value)
  if (Number.isNaN(date.getTime())) return String(value)
  return date.toLocaleString()
}

export function formatShortTime(ms: number): string {
  const d = new Date(ms)
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })
}
