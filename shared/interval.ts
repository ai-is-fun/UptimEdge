export const DEFAULT_INTERVAL_SEC = 3600 // 1 hour
export const MIN_INTERVAL_SEC = 60 // 1 minute (Cloudflare Cron floor)
export const MAX_INTERVAL_SEC = 604800 // 7 days

export const MONITOR_INTERVAL_PRESETS = [
  60, // 1min
  300, // 5min
  1800, // 30min
  3600, // 1hour (default)
  43200, // 12hour
  86400, // 1day
] as const

export type MonitorIntervalPreset = (typeof MONITOR_INTERVAL_PRESETS)[number]
export type IntervalUnit = 'minute' | 'hour' | 'day'

export type IntervalValidationResult =
  | { ok: true; value: number }
  | { ok: false; error: string }

const UNIT_MULTIPLIERS: Record<IntervalUnit, number> = {
  minute: 60,
  hour: 3600,
  day: 86400,
}

function parseFiniteNumber(raw: unknown): number | null {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : null
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim()
    if (trimmed === '') return null
    const parsed = Number(trimmed)
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

export function isPresetInterval(sec: number): boolean {
  return (MONITOR_INTERVAL_PRESETS as readonly number[]).includes(sec)
}

export function validateIntervalSec(raw: unknown): IntervalValidationResult {
  const num = parseFiniteNumber(raw)
  if (num === null) {
    return {
      ok: false,
      error: `intervalSec must be a finite integer between ${MIN_INTERVAL_SEC} and ${MAX_INTERVAL_SEC} seconds`,
    }
  }
  if (!Number.isInteger(num)) {
    return {
      ok: false,
      error: 'intervalSec must be an integer number of seconds',
    }
  }
  if (num < MIN_INTERVAL_SEC || num > MAX_INTERVAL_SEC) {
    return {
      ok: false,
      error: `intervalSec must be between ${MIN_INTERVAL_SEC} and ${MAX_INTERVAL_SEC} seconds`,
    }
  }
  return { ok: true, value: num }
}

export function clampIntervalSec(raw: unknown): number {
  const num = parseFiniteNumber(raw)
  if (num === null) {
    return DEFAULT_INTERVAL_SEC
  }
  return Math.max(MIN_INTERVAL_SEC, Math.min(MAX_INTERVAL_SEC, Math.round(num)))
}

export function decomposeInterval(sec: number): { value: number; unit: IntervalUnit } {
  const safe = clampIntervalSec(sec)
  if (safe >= UNIT_MULTIPLIERS.day && safe % UNIT_MULTIPLIERS.day === 0) {
    return { value: safe / UNIT_MULTIPLIERS.day, unit: 'day' }
  }
  if (safe >= UNIT_MULTIPLIERS.hour && safe % UNIT_MULTIPLIERS.hour === 0) {
    return { value: safe / UNIT_MULTIPLIERS.hour, unit: 'hour' }
  }
  if (safe >= UNIT_MULTIPLIERS.minute && safe % UNIT_MULTIPLIERS.minute === 0) {
    return { value: safe / UNIT_MULTIPLIERS.minute, unit: 'minute' }
  }
  return { value: Math.max(1, Math.round(safe / UNIT_MULTIPLIERS.minute)), unit: 'minute' }
}

export function composeInterval(value: number, unit: IntervalUnit): number {
  if (!Number.isFinite(value)) {
    return Number.NaN
  }
  return Math.round(value * UNIT_MULTIPLIERS[unit])
}
