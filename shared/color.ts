import { STATUS, type MonitorStatusCode } from './types'

export function getUptimeColor(percent: number | null | undefined, darker = false): string {
  if (percent === null || percent === undefined || Number.isNaN(percent)) {
    return '#94a3b8'
  }
  if (percent >= 99.9) {
    return darker ? '#059669' : '#10b981'
  }
  if (percent >= 99) {
    return darker ? '#16a34a' : '#4ade80'
  }
  if (percent >= 95) {
    return '#f59e0b'
  }
  return '#ef4444'
}

export function getStatusBarColor(status: MonitorStatusCode): string {
  switch (status) {
    case STATUS.UP:
      return '#10b981'
    case STATUS.PENDING:
      return '#f59e0b'
    case STATUS.MAINTENANCE:
      return '#3b82f6'
    case STATUS.DOWN:
    default:
      return '#ef4444'
  }
}
